// relate-retool: Relate (WASM) packaged for Retool's React app builder.
//
// One self-contained ES module: no network fetch, no import.meta, no OPFS,
// no storage, no workers. Everything Retool's sandboxed iframe forbids is
// gone; what is left needs only WebAssembly compilation to be allowed.
import initGlue, { RelateDb, renderResult } from './generated/relate-glue.js';
import { WASM_GZIP_BASE64, WASM_RAW_BYTES, RELATE_VERSION } from './generated/relate-wasm-inline.js';
import { parseEnvelope } from './vendor/envelope.js';
import { isWasmTrap } from './vendor/trap.js';

export { RelateDb, renderResult, parseEnvelope, isWasmTrap, RELATE_VERSION };

/** Thrown when the page's Content-Security-Policy forbids compiling WebAssembly. */
export class RelateCspError extends Error {
  constructor(cause) {
    super(
      'relate-retool: this page\'s Content-Security-Policy blocks WebAssembly compilation ' +
      '(script-src needs \'wasm-unsafe-eval\'). Nothing in the bundle can work around that; ' +
      'see README "If WebAssembly is blocked".',
    );
    this.name = 'RelateCspError';
    this.cause = cause;
  }
}

/** Thrown by `RelateClient.run` when the engine reports a query error. */
export class RelateQueryError extends Error {
  constructor(message, envelope) {
    super(message);
    this.name = 'RelateQueryError';
    this.envelope = envelope;
  }
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('relate-retool: this browser lacks DecompressionStream (needs Chrome 80+, Firefox 113+, Safari 16.4+)');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  if (buf.length !== WASM_RAW_BYTES) {
    throw new Error(`relate-retool: inlined wasm decoded to ${buf.length} bytes, expected ${WASM_RAW_BYTES}`);
  }
  return buf;
}

function looksLikeCsp(err) {
  const msg = String(err && err.message || err);
  return /unsafe-eval|content security policy|wasm-unsafe-eval|Refused to compile/i.test(msg) ||
    (typeof EvalError === 'function' && err instanceof EvalError);
}

let initPromise;

/**
 * Load the engine once per page. Safe to call many times (e.g. from several
 * component instances); later calls share the first load.
 */
export function initRelate() {
  if (!initPromise) {
    initPromise = (async () => {
      const bytes = await gunzip(base64ToBytes(WASM_GZIP_BASE64));
      try {
        await initGlue({ module_or_path: bytes });
      } catch (err) {
        if (looksLikeCsp(err)) throw new RelateCspError(err);
        throw err;
      }
    })();
    initPromise.catch(() => { initPromise = undefined; });
  }
  return initPromise;
}

/**
 * A small, JSON-friendly wrapper over `RelateDb` for use from React state.
 * Results are plain objects: `{ columns, rows, stats, ... }` where each row
 * is an object keyed by column name (Retool tables accept this directly).
 */
export class RelateClient {
  /** @param {RelateDb} db */
  constructor(db) {
    this.db = db;
    this.poisoned = false;
  }

  _guard(fn) {
    if (this.poisoned) throw new Error('relate-retool: engine trapped earlier; call createRelate() again');
    try {
      return fn();
    } catch (err) {
      if (isWasmTrap(err)) this.poisoned = true;
      throw err;
    }
  }

  static _shape(envelope) {
    const columns = envelope.columns || [];
    const rows = (envelope.rows || []).map((r) =>
      Array.isArray(r) ? Object.fromEntries(columns.map((c, i) => [c, r[i]])) : r);
    return { ...envelope, rows };
  }

  /** Raw envelope (wire format), no throwing on query errors. */
  executeRaw(cypher, params) {
    const text = this._guard(() => this.db.execute(cypher, params == null ? undefined : JSON.stringify(params)));
    return parseEnvelope(text);
  }

  /** Run one statement. Throws RelateQueryError on engine errors. */
  run(cypher, params) {
    const env = this.executeRaw(cypher, params);
    if (env.error) throw new RelateQueryError(env.error, env);
    return RelateClient._shape(env);
  }

  /** Run a `;`-separated script. Throws on the first failing statement. */
  runScript(script, params) {
    const texts = this._guard(() => this.db.executeScript(script, params == null ? undefined : JSON.stringify(params)));
    const envs = texts.map(parseEnvelope);
    const failed = envs.find((e) => e.error);
    if (failed) throw new RelateQueryError(failed.error, failed);
    return envs.map(RelateClient._shape);
  }

  /** Empty the database. */
  reset() {
    this._guard(() => this.db.reset());
  }

  close() {
    try { this.db.free(); } catch { /* already freed or trapped */ }
  }
}

/**
 * Load the engine (if needed) and open a fresh in-memory database.
 * @param {{ readOnly?: boolean, preview?: string }} [options]
 */
export async function createRelate(options = {}) {
  await initRelate();
  const db = new RelateDb(options.readOnly ?? undefined, options.preview ?? undefined);
  return new RelateClient(db);
}
