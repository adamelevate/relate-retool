// Example Retool custom component. Put relate-retool.js (+ .d.ts) from dist/ in the same folder.
// Export it from your library's src/index.tsx:  export { RelateGraph } from './RelateGraph'
//
// Inputs (set from the Retool inspector / other components):
//   seedScript  - Cypher run once when the database is created (CREATE ... ;)
//   query       - Cypher run whenever it changes
//   params      - object of query parameters ($name in Cypher)
// Outputs (readable as {{ relateGraph1.rows }} etc.):
//   rows, columns, error
import React, { useEffect, useRef, useState, type FC } from 'react';
import { Retool } from '@tryretool/custom-component-support';
import { createRelate, RelateCspError, type RelateClient } from './relate-retool';

export const RelateGraph: FC = () => {
  const [seedScript] = Retool.useStateString({ name: 'seedScript', initialValue: '' });
  const [query] = Retool.useStateString({ name: 'query', initialValue: 'MATCH (n) RETURN n LIMIT 25' });
  const [params] = Retool.useStateObject({ name: 'params', initialValue: {} });

  const [, setRows] = Retool.useStateArray({ name: 'rows', inspector: 'hidden', initialValue: [] });
  const [, setColumns] = Retool.useStateArray({ name: 'columns', inspector: 'hidden', initialValue: [] });
  const [error, setError] = Retool.useStateString({ name: 'error', inspector: 'hidden', initialValue: '' });
  const onResult = Retool.useEventCallback({ name: 'result' });

  const dbRef = useRef<RelateClient | null>(null);
  const [ready, setReady] = useState(false);

  // Create the in-memory database (and re-seed) when seedScript changes.
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    createRelate()
      .then((db) => {
        if (cancelled) { db.close(); return; }
        if (seedScript.trim()) db.runScript(seedScript);
        dbRef.current?.close();
        dbRef.current = db;
        setReady(true);
      })
      .catch((e) => setError(e instanceof RelateCspError ? e.message : String(e?.message ?? e)));
    return () => { cancelled = true; };
  }, [seedScript]);

  // Run the query whenever it (or its params) changes.
  useEffect(() => {
    const db = dbRef.current;
    if (!ready || !db || !query.trim()) return;
    try {
      const res = db.run(query, params as Record<string, unknown>);
      // bigint is not JSON-serialisable across Retool's state bridge.
      const rows = JSON.parse(JSON.stringify(res.rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
      setRows(rows);
      setColumns(res.columns);
      setError('');
      onResult();
    } catch (e: any) {
      if (db.poisoned) dbRef.current = null;
      setError(String(e?.message ?? e));
    }
  }, [ready, query, JSON.stringify(params)]);

  useEffect(() => () => dbRef.current?.close(), []);

  return (
    <div style={{ fontFamily: 'sans-serif', fontSize: 12, padding: 8 }}>
      {error ? <span style={{ color: '#c00' }}>{error}</span> : ready ? 'Relate ready' : 'Loading Relate…'}
    </div>
  );
};
