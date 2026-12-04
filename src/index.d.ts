import type { RelateDb } from './generated/relate-glue.js';
export { RelateDb, renderResult } from './generated/relate-glue.js';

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
