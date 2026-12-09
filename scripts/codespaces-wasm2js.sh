#!/usr/bin/env bash
# Build Relate as PURE JavaScript (no WebAssembly at runtime) for Retool,
# whose CSP blocks WebAssembly.instantiate().
#
# Run from the root of a relate checkout on Linux (e.g. GitHub Codespaces):
#   bash codespaces-wasm2js.sh
# Output: relate-js/relate-retool-purejs.js  (one ES module, no imports)
#
# Pipeline:
#   1. cargo (nightly, -Z build-std, target-cpu=mvp): a wasm with no
#      reference types / multivalue, which wasm2js cannot translate.
#   2. wasm-bindgen --target bundler: JS glue that imports the wasm as a module.
#   3. wasm2js: translate the wasm into a JS module with the same exports.
#   4. Patch the glue's memory-view caches (wasm2js memory.grow swaps the
#      buffer without detaching the old one) and stub OPFS.
#   5. esbuild: bundle everything into a single file.
set -euo pipefail

BINARYEN_VERSION=133   # same pin + checksums as relate's scripts/install-binaryen.sh
WBG_VERSION=0.2.130   # must match Cargo.lock: grep -A1 'name = "wasm-bindgen"' Cargo.lock
ROOT="$(pwd)"
TOOLS="$HOME/.relate-tools"
OUT="$ROOT/relate-js"
WORK="$OUT/work"

[[ -f Cargo.toml && -d surfaces/relate-wasm ]] || { echo "run this from the relate repo root" >&2; exit 1; }
mkdir -p "$TOOLS" "$WORK"
exec 9>"$OUT/.lock"
flock -n 9 || { echo "another run of this script is still going; wait for it (or: pkill -f codespaces-wasm2js.sh)" >&2; exit 1; }

echo "== 1/6 Rust"
if ! command -v rustup >/dev/null; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none
fi
source "$HOME/.cargo/env"
rustup toolchain install nightly --profile minimal --component rust-src
rustup target add wasm32-unknown-unknown --toolchain nightly

echo "== 2/6 wasm-bindgen-cli $WBG_VERSION"
LOCKED_WBG="$(grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | sed -n 's/version = "\(.*\)"/\1/p')"
[[ "$LOCKED_WBG" == "$WBG_VERSION" ]] || { echo "Cargo.lock has wasm-bindgen $LOCKED_WBG; set WBG_VERSION=$LOCKED_WBG" >&2; exit 1; }
if [[ "$(wasm-bindgen --version 2>/dev/null | awk '{print $2}')" != "$WBG_VERSION" ]]; then
  cargo +nightly install wasm-bindgen-cli --version "$WBG_VERSION" --locked
fi

echo "== 3/6 binaryen $BINARYEN_VERSION (wasm2js)"
if [[ ! -x "$TOOLS/binaryen/bin/wasm2js" ]]; then
  case "$(uname -m)" in
    x86_64|amd64) barch=x86_64; sha=2dc9c7813f5375db93d96ead4b78222fcc3e2677bbb832297af4797782a37489 ;;
    aarch64|arm64) barch=aarch64; sha=89c07ea56faf38d0fbecf36ca8ec0721756716185f265b568e133d427f299bf8 ;;
    *) echo "unsupported CPU $(uname -m) for the binaryen download" >&2; exit 1 ;;
  esac
  tgz="binaryen-version_${BINARYEN_VERSION}-${barch}-linux.tar.gz"
  curl -sSfL -o "$TOOLS/$tgz" "https://github.com/WebAssembly/binaryen/releases/download/version_${BINARYEN_VERSION}/$tgz"
  echo "$sha  $TOOLS/$tgz" | sha256sum --check --quiet -
  mkdir -p "$TOOLS/binaryen"
  tar -xzf "$TOOLS/$tgz" -C "$TOOLS/binaryen" --strip-components=1
fi
export PATH="$TOOLS/binaryen/bin:$PATH"

echo "== 4/6 cargo build (MVP wasm; this is the slow step)"
# bytecount calls its wasm SIMD code whenever target_arch = "wasm32", without
# checking that simd128 is enabled, so an MVP build would still execute SIMD
# (and wasm2js cannot translate it). Build a copy that only takes that path
# when simd128 is actually on. Applied with --config, so no repo file changes;
# the copy lives outside the repo so cargo does not treat it as a workspace member.
PATCH_ARGS=()
BC_VER="$(grep -A1 '^name = "bytecount"$' Cargo.lock | sed -n 's/version = "\(.*\)"/\1/p')"
if [[ -n "$BC_VER" ]]; then
  cargo +nightly fetch --manifest-path surfaces/relate-wasm/Cargo.toml >/dev/null
  BC_SRC="$(ls -d "$HOME"/.cargo/registry/src/*/bytecount-"$BC_VER" 2>/dev/null | head -1)"
  [[ -n "$BC_SRC" ]] || { echo "bytecount $BC_VER source not found in ~/.cargo/registry" >&2; exit 1; }
  BC_DST="$TOOLS/patched/bytecount"
  rm -rf "$BC_DST" && mkdir -p "$(dirname "$BC_DST")" && cp -R "$BC_SRC" "$BC_DST"
  n="$(grep -c '#\[cfg(target_arch = "wasm32")\]' "$BC_DST/src/lib.rs" || true)"
  [[ "$n" -gt 0 ]] || { echo "bytecount $BC_VER: wasm32 dispatch not found; the patch needs updating" >&2; exit 1; }
  sed -i 's/#\[cfg(target_arch = "wasm32")\]/#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]/' "$BC_DST/src/lib.rs"
  echo "-- patched bytecount $BC_VER ($n wasm SIMD call site(s) now require simd128)"
  PATCH_ARGS=(--config "patch.crates-io.bytecount.path=\"$BC_DST\"")
fi
# An env RUSTFLAGS REPLACES the repo's .cargo/config.toml wasm32 rustflags, so
# restate its 16 MiB stack (without it, ordinary queries overflow the stack
# and fail with "memory access out of bounds").
RUSTFLAGS="-C target-cpu=mvp -C link-arg=-zstack-size=16777216" cargo +nightly build \
  --manifest-path surfaces/relate-wasm/Cargo.toml --lib \
  --profile release-wasm --target wasm32-unknown-unknown \
  -Z build-std=std,panic_abort "${PATCH_ARGS[@]}"
RAW="$ROOT/target/wasm32-unknown-unknown/release-wasm/relate_wasm.wasm"

echo "== 5/6 wasm-bindgen + wasm2js"
rm -rf "$WORK" && mkdir -p "$WORK"
wasm-bindgen "$RAW" --target bundler --out-dir "$WORK" --out-name relate
if grep -q "__wbindgen_externrefs" "$WORK/relate_bg.js"; then
  echo "wasm-bindgen still used reference types; the MVP build did not take effect" >&2; exit 1
fi
# Some dependencies (fearless_simd, vsimd, ...) compile SIMD variants even in an
# MVP build; they are never called, but wasm2js cannot translate SIMD at all.
# Stub them out (scripts/strip-simd.mjs in relate-retool, embedded here).
# Features wasm2js cannot translate. Every binaryen step below gets these, so
# no optimisation pass may introduce them (e.g. -Oz's merge-similar-functions
# emits return_call when tail calls are enabled).
NO_JS_FEATURES=(--disable-simd --disable-relaxed-simd --disable-tail-call
  --disable-reference-types --disable-gc --disable-exception-handling
  --disable-multivalue --disable-memory64 --disable-multimemory
  --disable-threads --disable-strings)
echo "-- stripping dead SIMD code"
mkdir -p "$TOOLS/node"
if [[ ! -d "$TOOLS/node/node_modules/binaryen" ]]; then
  (cd "$TOOLS/node" && npm init -y >/dev/null && npm install --silent binaryen@132)
fi
cat > "$TOOLS/node/strip-simd.mjs" <<'STRIP_SIMD_EOF'
// Replace every function that uses WebAssembly SIMD (v128) with a stub that
// traps, then drop whatever becomes unreferenced. wasm2js cannot translate
// SIMD at all.
//
// Why this is safe for an MVP build (RUSTFLAGS=-C target-cpu=mvp): crates such
// as fearless_simd / vsimd compile `#[target_feature(enable = "simd128")]`
// variants unconditionally, but only CALL them when cfg!(target_feature =
// "simd128") is true — false here. So the stubbed functions are dead at
// runtime. If one were ever reached it would trap with "unreachable"
// (isWasmTrap() classifies that), rather than silently misbehave.
//
// usage: node strip-simd.mjs in.wasm out.wasm
import binaryen from 'binaryen';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: node strip-simd.mjs in.wasm out.wasm');
  process.exit(2);
}

binaryen.setDebugInfo(true); // keep the name section, so the log names the crates
const m = binaryen.readBinary(readFileSync(input));
// Work with every feature enabled, but restore the module's own feature set
// (minus SIMD) before writing: leaving "All" in place would tell later
// wasm-opt runs that tail calls etc. are allowed, and -Oz then emits
// return_call, which wasm2js cannot lower.
const originalFeatures = m.getFeatures();
m.setFeatures(binaryen.Features.All);

const SIMD_TEXT = /\bv128\b|\b[if](8x16|16x8|32x4|64x2)\./;
const hasV128 = (t) => binaryen.expandType(t).includes(binaryen.v128);

const targets = [];
for (let i = 0; i < m.getNumFunctions(); i++) {
  const info = binaryen.getFunctionInfo(m.getFunctionByIndex(i));
  if (!info.body) continue; // imported function
  const usesSimd =
    hasV128(info.params) || hasV128(info.results) ||
    info.vars.some((v) => v === binaryen.v128) ||
    SIMD_TEXT.test(binaryen.emitText(info.body));
  if (usesSimd) targets.push(info);
}

for (const info of targets) {
  // Same name and signature, so every call / table / export reference stays
  // valid; the body becomes a single trap.
  m.removeFunction(info.name);
  m.addFunction(info.name, info.params, info.results, [], m.unreachable());
}

// Stubs no longer call each other, so SIMD-signature helpers usually become
// unreferenced and disappear here.
m.runPasses(['remove-unused-module-elements']);

const leftovers = [];
for (let i = 0; i < m.getNumFunctions(); i++) {
  const info = binaryen.getFunctionInfo(m.getFunctionByIndex(i));
  if (hasV128(info.params) || hasV128(info.results)) leftovers.push(info.name);
}

console.log(`[strip-simd] stubbed ${targets.length} SIMD function(s)`);
if (targets.length) {
  console.warn('[strip-simd] WARNING: check that nothing calls these at runtime; if one is reached,');
  console.warn('             the query fails with "unreachable". (bytecount is patched in step 4 for this reason.)');
}
for (const t of targets.slice(0, 40)) console.log(`  - ${t.name}`);
if (targets.length > 40) console.log(`  … and ${targets.length - 40} more`);
if (leftovers.length) {
  console.error(`[strip-simd] ${leftovers.length} function(s) still have v128 in their signature (still referenced):`);
  for (const n of leftovers.slice(0, 20)) console.error(`  - ${n}`);
  process.exit(1);
}
if (!m.validate()) {
  console.error('[strip-simd] module failed validation after stubbing');
  process.exit(1);
}
m.setFeatures(originalFeatures & ~binaryen.Features.SIMD128 & ~binaryen.Features.RelaxedSIMD);
writeFileSync(output, m.emitBinary());
console.log(`[strip-simd] wrote ${output}`);
STRIP_SIMD_EOF
node --max-old-space-size=8192 "$TOOLS/node/strip-simd.mjs" "$WORK/relate_bg.wasm" "$WORK/relate_bg.nosimd.wasm"
# --disable-simd also stops wasm-opt from turning 16-byte memory copies into
# v128 loads/stores.
wasm-opt -Oz "${NO_JS_FEATURES[@]}" "$WORK/relate_bg.nosimd.wasm" -o "$WORK/relate_bg.opt.wasm"
# wasm2js lowers i64 to i32 pairs BEFORE it lowers unaligned accesses, and its
# alignment pass aborts ("unhandled unaligned load") on what that leaves.
# Lower alignment first, on the original i64 code, where the pass handles
# every case; wasm2js then finds nothing unaligned.
wasm-opt --alignment-lowering "${NO_JS_FEATURES[@]}" "$WORK/relate_bg.opt.wasm" -o "$WORK/relate_bg.aligned.wasm"
if ! wasm2js -O2 "${NO_JS_FEATURES[@]}" "$WORK/relate_bg.aligned.wasm" -o "$WORK/relate_bg.wasm.js"; then
  echo "wasm2js -O2 failed; retrying without optimisation (bigger, slower output)" >&2
  wasm2js -O0 "${NO_JS_FEATURES[@]}" "$WORK/relate_bg.aligned.wasm" -o "$WORK/relate_bg.wasm.js"
fi
# The glue imports the wasm module; point it at the JS translation instead.
sed -i 's#\./relate_bg\.wasm"#./relate_bg.wasm.js"#; s#\./relate_bg\.wasm'"'"'#./relate_bg.wasm.js'"'"'#' "$WORK/relate.js"
# wasm2js grows memory by swapping in a new ArrayBuffer without detaching the
# old one, so the glue's "is my cached view stale?" checks never fire. Compare
# buffer identity instead.
sed -i -E \
  -e 's/cachedUint8ArrayMemory0\.byteLength === 0/cachedUint8ArrayMemory0.buffer !== wasm.memory.buffer/' \
  -e 's/cachedDataViewMemory0\.buffer\.detached === true \|\| \(cachedDataViewMemory0\.buffer\.detached === undefined && (cachedDataViewMemory0\.buffer !== wasm\.memory\.buffer)\)/\1/' \
  "$WORK/relate_bg.js"
grep -q "byteLength === 0\|buffer.detached" "$WORK/relate_bg.js" && echo "warning: a memory-cache check was not patched; inspect $WORK/relate_bg.js" >&2
# OPFS needs an origin and a worker; Retool's sandbox has neither.
for f in "$WORK"/snippets/*/js/opfs.js; do
  cat > "$f" <<'EOF'
const no = () => { throw new Error('opfs:// is not available in this build; use the in-memory database'); };
export const OPFS_SLOT_COUNT = 64;
export async function prepareOpfs() { no(); }
export const slotSize = no, slotTruncate = no, slotFlush = no, slotRead = no, slotWrite = no;
export const slotClose = () => {};
EOF
done

echo "== 6/6 bundle"
cat > "$WORK/entry.js" <<'EOF'
export { RelateDb, renderResult } from './relate.js';
EOF
npx --yes esbuild@0.25 "$WORK/entry.js" --bundle --format=esm --minify --outfile="$OUT/relate-retool-purejs.js"
if grep -q "WebAssembly\.\(instantiate\|Module\|compile\)" "$OUT/relate-retool-purejs.js"; then
  echo "warning: bundle still references WebAssembly compilation" >&2
fi

cat > "$WORK/smoke.mjs" <<'EOF'
globalThis.WebAssembly = undefined; // prove nothing needs WebAssembly
const { RelateDb } = await import(process.argv[2]);
const db = new RelateDb();
db.executeScript("CREATE (:Person {name:'Alice'})-[:KNOWS]->(:Person {name:'Bob'})");
console.log(db.execute('MATCH (a)-[:KNOWS]->(b) RETURN a.name AS a, b.name AS b'));
// Longer strings (>= 32 bytes, multi-byte UTF-8) exercise text paths such as
// bytecount's, which used SIMD before the step-4 patch.
const long = 'Ünïcödé text that is comfortably longer than thirty-two bytes ✓';
console.log(db.execute('CREATE (n:Doc {body: $b}) RETURN size(n.body) AS len, n.body CONTAINS "thirty" AS hit', JSON.stringify({ b: long })));
for (const r of db.executeScript("MATCH (n) RETURN count(n) AS nodes; RETURN 'a\\nb\\nc\\nd' + $s AS multi", JSON.stringify({ s: long.repeat(20) }))) {
  const env = JSON.parse(r);
  if (env.error) throw new Error('smoke query failed: ' + env.error);
}
console.log('smoke: long-string queries OK');
EOF
# Node treats a bare .js file as CommonJS (no package.json "type": "module"
# here), so test through a .mjs copy; the .js file itself is what Retool loads.
cp "$OUT/relate-retool-purejs.js" "$WORK/bundle-under-test.mjs"
node "$WORK/smoke.mjs" "$WORK/bundle-under-test.mjs"
ls -lh "$OUT/relate-retool-purejs.js"
echo "done: $OUT/relate-retool-purejs.js"
