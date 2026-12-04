// Mimics Retool's new app builder: the app runs in a sandboxed iframe with
// no allow-same-origin (opaque origin, no storage) under a 'self'-only CSP.
//   /            outer page with two iframes
//   /frame?wasm=1  CSP with 'wasm-unsafe-eval'   /frame?wasm=0  without it
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const bundle = await build({ entryPoints: [join(here, 'entry.js')], bundle: true, format: 'iife', write: false, minify: true });
const js = bundle.outputFiles[0].text;
console.log(`bundle: ${(js.length / 1024 / 1024).toFixed(2)} MB`);

const csp = (wasm, nonce) => [
  "default-src 'self'", `script-src 'self' 'nonce-${nonce}'${wasm ? " 'wasm-unsafe-eval'" : ''}`, "connect-src 'self'",
  "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "object-src 'none'",
  'sandbox allow-scripts allow-forms allow-popups',
].join('; ');

const port = Number(process.env.PORT || 5178);
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<h3>relate-retool sandbox test</h3>
<p>With 'wasm-unsafe-eval':</p><iframe sandbox="allow-scripts allow-forms allow-popups" src="/frame?wasm=1" width="900" height="140"></iframe>
<p>Without it:</p><iframe sandbox="allow-scripts allow-forms allow-popups" src="/frame?wasm=0" width="900" height="140"></iframe>`);
  } else if (url.pathname === '/frame') {
    // Inline script with a nonce: Retool's own bundle is likewise served by
    // the app origin, never fetched from a third-party host.
    const nonce = Math.random().toString(36).slice(2);
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': csp(url.searchParams.get('wasm') === '1', nonce) });
    res.end(`<pre id="out" style="white-space:pre-wrap"></pre><script nonce="${nonce}">${js.replace(/<\/script/gi, '<\\/script')}</script>`);
  } else { res.writeHead(404); res.end(); }
}).listen(port, () => console.log(`http://localhost:${port}/`));
