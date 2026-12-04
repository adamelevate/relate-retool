import { createRelate, RelateCspError } from '../../src/index.js';
const out = document.getElementById('out');
const log = (o) => { out.textContent += JSON.stringify(o) + '\n'; };
log({ origin: self.origin, storage: (() => { try { localStorage.length; return 'available'; } catch (e) { return 'blocked: ' + e.name; } })() });
const t0 = performance.now();
createRelate().then((db) => {
  db.runScript("CREATE (:Person {name: 'Alice'})-[:KNOWS]->(:Person {name: 'Bob'})");
  const res = db.run('MATCH (a)-[:KNOWS]->(b) RETURN a.name AS a, b.name AS b');
  log({ ok: true, loadMs: Math.round(performance.now() - t0), rows: res.rows });
}).catch((e) => log({ ok: false, name: e.name, isCsp: e instanceof RelateCspError, message: e.message, cause: String(e.cause || '') }));
