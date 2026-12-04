import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRelate, RelateQueryError, RELATE_VERSION } from '../src/index.js';

test('in-memory graph round trip', async () => {
  const db = await createRelate();
  db.runScript("CREATE (:Person {name: 'Alice'})-[:KNOWS]->(:Person {name: 'Bob'})");
  const res = db.run('MATCH (a:Person)-[:KNOWS]->(b) RETURN a.name AS a, b.name AS b');
  console.log('relate', RELATE_VERSION, JSON.stringify(res));
  assert.deepEqual(res.columns, ['a', 'b']);
  assert.deepEqual(res.rows, [{ a: 'Alice', b: 'Bob' }]);
});

test('params and errors', async () => {
  const db = await createRelate();
  assert.deepEqual(db.run('RETURN $x + 1 AS y', { x: 41 }).rows, [{ y: 42 }]);
  assert.throws(() => db.run('MATCH (n RETURN n'), RelateQueryError);
});

test('opfs is refused cleanly', async () => {
  const { RelateDb } = await import('../src/index.js');
  await assert.rejects(RelateDb.open('opfs://x'));
});
