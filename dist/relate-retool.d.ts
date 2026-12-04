// relate-retool types (single file, pairs with relate-retool.js).
export class RelateDb {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Run a script of one or more statements (`relate::run_script_wire`,
     * ADR-0131): one envelope per statement run, stopping after the first
     * error; none for a blank or comment-only script.
     */
    executeScript(script: string, params_json?: string | null): string[];
    /**
     * Run one statement (`relate::execute_wire`): its wire envelope.
     */
    execute(query: string, params_json?: string | null): string;
    /**
     * `readOnly` loads once and refuses writes (ADR-0136). Omit it, or pass
     * false, to keep the writable open. `new RelateDb()` stays writable.
     * `preview` is the typed preview opt-in (ADR-0719) — a comma-separated
     * feature-name list, the same grammar as the CLI's `--preview`; the
     * only opt-in source a wasm host has, unioned at the open with the
     * store's own `relate.yaml`. A bad name fails the construction.
     */
    constructor(read_only?: boolean | null, preview?: string | null);
    /**
     * Open `opfs://<name>` in a dedicated worker (ADR-0145).
     *
     * `<name>` is one segment of 1–64 characters from `[A-Za-z0-9_-]`.
     * On the page thread this rejects before touching OPFS. `readOnly`
     * loads once and refuses writes (ADR-0136); omit it to stay writable.
     * `preview` is the typed preview opt-in (ADR-0719) — the same grammar
     * as the constructor's, the only opt-in source a wasm host has,
     * unioned at the open with the store's own `relate.yaml`.
     */
    static open(uri: string, read_only?: boolean | null, preview?: string | null): Promise<RelateDb>;
    /**
     * Reset to a fresh, empty store of the same backing, keeping the
     * handle's own open request (ADR-0719: a reset never silently
     * narrows the dialect). One dispatch on the typed backing: a parked
     * failed reset and a handle opened read-only both refuse.
     */
    reset(): void;
}
export function renderResult(envelopes: string[]): string;

export const RELATE_VERSION: string;

export interface RelateResult<Row = Record<string, unknown>> {
  columns: string[];
  columnTypes?: string[];
  /** One object per row, keyed by column name. Integers beyond 2^53 are bigint. */
  rows: Row[];
  stats: Record<string, number>;
  notifications: unknown[];
  elapsed_ms: number;
  error: null;
  [key: string]: unknown;
}

export class RelateCspError extends Error {
  name: 'RelateCspError';
  cause: unknown;
}

export class RelateQueryError extends Error {
  name: 'RelateQueryError';
  envelope: Record<string, unknown> & { error: string };
}

export class RelateClient {
  readonly db: RelateDb;
  /** True after the engine trapped; create a new client. */
  readonly poisoned: boolean;
  run<Row = Record<string, unknown>>(cypher: string, params?: Record<string, unknown>): RelateResult<Row>;
  runScript(script: string, params?: Record<string, unknown>): RelateResult[];
  executeRaw(cypher: string, params?: Record<string, unknown>): Record<string, unknown>;
  reset(): void;
  close(): void;
}

/** Load the engine once per page (decodes and compiles the inlined wasm). */
export function initRelate(): Promise<void>;
/** Load the engine if needed and open a fresh in-memory database. */
export function createRelate(options?: { readOnly?: boolean; preview?: string }): Promise<RelateClient>;

export function parseEnvelope(text: string): unknown;
export function isWasmTrap(err: unknown): boolean;
