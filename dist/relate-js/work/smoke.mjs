globalThis.WebAssembly = undefined; // prove nothing needs WebAssembly
const { RelateDb } = await import(process.argv[2]);
const db = new RelateDb();
db.executeScript("CREATE (:Person {name:'Alice'})-[:KNOWS]->(:Person {name:'Bob'})");
console.log(db.execute('MATCH (a)-[:KNOWS]->(b) RETURN a.name AS a, b.name AS b'));
