// Unit tests for states-file parsing and step execution. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeStep, parseStates, resolveKey, runSteps } from '../skills/ui-geometry-audit/scripts/states.mjs';

const one = (steps) => JSON.stringify({ states: [{ name: 's', route: '/', steps }] });

test('parseStates: accepts the shipped example file', () => {
  const text = readFileSync(new URL('../skills/ui-geometry-audit/examples/states.example.json', import.meta.url), 'utf8');
  const states = parseStates(text);
  assert.deepEqual(states.map((s) => s.name), ['profile-dialog-open', 'settings-tab']);
  assert.deepEqual(states[0].steps[0], { action: 'click', target: { selector: '#open-dialog' } });
  assert.deepEqual(states[0].steps[2], { action: 'fill', target: { role: 'textbox', name: 'Nickname' }, value: 'Ada' });
  assert.deepEqual(states[0].steps[4], { action: 'waitFor', timeout: 2000, target: { selector: '#greeting' } });
  assert.deepEqual(states[1].steps[2], { action: 'waitFor', ms: 100 });
});

test('parseStates: accepts a bare array and press with selector', () => {
  const states = parseStates(JSON.stringify([{ name: ' a ', route: '/x', steps: [{ press: 'Escape', selector: '#q' }] }]));
  assert.equal(states[0].name, 'a');
  assert.deepEqual(states[0].steps[0], { action: 'press', key: 'Escape', target: { selector: '#q' } });
});

test('parseStates: rejects malformed input with a located message', () => {
  const bad = [
    ['{nope', /invalid JSON/],
    ['{}', /expected \{ "states"/],
    ['{"states":[]}', /empty/],
    [JSON.stringify([{ route: '/', steps: [] }]), /states\[0\]: "name"/],
    [JSON.stringify([{ name: 'a', steps: [] }]), /"route"/],
    [JSON.stringify([{ name: 'a', route: '/' }]), /"steps" must be an array/],
    [JSON.stringify([{ name: 'a', route: '/', steps: [], extra: 1 }]), /unknown key "extra"/],
    [JSON.stringify([{ name: 'a', route: '/', steps: [] }, { name: 'a', route: '/', steps: [] }]), /duplicate state name "a"/],
    [one([{}]), /step 1: step needs exactly one of/],
    [one([{ click: '#a' }, { click: '#a', fill: '#b', value: 'x' }]), /step 2: step needs exactly one of/],
    [one([{ click: '' }]), /non-empty/],
    [one([{ click: { name: 'x' } }]), /needs a non-empty "role"/],
    [one([{ click: { role: 'tab', text: 'x' } }]), /unknown target key "text"/],
    [one([{ fill: '#a' }]), /string "value"/],
    [one([{ press: 'Ctrl+A' }]), /unsupported key/],
    [one([{ waitFor: -1 }]), /between 0 and/],
    [one([{ waitFor: 999999 }]), /between 0 and/],
    [one([{ click: '#a', timeout: 0 }]), /"timeout" must be a positive/],
    [one([{ click: '#a', value: 'x' }]), /unknown key "value" for click/],
  ];
  for (const [text, pattern] of bad) assert.throws(() => parseStates(text), pattern, text);
});

test('resolveKey: named keys, characters, unsupported', () => {
  assert.deepEqual(resolveKey('Enter'), { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' });
  assert.deepEqual(resolveKey('a'), { key: 'a', code: 'KeyA', keyCode: 65, text: 'a' });
  assert.equal(resolveKey('Space').key, ' ');
  assert.equal(resolveKey('F13'), null);
});

test('describeStep: names the selector or role', () => {
  const [s] = parseStates(one([{ click: '#a' }, { click: { role: 'tab', name: 'Settings' } }, { waitFor: 50 }, { press: 'Tab', selector: '#q' }]));
  assert.deepEqual(s.steps.map(describeStep), [
    'click selector "#a"',
    'click role=tab name="Settings"',
    'waitFor 50ms',
    'press "Tab" on selector "#q"',
  ]);
});

/** Fake CDP: `page(expression)` returns the locate result; records sent Input events. */
function fakeCdp(page) {
  const sent = [];
  const evals = [];
  return {
    sent,
    evals,
    evalJson: async (expression) => {
      evals.push(expression);
      return page(expression, evals.length);
    },
    send: async (method, params) => {
      sent.push({ method, ...params });
      return {};
    },
  };
}
const stepsOf = (steps) => parseStates(one(steps))[0].steps;

test('runSteps: click dispatches move/press/release at the element centre', async () => {
  const cdp = fakeCdp(() => ({ status: 'ok', x: 10, y: 20 }));
  const out = await runSteps(cdp, stepsOf([{ click: '#a' }]));
  assert.deepEqual(out, { ok: true });
  assert.deepEqual(cdp.sent.map((e) => [e.method, e.type, e.x, e.y]), [
    ['Input.dispatchMouseEvent', 'mouseMoved', 10, 20],
    ['Input.dispatchMouseEvent', 'mousePressed', 10, 20],
    ['Input.dispatchMouseEvent', 'mouseReleased', 10, 20],
  ]);
  assert.match(cdp.evals[0], /"selector":"#a"\}, "click"/);
});

test('runSteps: fill passes the value into the page; press sends keyDown/keyUp', async () => {
  const cdp = fakeCdp(() => ({ status: 'ok' }));
  const out = await runSteps(cdp, stepsOf([{ fill: { role: 'textbox', name: 'Nick' }, value: 'A"da' }, { press: 'Enter' }, { press: 'Escape' }]));
  assert.deepEqual(out, { ok: true });
  assert.ok(cdp.evals[0].endsWith(`({"role":"textbox","name":"Nick"}, "fill", "A\\"da")`));
  assert.deepEqual(cdp.sent.map((e) => [e.type, e.key, e.text]), [
    ['keyDown', 'Enter', '\r'],
    ['keyUp', 'Enter', undefined],
    ['rawKeyDown', 'Escape', undefined],
    ['keyUp', 'Escape', undefined],
  ]);
});

test('runSteps: waits until the element appears', async () => {
  const cdp = fakeCdp((_, n) => (n < 3 ? { status: 'missing' } : { status: 'ok' }));
  const out = await runSteps(cdp, stepsOf([{ waitFor: '#late' }]), { defaultTimeout: 2000 });
  assert.deepEqual(out, { ok: true });
  assert.equal(cdp.evals.length, 3);
});

test('runSteps: missing element reports step number and selector, then stops', async () => {
  const cdp = fakeCdp((expr) => (expr.includes('#nope') ? { status: 'missing' } : { status: 'ok', x: 1, y: 1 }));
  const started = Date.now();
  const out = await runSteps(cdp, stepsOf([{ click: '#a' }, { click: '#nope' }, { click: '#never-run' }]), { defaultTimeout: 300 });
  assert.equal(out.ok, false);
  assert.equal(out.stepIndex, 1);
  assert.equal(out.detail, 'Step 2/3 (click selector "#nope") failed: element not found within 300ms');
  assert.ok(Date.now() - started < 1500);
  assert.ok(!cdp.evals.some((e) => e.includes('#never-run')));
});

test('runSteps: per-step timeout overrides the default; hidden and disabled are explained', async () => {
  const hidden = await runSteps(fakeCdp(() => ({ status: 'hidden', count: 2 })), stepsOf([{ waitFor: '#x', timeout: 150 }]), { defaultTimeout: 60_000 });
  assert.equal(hidden.detail, 'Step 1/1 (waitFor selector "#x") failed: 2 matching element(s) found but none visible within 150ms');
  const disabled = await runSteps(fakeCdp(() => ({ status: 'disabled' })), stepsOf([{ click: { role: 'button', name: 'Save' } }]), { defaultTimeout: 150 });
  assert.equal(disabled.detail, 'Step 1/1 (click role=button name="Save") failed: element is disabled within 150ms');
});

test('runSteps: invalid selector fails immediately', async () => {
  const cdp = fakeCdp(() => ({ status: 'invalid', message: 'bad' }));
  const out = await runSteps(cdp, stepsOf([{ click: '##' }]), { defaultTimeout: 60_000 });
  assert.equal(out.detail, 'Step 1/1 (click selector "##") failed: invalid selector (bad)');
  assert.equal(cdp.evals.length, 1);
});

test('runSteps: a hung page evaluation is cut off by the timeout', async () => {
  const cdp = fakeCdp(() => new Promise(() => {}));
  const started = Date.now();
  const out = await runSteps(cdp, stepsOf([{ click: '#a' }]), { defaultTimeout: 200 });
  assert.equal(out.ok, false);
  assert.match(out.detail, /element not found within 200ms/);
  assert.ok(Date.now() - started < 1500);
});

test('runSteps: evaluation errors during navigation are retried', async () => {
  const cdp = fakeCdp((_, n) => {
    if (n === 1) throw new Error('Execution context was destroyed');
    return { status: 'ok' };
  });
  assert.deepEqual(await runSteps(cdp, stepsOf([{ waitFor: '#a' }]), { defaultTimeout: 2000 }), { ok: true });
});

test('runSteps: waitFor milliseconds uses the delay', async () => {
  const delays = [];
  const out = await runSteps(fakeCdp(() => ({ status: 'ok' })), stepsOf([{ waitFor: 250 }]), { delay: async (ms) => void delays.push(ms) });
  assert.deepEqual(out, { ok: true });
  assert.deepEqual(delays, [250]);
});
