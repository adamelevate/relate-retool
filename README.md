No setup step. It's plain JavaScript, so there's no loading or init: new RelateDb() works immediately.
Results are text. Queries return a JSON string, so the component parses it for you. Rows come out as objects keyed by column name, which a Table accepts directly.
No saved data. The database lives in memory, and Retool's sandbox has no storage. It starts fresh on each page load, filled by seedScript. To load real data, pass rows from a Retool query in params, for example UNWIND $rows AS r CREATE (:Person {name: r.name}).

Things to watch in Retool

File size. We never saw the size printed. If Retool's editor won't accept a file that big, send me the number from ls -lh relate-js/relate-retool-purejs.js.
Speed. Expect a short delay when the page first loads while the browser parses the file. Queries also run a few times slower than with WebAssembly, which is fine for small and medium graphs.
Retool's hook names. useStateString, useEventCallback and the others come from my memory of Retool's custom-component library, not their current docs. If Retool reports something like "not a function", paste the error and I'll match it to the right API.