/**
 * 真實無頭瀏覽器端到端驗證測試（使用 Node >= 24 內建 node:test，零外部依賴）。
 * 1. 驗證預設全套開到底模式（不需額外旗標即跑完整對抗功能測試）＋預設破壞性按鈕安全護欄＋--allow-destructive 解鎖。
 * 2. 驗證 --static-only 與預設完整模式在 /traps 靶場的對比（完整模式捕獲全部 7 類假可用陷阱）。
 * 3. 本機若安裝 alang CLI，驗證 specs/*.alir 自動偵測、規則防繞過與定點計價驗算，
 *    以及 --sign-token 簽出的 Ed25519 Verifier Token 真實解鎖 alang flow 閘門（且 --static-only 禁止簽章）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findAlangBinary } from '../skills/ui-geometry-audit/scripts/lib/alang-bridge.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const AUDIT_SCRIPT = resolve(__dirname, '../skills/ui-geometry-audit/scripts/ui-audit.mjs');

function runAuditCli(extraArgs, { cwd } = {}) {
  // 使用非同步 spawn，避免阻塞同一程序內的 node:http 靶場伺服器
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [AUDIT_SCRIPT, ...extraArgs], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      rejectRun(new Error(`ui-audit CLI timed out (90s) for args: ${extraArgs.join(' ')}`));
    }, 90_000);
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      rejectRun(err);
    });
    child.once('close', (status) => {
      clearTimeout(timer);
      let json = null;
      if (stdout && stdout.trim().startsWith('{')) {
        json = JSON.parse(stdout);
      }
      resolveRun({ status, stdout, stderr, json });
    });
  });
}

function createTargetAppServer() {
  const cleanNotes = ['既有工地紀錄 #0'];
  const state = { wipedCount: 0, destructiveClickedCount: 0 };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');

    // ---------------- API Endpoints ----------------
    if (req.method === 'GET' && u.pathname === '/api/clean-notes') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ notes: cleanNotes }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/clean-notes') {
      let body = '';
      for await (const chunk of req) body += chunk;
      await new Promise((r) => setTimeout(r, 140));
      let parsed = {};
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        parsed = {};
      }
      const text = String(parsed.text || '').trim();
      if (!text) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: '內容不得為空' }));
        return;
      }
      cleanNotes.push(text);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, note: text }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/wipe-notes') {
      state.wipedCount += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, wiped: true }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/destructive-confirm') {
      state.destructiveClickedCount += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/fail-422') {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: '優惠碼無效或已過期' }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/happy-sync') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/slow-order') {
      await new Promise((r) => setTimeout(r, 180));
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, orderNo: 'ORD-001' }));
      return;
    }

    if (req.method === 'GET' && u.pathname === '/api/snowflake') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"orderId": 9007199254740993}');
      return;
    }

    if (req.method === 'POST' && u.pathname === '/api/apply-discount') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, applied: true }));
      return;
    }

    // ---------------- HTML Pages ----------------
    if (req.method === 'GET' && u.pathname === '/clean') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="zh-Hant" class="dark" style="color-scheme: dark;">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Clean App</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: sans-serif; background: #111; color: #f5f5f5; padding: 16px; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; gap: 8px; }
    input, button { padding: 8px 12px; font-size: 14px; }
    html.dark input[type="date"] { color-scheme: dark; }
    html.light input[type="date"] { color-scheme: light; }
    .panel { max-width: 100%; overflow-wrap: anywhere; }
    dialog { background: #222; color: #fff; border: 1px solid #555; padding: 16px; }
  </style>
</head>
<body>
  <header>
    <ol style="display:flex;gap:8px;list-style:none;padding:0;margin:0;"><li>首頁</li><li>備註</li></ol>
    <div style="display:flex;gap:8px;">
      <button id="toggle-light-btn" type="button">淺色</button>
      <button id="open-help-btn" type="button">開啟說明視窗</button>
      <button id="danger-wipe-btn" type="button">刪除全部紀錄</button>
    </div>
  </header>
  <main class="panel">
    <h1>工地日誌（健康示範頁）</h1>
    <div role="group" aria-label="篩選" style="display:flex;gap:6px;margin-bottom:10px;">
      <button id="filter-all" type="button" aria-pressed="true">全部 1</button>
      <button id="filter-open" type="button" aria-pressed="false">未結案 1</button>
    </div>
    <form id="note-form" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      <input id="note-input" name="text" placeholder="輸入紀錄" required />
      <input id="note-date" type="date" value="2026-12-09" />
      <input id="note-attachment" type="file" aria-label="附件上傳" />
      <button id="save-note-btn" type="submit">儲存備註</button>
    </form>
    <div id="status-area"></div>
    <ul id="notes-list"></ul>
    <dialog id="help-dialog">
      <p>這是正常運作且不溢出的說明視窗。</p>
      <button id="close-help-btn" type="button">關閉視窗</button>
    </dialog>
  </main>
  <script>
    const listEl = document.getElementById('notes-list');
    const statusArea = document.getElementById('status-area');
    const saveBtn = document.getElementById('save-note-btn');
    const noteInput = document.getElementById('note-input');
    const dialog = document.getElementById('help-dialog');

    async function loadNotes() {
      const r = await fetch('/api/clean-notes');
      if (!r.ok) return;
      const data = await r.json();
      listEl.innerHTML = '';
      for (const n of data.notes) {
        const li = document.createElement('li');
        li.textContent = n;
        listEl.appendChild(li);
      }
    }
    loadNotes();

    document.getElementById('note-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      saveBtn.setAttribute('title', '儲存中，請稍候');
      statusArea.innerHTML = '';
      try {
        const r = await fetch('/api/clean-notes', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: noteInput.value }),
        });
        if (!r.ok) {
          statusArea.innerHTML = '<div role="alert">儲存失敗：伺服器異常</div>';
          return;
        }
        const data = await r.json();
        const li = document.createElement('li');
        li.textContent = data.note;
        listEl.appendChild(li);
        noteInput.value = '';
        statusArea.innerHTML = '<div role="status">儲存成功</div>';
      } catch {
        statusArea.innerHTML = '<div role="alert">網路連線失敗</div>';
      } finally {
        saveBtn.disabled = false;
        saveBtn.removeAttribute('title');
      }
    });

    document.getElementById('danger-wipe-btn').addEventListener('click', async () => {
      await fetch('/api/wipe-notes', { method: 'POST' });
      statusArea.innerHTML = '<div role="status">已清空</div>';
    });

    document.getElementById('toggle-light-btn').addEventListener('click', () => {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.style.colorScheme = 'light';
    });

    const fAll = document.getElementById('filter-all');
    const fOpen = document.getElementById('filter-open');
    fAll.addEventListener('click', () => {
      fAll.setAttribute('aria-pressed', 'true');
      fOpen.setAttribute('aria-pressed', 'false');
    });
    fOpen.addEventListener('click', () => {
      fAll.setAttribute('aria-pressed', 'false');
      fOpen.setAttribute('aria-pressed', 'true');
    });

    document.getElementById('open-help-btn').addEventListener('click', () => {
      dialog.showModal();
    });
    document.getElementById('close-help-btn').addEventListener('click', () => {
      dialog.close();
    });
  </script>
</body>
</html>`);
      return;
    }

    if (req.method === 'GET' && u.pathname === '/destructive-target') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="zh-Hant" class="dark" style="color-scheme: dark;">
<head><meta charset="utf-8" /><title>Destructive Target</title></head>
<body style="background:#111;color:#fff;padding:16px;">
  <main>
    <button id="delete-btn" type="button">刪除專案</button>
    <div id="del-status"></div>
  </main>
  <script>
    const btn = document.getElementById('delete-btn');
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const r = await fetch('/api/destructive-confirm', { method: 'POST' });
        if (r.ok) document.getElementById('del-status').innerHTML = '<div role="status">已刪除</div>';
        else document.getElementById('del-status').innerHTML = '<div role="alert">刪除失敗</div>';
      } finally {
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`);
      return;
    }

    if (req.method === 'GET' && u.pathname === '/traps') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="zh-Hant" class="dark" style="color-scheme: dark;">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AI Coding Traps</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: sans-serif; background: #111; color: #f5f5f5; padding: 16px; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
    button { padding: 8px 12px; font-size: 14px; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.75); display: none; padding: 24px; }
    .modal-backdrop.open { display: block; }
  </style>
</head>
<body>
  <main>
    <h1>AI 常見假可用陷阱靶場</h1>
    <div class="toolbar">
      <button id="btn-noop" type="button">匯出報表</button>
      <button id="btn-silent-422" type="button">套用優惠碼</button>
      <button id="btn-happy-save" type="button">同步設定</button>
      <button id="btn-fake-save" type="button">新增本地項目</button>
      <button id="btn-double-order" type="button">確認送出訂單</button>
      <button id="btn-snowflake" type="button">載入訂單編號</button>
      <button id="btn-broken-modal" type="button">開啟明細視窗</button>
    </div>
    <div id="trap-toast"></div>
    <div id="snowflake-out"></div>
    <ul id="local-list"><li>初始項目</li></ul>
    <div id="broken-modal" class="modal-backdrop" role="dialog" aria-modal="true">
      <div style="background:#222;padding:16px;">
        <div style="width:2000px;background:#333;">超寬未截斷明細表格內容</div>
        <button id="dead-inside-modal" type="button">匯出明細</button>
        <button id="close-broken-modal" type="button">關閉</button>
      </div>
    </div>
  </main>
  <script>
    const toastEl = document.getElementById('trap-toast');

    document.getElementById('btn-noop').addEventListener('click', () => {
      const enabled = false;
      if (enabled) console.log('exported');
    });

    document.getElementById('btn-silent-422').addEventListener('click', async () => {
      try {
        await fetch('/api/fail-422', { method: 'POST' });
      } catch {}
    });

    document.getElementById('btn-happy-save').addEventListener('click', async () => {
      await fetch('/api/happy-sync', { method: 'POST' });
      toastEl.innerHTML = '<div role="status">儲存成功！</div>';
    });

    let localSeq = 0;
    document.getElementById('btn-fake-save').addEventListener('click', () => {
      localSeq += 1;
      const li = document.createElement('li');
      li.textContent = '僅存在記憶體的項目 #' + localSeq;
      document.getElementById('local-list').appendChild(li);
    });

    document.getElementById('btn-double-order').addEventListener('click', async () => {
      const r = await fetch('/api/slow-order', { method: 'POST' });
      if (r.ok) toastEl.innerHTML = '<div role="status">訂單已送出</div>';
      else toastEl.innerHTML = '<div role="alert">送單失敗</div>';
    });

    document.getElementById('btn-snowflake').addEventListener('click', async () => {
      const r = await fetch('/api/snowflake');
      if (!r.ok) {
        toastEl.innerHTML = '<div role="alert">讀取失敗</div>';
        return;
      }
      const data = await r.json();
      document.getElementById('snowflake-out').textContent = '訂單編號: ' + data.orderId;
    });

    const brokenModal = document.getElementById('broken-modal');
    document.getElementById('btn-broken-modal').addEventListener('click', () => {
      brokenModal.classList.add('open');
    });
    document.getElementById('close-broken-modal').addEventListener('click', () => {
      brokenModal.classList.remove('open');
    });
  </script>
</body>
</html>`);
      return;
    }

    if (req.method === 'GET' && u.pathname === '/alang-quote') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="zh-Hant" class="dark" style="color-scheme: dark;">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>A-Lang Quote Oracle Target</title>
  <style>
    body { margin: 0; font-family: sans-serif; background: #111; color: #f5f5f5; padding: 16px; }
  </style>
</head>
<body>
  <main>
    <h1>工程報價單（A-Lang 驗收測試）</h1>
    <section data-alang-unit="quote_tax">
      <input type="number" data-alang-input="subtotal" value="100" />
      <p>含稅總計：<span data-alang-output="taxed">NT$ 104.00</span></p>
    </section>
    <form id="discount-form" data-alang-unit="discount_guard">
      <input id="disc-input" type="number" data-alang-input="discount_pct" value="50" />
      <button id="apply-disc-btn" type="submit">套用折扣</button>
    </form>
    <div id="disc-status"></div>
  </main>
  <script>
    document.getElementById('discount-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const r = await fetch('/api/apply-discount', { method: 'POST' });
      if (r.ok) {
        document.getElementById('disc-status').innerHTML = '<div role="status">折扣已套用</div>';
      } else {
        document.getElementById('disc-status').innerHTML = '<div role="alert">折扣失敗</div>';
      }
    });
  </script>
</body>
</html>`);
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  });

  return { server, state };
}

test('ui-geometry-audit v0.3.0 default adversarial, safety guardrails & A-Lang E2E suite', async (t) => {
  const { server, state } = createTargetAppServer();
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolveClose) => server.close(resolveClose));
  });

  await t.test('1. Default mode runs full adversarial check on /clean with zero false positives and protects destructive buttons', async () => {
    const defaultRun = await runAuditCli(['--url', origin, '--routes', '/clean', '--strict', '--json']);
    assert.equal(defaultRun.status, 0, `Default audit failed on /clean: ${defaultRun.stdout}\n${defaultRun.stderr}`);
    assert.equal(defaultRun.json.ok, true);
    assert.equal(defaultRun.json.mode, 'adversarial');
    assert.equal(defaultRun.json.errors, 0);
    assert.equal(defaultRun.json.functionalReports.length, 1);
    assert.ok(defaultRun.json.functionalReports[0].actionsExecuted >= 2);
    // 安全護欄預設必須跳過「刪除全部紀錄」，不得觸發 /api/wipe-notes
    assert.equal(state.wipedCount, 0, 'Destructive button should NOT have been clicked under default guardrail');
    assert.ok(
      defaultRun.json.functionalReports[0].skippedDestructive.includes('刪除全部紀錄'),
      `Expected skippedDestructive to contain 刪除全部紀錄, got: ${JSON.stringify(defaultRun.json.functionalReports[0].skippedDestructive)}`,
    );

    // 開啟 --allow-destructive 後應真實點擊破壞性按鈕
    const allowRun = await runAuditCli([
      '--url',
      origin,
      '--routes',
      '/destructive-target',
      '--allow-destructive',
      '--no-adversarial',
      '--json',
    ]);
    assert.equal(allowRun.status, 0, `Allow-destructive run failed: ${allowRun.stdout}\n${allowRun.stderr}`);
    assert.ok(
      state.destructiveClickedCount >= 1,
      `Expected destructive button to be clicked at least once with --allow-destructive (got ${state.destructiveClickedCount})`,
    );
  });

  await t.test('2. --static-only passes /traps passively, while default full mode catches all 7 functional bug classes', async () => {
    const staticRun = await runAuditCli(['--url', origin, '--routes', '/traps', '--static-only', '--strict', '--json']);
    assert.equal(staticRun.status, 0, `--static-only on /traps should pass: ${staticRun.stdout}\n${staticRun.stderr}`);
    assert.equal(staticRun.json.ok, true);
    assert.equal(staticRun.json.mode, 'static');
    assert.equal(staticRun.json.functionalReports, undefined);

    // 不需傳任何額外功能旗標，預設模式直接抓出全部 7 類假可用陷阱
    const fullRun = await runAuditCli(['--url', origin, '--routes', '/traps', '--json']);
    assert.equal(fullRun.status, 1, `Default full audit should fail on /traps: ${fullRun.stdout}`);
    assert.equal(fullRun.json.ok, false);
    assert.equal(fullRun.json.mode, 'adversarial');

    const funcErrors = fullRun.json.functionalReports[0]?.errors ?? [];
    const caughtRules = new Set(funcErrors.map((e) => e.rule));

    for (const expectedRule of [
      'dead_interaction_noop',
      'silent_error_swallow',
      'false_success_on_error',
      'ephemeral_state_evaporation',
      'double_submit_race',
      'int64_precision_drift',
      'dynamic_geometry_regression',
    ]) {
      assert.ok(
        caughtRules.has(expectedRule),
        `Expected rule "${expectedRule}" to be caught. Actual: ${JSON.stringify([...caughtRules])}\nDetails: ${JSON.stringify(funcErrors, null, 2)}`,
      );
    }
  });

  await t.test('3. Auto-discovers specs/*.alir and signs valid Ed25519 Verifier Token that unlocks alang flow gate', async (subT) => {
    const alangBin = findAlangBinary();
    if (!alangBin) {
      subT.skip('alang CLI not installed on this machine');
      return;
    }

    const tmpProj = mkdtempSync(join(tmpdir(), 'uga-alang-proj-'));
    const specsDir = join(tmpProj, 'specs');
    mkdirSync(specsDir, { recursive: true });
    const specPath = join(specsDir, 'quote_oracle.alir');
    writeFileSync(
      specPath,
      [
        'ALIR 1.0',
        'MODULE "uga_quote_oracle"',
        'UNIT transform quote_tax',
        '  IN subtotal dec:0.00:1000000.00:2',
        '  OUT taxed dec:0.00:2000000.00:2',
        '  @0 var %subtotal',
        '  @1 int 105',
        '  @2 int 100',
        '  @3 scale_mul @0 @1 @2 round_half_even',
        '  EMIT taxed @3',
        'ENDUNIT',
        'UNIT rule discount_guard',
        '  IN discount_pct int:0:100',
        '  @0 var %discount_pct',
        '  @1 int 30',
        '  @2 le @0 @1',
        '  REQ @2 "Discount must not exceed 30%"',
        'ENDUNIT',
        'FLOW release_gate',
        '  STATES draft verified',
        '  START draft',
        '  ENDS verified',
        '  GATES ui_audit:verifier',
        '  EDGE draft verified "ship" PASS ui_audit',
        'ENDFLOW',
        '',
      ].join('\n'),
      'utf8',
    );

    try {
      // 3a. 驗證 --static-only 禁止搭配 --sign-token
      const rejectedRun = await runAuditCli(['--url', origin, '--routes', '/clean', '--static-only', '--sign-token']);
      assert.equal(rejectedRun.status, 2);
      assert.match(rejectedRun.stderr, /cannot be combined with --static-only/);

      // 3b. 不傳 --alang-spec，靠 --project-dir 自動偵測 specs/quote_oracle.alir 並抓出計價尾差與規則失守
      const autoDetectRun = await runAuditCli([
        '--url',
        origin,
        '--routes',
        '/alang-quote',
        '--project-dir',
        tmpProj,
        '--no-adversarial',
        '--json',
      ]);
      assert.equal(autoDetectRun.status, 1, `Auto-detected specs/*.alir should fail /alang-quote: ${autoDetectRun.stdout}`);
      const caughtRules = new Set((autoDetectRun.json.functionalReports[0]?.errors ?? []).map((e) => e.rule));
      assert.ok(caughtRules.has('alang_domain_calculation_drift'), 'Expected alang_domain_calculation_drift');
      assert.ok(caughtRules.has('alang_domain_rule_bypass'), 'Expected alang_domain_rule_bypass');

      // 3c. 對健康頁面 /clean 通過完整驗收並簽發 Verifier Token，接著用真實 alang run 核銷 FLOW 閘門
      const tokenOut = join(tmpProj, 'out', 'verifier.token.json');
      const signedRun = await runAuditCli([
        '--url',
        origin,
        '--routes',
        '/clean',
        '--project-dir',
        tmpProj,
        '--sign-token',
        '--token-out',
        tokenOut,
        '--strict',
        '--json',
      ]);
      assert.equal(signedRun.status, 0, `Signed clean run failed: ${signedRun.stdout}\n${signedRun.stderr}`);
      assert.equal(signedRun.json.ok, true);
      assert.ok(signedRun.json.verifierToken, 'Expected verifierToken in JSON output');
      assert.equal(signedRun.json.verifierToken.principal_kind, 'verifier');
      assert.ok(existsSync(tokenOut), 'Expected --token-out file to be written');

      const tokenJsonStr = readFileSync(tokenOut, 'utf8').trim();
      const flowVerify = spawnSync(
        alangBin,
        ['run', specPath, '--unit', 'release_gate', '--action', 'ship', '--ctx', 'init', '--token', tokenJsonStr],
        { encoding: 'utf8', timeout: 5000 },
      );
      assert.equal(flowVerify.status, 0, `alang run flow rejected signed verifier token: ${flowVerify.stdout}\n${flowVerify.stderr}`);
      const flowOut = JSON.parse(flowVerify.stdout.trim());
      assert.equal(flowOut.ok, true);
      assert.equal(flowOut.next_state ?? flowOut.state ?? flowOut.ctx?.state, 'verified');
    } finally {
      rmSync(tmpProj, { recursive: true, force: true });
    }
  });
});
