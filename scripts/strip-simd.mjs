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
