// End-to-end: real headless Chrome/Edge against the demo page. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDemoServer } from '../skills/ui-geometry-audit/examples/serve-demo.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/ui-geometry-audit/scripts/ui-audit.mjs', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../skills/ui-geometry-audit/examples/states.example.json', import.meta.url));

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

test('--states end to end', { timeout: 120_000 }, async (t) => {
  const server = await startDemoServer(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(join(tmpdir(), 'ui-audit-test-'));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  await t.test('without --states: --static-only misses the hidden dead button, while default active mode finds it automatically', async () => {
    const staticRes = await audit(['--url', url, '--static-only', '--json']);
    const staticReport = JSON.parse(staticRes.stdout);
    assert.equal(staticRes.code, 0);
    assert.equal(staticReport.ok, true);
    assert.equal(staticReport.checks, 3);
    assert.ok(staticReport.reports.every((r) => !('state' in r)));

    const activeRes = await audit(['--url', url, '--json']);
    const activeReport = JSON.parse(activeRes.stdout);
    assert.equal(activeRes.code, 1);
    assert.equal(activeReport.ok, false);
    const funcErrors = activeReport.functionalReports?.[0]?.errors ?? [];
    assert.ok(
      funcErrors.some((e) => /Export CSV/.test(e.detail)),
      `Expected default active probe to discover hidden "Export CSV" defect, got: ${JSON.stringify(funcErrors)}`,
    );
  });

  await t.test('example file: dialog state passes, tab state exposes the dead button', async () => {
    const { code, stdout } = await audit(['--url', url, '--states', EXAMPLE, '--json']);
    const report = JSON.parse(stdout);
    assert.equal(code, 1);
    assert.equal(report.checks, 6);
    for (const r of report.reports) {
      if (r.state === 'profile-dialog-open') assert.deepEqual(r.errors, []);
      else {
        assert.equal(r.state, 'settings-tab');
        assert.deepEqual(r.errors.map((e) => e.rule), ['no_dead_controls']);
        assert.match(r.errors[0].detail, /Export CSV/);
      }
    }
  });

  await t.test('a failing step records one error and later states still run', async () => {
    const file = join(dir, 'bad.json');
    writeFileSync(
      file,
      JSON.stringify([
        { name: 'broken', route: '/', steps: [{ click: '#open-dialog' }, { click: '#does-not-exist' }] },
        { name: 'after-broken', route: '/', steps: [{ click: '#open-dialog' }, { waitFor: 'dialog[open]' }] },
      ]),
    );
    const { code, stdout } = await audit(['--url', url, '--states', file, '--step-timeout', '500', '--viewports', '1280x800', '--themes', 'dark', '--json']);
    const report = JSON.parse(stdout);
    assert.equal(code, 1);
    assert.deepEqual(
      report.reports.map((r) => [r.state, r.errors.map((e) => `${e.rule}: ${e.detail}`)]),
      [
        ['broken', ['state_step_failed: Step 2/2 (click selector "#does-not-exist") failed: element not found within 500ms']],
        ['after-broken', []],
      ],
    );
  });

  await t.test('--routes plus --states audits both', async () => {
    const { stdout } = await audit(['--url', url, '--routes', '/', '--states', EXAMPLE, '--viewports', '1280x800', '--themes', 'dark', '--json']);
    assert.deepEqual(JSON.parse(stdout).reports.map((r) => r.state ?? null), [null, 'profile-dialog-open', 'settings-tab']);
  });

  await t.test('an invalid states file exits 2 before launching the browser', async () => {
    const file = join(dir, 'invalid.json');
    writeFileSync(file, '{"states":[{"name":"x","route":"/","steps":[{"hover":"#a"}]}]}');
    const { code, stderr } = await audit(['--url', url, '--states', file]);
    assert.equal(code, 2);
    assert.match(stderr, /states\[0\] "x" step 1: step needs exactly one of click, fill, press, waitFor/);
  });
});
