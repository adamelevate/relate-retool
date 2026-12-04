# relate-retool

[Relate](https://github.com/relatedb/relate) (`@relate/relate-wasm` 1.5.0) repackaged so it runs inside
Retool's React app builder.

## Why the stock `@relate/relate-wasm` fails in Retool

Retool's new builder runs app code in a **sandboxed iframe without `allow-same-origin`**
(opaque `null` origin, no storage), under a **`'self'`-only Content-Security-Policy**. The stock bundle
assumes a normal web page:

| Stock bundle does | In Retool's sandbox | This package |
|---|---|---|
| Fetches `relate_bg.wasm` from `new URL('relate_bg.wasm', import.meta.url)` | Retool's component bundler doesn't emit/resolve the `.wasm` asset; the fetch also hits `connect-src` | WASM is gzipped + inlined (base64) in the JS; no network request |
| Imports an OPFS snippet (`navigator.storage`, sync access handles, workers) | No origin → OPFS/IndexedDB/localStorage throw `SecurityError` | OPFS replaced by a stub; in-memory DB only |
| Uses `import.meta` | Breaks in non-ESM/IIFE bundles | All `import.meta` references removed |

The result is one ES module (~3.4 MB, ~2.5 MB gzipped) with no runtime fetches, no storage, no workers.

## Use

```js
import { createRelate } from 'relate-retool';

const db = await createRelate();               // in-memory
db.runScript("CREATE (:Person {name:'Alice'})-[:KNOWS]->(:Person {name:'Bob'})");
const { rows } = db.run('MATCH (a)-[:KNOWS]->(b) RETURN a.name AS a, b.name AS b');
// rows → [{ a: 'Alice', b: 'Bob' }]   (ready for a Retool Table)
db.run('RETURN $x + 1 AS y', { x: 41 });
```

- `run()` throws `RelateQueryError` on Cypher errors; `runScript()` stops at the first failing statement.
- If the engine traps (Rust panic), `db.poisoned` becomes `true`; call `createRelate()` again.
- Persistence: the sandbox has no storage. Load data from Retool queries (e.g. `UNWIND $rows AS r CREATE ...`)
  and write results back through Retool queries.

A ready-to-adapt Retool custom component is in
[examples/retool-ccl/RelateGraph.tsx](examples/retool-ccl/RelateGraph.tsx).

### Adding it to a Retool custom component library

From your `retool-ccl` project:

```bash
npm install /Users/adamlorentzen/Projects/Relate/relate-retool
```

then copy `examples/retool-ccl/RelateGraph.tsx` into `src/`, export it from `src/index.tsx`, and
`npx retool-ccl dev` / `deploy`.

## If WebAssembly is blocked

Compiling WebAssembly needs `'wasm-unsafe-eval'` (or `'unsafe-eval'`) in `script-src`. If the Retool
page's CSP lacks it, `createRelate()` rejects with `RelateCspError` and the browser console shows
*"Compiling or instantiating WebAssembly module violates ... Content Security policy"*. No bundle can work
around that, and Retool's docs say keyword sources can't be added as custom CSP rules. Options then:

1. Ask Retool support whether custom components get `'wasm-unsafe-eval'`.
2. Run Relate server-side (`relate` CLI/server, HTTP/Bolt) and call it from a Retool REST resource
   query instead of in the browser.

## Development

```bash
npm install
npm test            # regenerates src/generated/ from @relate/relate-wasm and runs Node tests
npm run sandbox     # http://localhost:5178/frame?wasm=1 and ?wasm=0: Retool-like sandbox + CSP
```

To upgrade Relate: bump `@relate/relate-wasm` in `package.json`, `npm install`, `npm test`.
`scripts/build.mjs` fails loudly if the upstream glue changes shape.

Relate is Apache-2.0; `src/vendor/` and `src/generated/` are derived from it.

## Without npm: paste-in files

`npm run build` also writes a single self-contained file, `dist/relate-retool.js` (~3.4 MB, no imports),
plus `dist/relate-retool.d.ts` for TypeScript. Put both next to your component and import with
`from './relate-retool'`; `examples/retool-ccl/RelateGraph.tsx` already does.
