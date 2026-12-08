// End-to-end: result-visibility checks and expectVisible/expectHidden against results-demo.html.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDemoServer } from '../skills/ui-geometry-audit/examples/serve-demo.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/ui-geometry-audit/scripts/ui-audit.mjs', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../skills/ui-geometry-audit/examples/results.example.json', import.meta.url));
const ONE = ['--viewports', '1280x800', '--themes', 'light'];

function audit(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const OPEN = [{ click: '#open-chat' }, { waitFor: '#chat[open]' }, { click: '#generate' }];
const PREVIEW = [...OPEN, { click: '#preview' }, { waitFor: '.node' }];

test('result visibility end to end', { timeout: 240_000 }, async (t) => {
  const server = await startDemoServer(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-vis-'));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let n = 0;
  /** Audit one state on the page with the given query; returns its errors as "rule: detail". */
  async function errorsOf(query, steps, extra = []) {
    const file = join(dir, `s${++n}.json`);
    writeFileSync(file, JSON.stringify([{ name: 's', route: `/results${query}`, steps }]));
    const { code, stdout, stderr } = await audit(['--url', url, '--states', file, '--step-timeout', '1500', ...ONE, ...extra, '--json']);
    assert.ok(stdout, stderr);
    const report = JSON.parse(stdout);
    assert.equal(report.checks, 1);
    return { code, errors: report.reports[0].errors.map((e) => `${e.rule}: ${e.detail}`) };
  }

  await t.test('the correct page passes the shipped example at every viewport and theme, also with --strict', async () => {
    const { code, stdout } = await audit(['--url', url, '--states', EXAMPLE, '--strict', '--json']);
    const report = JSON.parse(stdout);
    assert.deepEqual(report.reports.flatMap((r) => [...r.errors, ...r.warnings]), []);
    assert.equal(report.checks, 6);
    assert.equal(code, 0);
  });

  await t.test('empty state left next to content: both rules name the opaque card, not its transparent wrapper', async () => {
    const { code, errors } = await errorsOf('?bug=empty', PREVIEW);
    assert.equal(code, 1);
    assert.equal(errors.length, 2, errors.join('\n'));
    assert.match(errors[0], /^no_empty_with_content: Empty state <div#guide> "No devices yet" is visible together with 3 content element\(s\) in <section#canvas>/);
    assert.match(errors[1], /^content_not_covered: <div\.empty-card> "No devices yet" covers 1 content element\(s\), e\.g\. <article#node-b> "Reactor" at 5\/5 sample points$/);
  });

  await t.test('an overlay marked inert is still found', async () => {
    const { errors } = await errorsOf('?bug=inert', PREVIEW);
    assert.deepEqual(errors, ['content_not_covered: <div.veil> "" covers 3 content element(s), e.g. <article#node-a> "Feed tank" at 5/5 sample points']);
  });

  await t.test('the page is left as it was: inert is put back and pointer events are not forced', async () => {
    const steps = [...PREVIEW, { waitFor: '.veil[inert]' }];
    const file = join(dir, 'twice.json');
    writeFileSync(file, JSON.stringify([{ name: 'a', route: '/results?bug=inert', steps }]));
    // Two viewports audit the same kind of screen twice; the dead-control and occlusion checks run after the first.
    const { stdout } = await audit(['--url', url, '--states', file, '--viewports', '1280x800,1024x700', '--themes', 'light', '--json']);
    const rules = JSON.parse(stdout).reports.map((r) => r.errors.map((e) => e.rule));
    assert.deepEqual(rules, [['content_not_covered'], ['content_not_covered']]);
  });

  await t.test('--overlay-allow adds a legal overlay; --content replaces the content list', async () => {
    const flagged = await errorsOf('?extra=legend', PREVIEW);
    assert.equal(flagged.errors.length, 1);
    assert.match(flagged.errors[0], /^content_not_covered: <div\.legend> "Legend" covers 1 content element\(s\), e\.g\. <article#node-a>/);
    assert.deepEqual((await errorsOf('?extra=legend', PREVIEW, ['--overlay-allow', '.legend'])).errors, []);
    assert.deepEqual((await errorsOf('?extra=legend', PREVIEW, ['--content', '.no-such-thing'])).errors, []);
  });

  await t.test('with a modal open only the modal is checked: what is behind it is not reported as covered', async () => {
    const { errors } = await errorsOf('?bug=modal,empty', PREVIEW);
    assert.deepEqual(errors, []);
  });

  await t.test('expectHidden and expectVisible catch a result shown behind the chat that stayed open', async () => {
    const hidden = await errorsOf('?bug=modal', [...PREVIEW, { expectHidden: '#chat[open]' }]);
    assert.deepEqual(hidden.errors, ['expect_hidden_failed: Step 6/6 (expectHidden selector "#chat[open]") failed: 1 matching element(s) still visible within 1500ms']);
    const behind = await errorsOf('?bug=modal', [...PREVIEW, { expectVisible: '#preview-panel' }]);
    assert.deepEqual(behind.errors, [
      'expect_visible_failed: Step 6/6 (expectVisible selector "#preview-panel") failed: element is rendered but covered by the modal <dialog#chat> within 1500ms',
    ]);
    assert.equal(behind.code, 1);
  });

  await t.test('expectVisible catches a result with no entry left on the page', async () => {
    const { errors } = await errorsOf('?bug=orphan', [...OPEN, { click: '#minimize' }, { expectHidden: '#chat[open]' }, { expectVisible: '#open-pending' }]);
    assert.deepEqual(errors, [
      'expect_visible_failed: Step 6/6 (expectVisible selector "#open-pending") failed: 1 matching element(s) found but none visible within 1500ms',
    ]);
  });

  await t.test('nested modals: the inner dialog counts, the chat under it does not', async () => {
    const inner = [{ click: '#open-chat' }, { click: '#rename' }, { waitFor: '#rename-dialog[open]' }];
    assert.deepEqual((await errorsOf('', [...inner, { expectVisible: '#title' }])).errors, []);
    const under = await errorsOf('', [...inner, { expectVisible: '#minimize' }]);
    assert.deepEqual(under.errors, [
      'expect_visible_failed: Step 4/4 (expectVisible selector "#minimize") failed: element is rendered but covered by the modal <dialog#rename-dialog> within 1500ms',
    ]);
  });

  await t.test('a step that cannot run keeps the rule state_step_failed', async () => {
    const { errors } = await errorsOf('', [{ click: '#no-such-button' }, { expectVisible: '#preview-panel' }]);
    assert.deepEqual(errors, ['state_step_failed: Step 1/2 (click selector "#no-such-button") failed: element not found within 1500ms']);
  });

  await t.test('a selector the browser rejects exits 2 and names the option', async () => {
    const { code, stderr } = await audit(['--url', url, '--routes', '/results', ...ONE, '--content', '##']);
    assert.equal(code, 2);
    assert.match(stderr, /^ui-audit: invalid --content selector "##"\s*$/);
  });
});
