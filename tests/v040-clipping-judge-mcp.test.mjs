// v0.4.0 E2E test suite:
//   1. Rule 15 floating_layer_not_clipped (ancestor overflow:hidden & sticky/fixed header z-index cutoffs)
//   2. Actionable CSS/DOM fixHint on violations
//   3. --harness2-judge zero-vision-token verdict contract (strict boolean passed, finite [0,1] score, evidenceSha256)
//   4. Zero-dependency stdio MCP server (initialize, tools/list, ui_audit_judge_harness2)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const AUDIT_SCRIPT = fileURLToPath(new URL('../skills/ui-geometry-audit/scripts/ui-audit.mjs', import.meta.url));
const MCP_SCRIPT = fileURLToPath(new URL('../skills/ui-geometry-audit/scripts/mcp-server.mjs', import.meta.url));

function runAudit(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [AUDIT_SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function startFixtureServer() {
  const pages = {
    '/clipped-overflow': `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin: 0; font-family: sans-serif; }
      header { position: relative; height: 48px; background: #1e293b; color: #fff; overflow: hidden; display: flex; align-items: center; padding: 0 16px; }
      .menu-wrap { position: relative; }
      [role="menu"] { position: absolute; top: 32px; left: 0; width: 180px; height: 140px; background: #0f172a; color: #fff; padding: 8px; }
    </style></head><body>
      <header id="top-bar">
        <div class="menu-wrap">
          <button type="button" aria-haspopup="menu" aria-expanded="true">Indicators</button>
          <div id="indicators-menu" role="menu" aria-label="Indicators">SMA / EMA / RSI / MACD</div>
        </div>
      </header>
      <main style="padding:24px">Chart canvas</main>
    </body></html>`,

    '/clipped-header-zindex': `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin: 0; font-family: sans-serif; }
      header { position: fixed; top: 0; left: 0; right: 0; height: 64px; z-index: 100; background: #111827; color: #fff; padding: 12px; }
      .panel { position: relative; margin-top: 24px; }
      [role="menu"] { position: fixed; top: 20px; left: 40px; width: 200px; height: 120px; z-index: 10; background: #ffffff; color: #111; border: 1px solid #ccc; }
    </style></head><body>
      <header id="sticky-nav">App Header</header>
      <main class="panel">
        <div id="symbol-menu" role="menu" aria-label="Symbols">BTCUSD / ETHUSD</div>
      </main>
    </body></html>`,

    '/clean-menu': `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin: 0; font-family: sans-serif; }
      header { position: fixed; top: 0; left: 0; right: 0; height: 48px; z-index: 20; background: #111827; color: #fff; padding: 12px; box-sizing: border-box; }
      main { padding: 72px 24px 24px; }
      #portal-menu { position: fixed; top: 56px; left: 24px; width: 200px; height: 110px; z-index: 200; background: #fff; color: #111; border: 1px solid #cbd5e1; padding: 8px; }
    </style></head><body>
      <header id="clean-nav"><span>Clean Header</span></header>
      <main><p>All clear</p></main>
      <div id="portal-menu" role="menu" aria-label="Indicators">SMA / EMA / RSI</div>
    </body></html>`,
  };

  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const html = pages[req.url] ?? pages['/clean-menu'];
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('v0.4.0 floating-menu clipping, fixHints, Harness2 judge & stdio MCP E2E', { timeout: 180_000 }, async (t) => {
  const server = await startFixtureServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());

  await t.test('catches dropdown clipped by overflow:hidden header ancestor (opentick#21 pattern) with CSS fixHint', async () => {
    const { code, stdout, stderr } = await runAudit([
      '--url', origin,
      '--routes', '/clipped-overflow',
      '--viewports', '1280x800',
      '--themes', 'light',
      '--static-only',
      '--strict',
      '--json',
    ]);
    assert.equal(code, 1, stderr);
    const report = JSON.parse(stdout);
    const clipErr = report.reports[0].errors.find((e) => e.rule === 'floating_layer_not_clipped');
    assert.ok(clipErr, `Expected floating_layer_not_clipped, got: ${JSON.stringify(report.reports[0].errors)}`);
    assert.match(clipErr.detail, /clipped by ancestor <header#top-bar>/i);
    assert.match(clipErr.fixHint, /overflow|portal/i);
  });

  await t.test('catches dropdown painted under sticky/fixed header due to z-index with z-index fixHint', async () => {
    const { code, stdout, stderr } = await runAudit([
      '--url', origin,
      '--routes', '/clipped-header-zindex',
      '--viewports', '1280x800',
      '--themes', 'light',
      '--static-only',
      '--strict',
      '--json',
    ]);
    assert.equal(code, 1, stderr);
    const report = JSON.parse(stdout);
    const clipErr = report.reports[0].errors.find((e) => e.rule === 'floating_layer_not_clipped');
    assert.ok(clipErr, `Expected floating_layer_not_clipped, got: ${JSON.stringify(report.reports[0].errors)}`);
    assert.match(clipErr.detail, /covered by sticky\/fixed <header#sticky-nav>/i);
    assert.match(clipErr.fixHint, /z-index/i);
  });

  await t.test('--harness2-judge emits strict boolean verdict, finite [0,1] score, 0 vision tokens & SHA-256 digest', async () => {
    const failRes = await runAudit([
      '--url', origin,
      '--routes', '/clipped-overflow',
      '--viewports', '1280x800',
      '--themes', 'light',
      '--static-only',
      '--strict',
      '--harness2-judge',
    ]);
    assert.equal(failRes.code, 1);
    const failVerdict = JSON.parse(failRes.stdout);
    assert.equal(failVerdict.schema, 'harness2.ui_judge.v1');
    assert.equal(failVerdict.verdict, 'FAIL');
    assert.strictEqual(failVerdict.passed, false);
    assert.equal(typeof failVerdict.score, 'number');
    assert.ok(Number.isFinite(failVerdict.score) && failVerdict.score >= 0 && failVerdict.score < 1);
    assert.equal(failVerdict.visionTokensUsed, 0);
    assert.equal(failVerdict.evidenceSha256.length, 64);
    assert.ok(failVerdict.failures.some((f) => f.rule === 'floating_layer_not_clipped' && f.fixHint.length > 10));

    const passRes = await runAudit([
      '--url', origin,
      '--routes', '/clean-menu',
      '--viewports', '1280x800',
      '--themes', 'light',
      '--static-only',
      '--strict',
      '--harness2-judge',
    ]);
    assert.equal(passRes.code, 0, passRes.stderr);
    const passVerdict = JSON.parse(passRes.stdout);
    assert.equal(passVerdict.verdict, 'PASS');
    assert.strictEqual(passVerdict.passed, true);
    assert.equal(passVerdict.score, 1);
    assert.equal(passVerdict.failures.length, 0);
  });

  await t.test('stdio MCP server serves initialize, tools/list, and ui_audit_judge_harness2 over JSON-RPC 2.0', async () => {
    const mcp = spawn(process.execPath, [MCP_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
    t.after(() => mcp.kill());

    const responses = new Map();
    let waiters = [];
    let buf = '';
    mcp.stdout.on('data', (chunk) => {
      buf += String(chunk);
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        responses.set(msg.id, msg);
        const nextWaiters = [];
        for (const w of waiters) {
          if (w.id === msg.id) w.resolve(msg);
          else nextWaiters.push(w);
        }
        waiters = nextWaiters;
      }
    });

    const callRpc = (id, method, params = {}) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`MCP timeout for ${method}`)), 45_000);
        waiters.push({
          id,
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
        });
        mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });

    const init = await callRpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
    assert.equal(init.result.serverInfo.name, 'ui-geometry-audit-mcp');

    const list = await callRpc(2, 'tools/list');
    const names = list.result.tools.map((tool) => tool.name);
    assert.deepEqual(names, ['ui_audit_run', 'ui_audit_judge_harness2']);

    const judgeCall = await callRpc(3, 'tools/call', {
      name: 'ui_audit_judge_harness2',
      arguments: {
        url: origin,
        routes: '/clipped-overflow',
        staticOnly: true,
        noAlang: true,
      },
    });
    assert.equal(judgeCall.result.isError, false);
    const verdict = judgeCall.result.structuredContent;
    assert.equal(verdict.schema, 'harness2.ui_judge.v1');
    assert.equal(verdict.passed, false);
    assert.ok(verdict.failures.some((f) => f.rule === 'floating_layer_not_clipped'));
  });
});
