// Types for relate-retool-purejs.js (built by scripts/codespaces-wasm2js.sh).
// Put this file next to relate-retool-purejs.js.
//
// The engine is ready as soon as the module is imported: there is no init()
// step and nothing asynchronous, because it is plain JavaScript.

/** One in-memory Relate database. */
export class RelateDb {
  /** `readOnly` refuses writes; `preview` is a comma-separated preview-feature list. */
  constructor(readOnly?: boolean | null, preview?: string | null);
  /** Run one statement. Returns the wire envelope as a JSON string (see RelateEnvelope). */
  execute(query: string, paramsJson?: string | null): string;
  /** Run a `;`-separated script. One JSON envelope per statement; stops after the first error. */
  executeScript(script: string, paramsJson?: string | null): string[];
  /** Empty the database. */
  reset(): void;
  /** Release the database's memory. Do not use it afterwards. */
  free(): void;
}

/** Render envelopes as a recording (text/table/graph JSON). */
export function renderResult(envelopes: string[]): string;

/** What `JSON.parse(db.execute(...))` gives you. */
export interface RelateEnvelope {
  columns: string[];
  columnTypes?: string[];
  /** Each row is an object keyed by column name. */
  rows: Record<string, unknown>[];
  stats: Record<string, number>;
  notifications: unknown[];
  elapsed_ms: number;
  /** null on success; the error message otherwise. */
  error: string | null;
  [key: string]: unknown;
}
