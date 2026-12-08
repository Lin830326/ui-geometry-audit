#!/usr/bin/env node
// Serves the demo pages on 127.0.0.1 for trying `ui-audit.mjs --states`. Usage: node serve-demo.mjs [port]
//   /         states-demo.html    dialogs and tabs (states.example.json)
//   /results  results-demo.html   a result made in a dialog and shown behind it (results.example.json)
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const page = (name) => readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)));
const PAGES = { '/': page('states-demo.html'), '/results': page('results-demo.html') };

export function startDemoServer(port = 4173) {
  const server = createServer((req, res) => {
    // Fixed pages: the request path is never mapped to the filesystem.
    const path = (req.url ?? '').split('?')[0];
    if (Object.hasOwn(PAGES, path)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGES[path]);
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
