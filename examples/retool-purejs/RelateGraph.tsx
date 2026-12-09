// Retool custom component using the pure-JavaScript Relate build (no
// WebAssembly, so Retool's CSP has nothing to block).
//
// Put these three files in the same folder of your component code:
//   relate-retool-purejs.js     (from relate/relate-js/ on the build VM)
//   relate-retool-purejs.d.ts
//   RelateGraph.tsx             (this file)
// and export it from your library's index:  export { RelateGraph } from './RelateGraph'
//
// Inputs (set in the Retool inspector, or bind with {{ }}):
//   seedScript  Cypher run when the database is (re)created, e.g. CREATE ... ; CREATE ...
//   query       Cypher run whenever it, params or seedScript change
//   params      object of query parameters ($name in Cypher)
// Outputs (read as {{ relateGraph1.rows }} etc.):
//   rows, columns, error        and a "result" event after each successful query
import React, { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { Retool } from '@tryretool/custom-component-support';
import { RelateDb, type RelateEnvelope } from './relate-retool-purejs';

function run(db: RelateDb, query: string, params: unknown): RelateEnvelope {
  const env = JSON.parse(db.execute(query, JSON.stringify(params ?? {}))) as RelateEnvelope;
  if (env.error) throw new Error(env.error);
  return env;
}

function runScript(db: RelateDb, script: string): void {
  for (const text of db.executeScript(script)) {
    const env = JSON.parse(text) as RelateEnvelope;
    if (env.error) throw new Error(env.error);
  }
}

// A Rust panic inside the engine surfaces as one of these; the database must
// then be recreated.
const isEngineCrash = (e: unknown) =>
  e instanceof Error && /unreachable|memory access out of bounds|call stack|too much recursion|recursive use of an object/i.test(e.message);

export const RelateGraph: FC = () => {
  const [seedScript] = Retool.useStateString({ name: 'seedScript', initialValue: '' });
  const [query] = Retool.useStateString({ name: 'query', initialValue: 'MATCH (n) RETURN n LIMIT 25' });
  const [params] = Retool.useStateObject({ name: 'params', initialValue: {} });

  const [, setRows] = Retool.useStateArray({ name: 'rows', inspector: 'hidden', initialValue: [] });
  const [, setColumns] = Retool.useStateArray({ name: 'columns', inspector: 'hidden', initialValue: [] });
  const [error, setError] = Retool.useStateString({ name: 'error', inspector: 'hidden', initialValue: '' });
  const onResult = Retool.useEventCallback({ name: 'result' });

  const dbRef = useRef<RelateDb | null>(null);
  const [generation, setGeneration] = useState(0); // bumps when the db is recreated
  const paramsKey = useMemo(() => JSON.stringify(params ?? {}), [params]);

  // (Re)create the database whenever the seed script changes.
  useEffect(() => {
    dbRef.current?.free();
    const db = new RelateDb();
    try {
      if (seedScript.trim()) runScript(db, seedScript);
      setError('');
    } catch (e: any) {
      setError(`seedScript: ${e?.message ?? e}`);
    }
    dbRef.current = db;
    setGeneration((g) => g + 1);
  }, [seedScript]);

  // Run the query.
  useEffect(() => {
    const db = dbRef.current;
    if (!db || !query.trim()) return;
    try {
      const env = run(db, query, JSON.parse(paramsKey));
      setRows(env.rows);
      setColumns(env.columns);
      setError('');
      onResult();
    } catch (e: any) {
      setError(String(e?.message ?? e));
      if (isEngineCrash(e)) {
        dbRef.current = null; // the instance is unusable; next seedScript change recreates it
      }
    }
  }, [generation, query, paramsKey]);

  useEffect(() => () => dbRef.current?.free(), []);

  return (
    <div style={{ fontFamily: 'sans-serif', fontSize: 12, padding: 8 }}>
      {error ? <span style={{ color: '#c00' }}>{error}</span> : 'Relate ready'}
    </div>
  );
};
