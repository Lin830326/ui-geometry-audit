#!/usr/bin/env node
// Serves states-demo.html on 127.0.0.1 for trying `ui-audit.mjs --states`. Usage: node serve-demo.mjs [port]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('./states-demo.html', import.meta.url)));

export function startDemoServer(port = 4173) {
  const server = createServer((req, res) => {
    // Fixed single page: the request path is never mapped to the filesystem.
    if (req.url === '/' || req.url?.startsWith('/?')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.argv[2] ?? 4173);
  const server = await startDemoServer(port);
  console.log(`states demo: http://127.0.0.1:${server.address().port}`);
}
