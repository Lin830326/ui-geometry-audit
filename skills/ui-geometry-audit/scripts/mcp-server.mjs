#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server for ui-geometry-audit (Node >= 24).
 *
 * Exposes two deterministic, screenshot-free browser verification tools:
 *   1. ui_audit_run            — Full or static DOM geometry, clipping, visibility & adversarial audit (with CSS/DOM fixHints)
 *   2. ui_audit_judge_harness2 — Compact Harness² screenshot-free UI judge verdict (strict boolean passed, finite [0,1] score, 0 vision tokens)
 *
 * Supports both newline-delimited JSON-RPC 2.0 (standard MCP stdio) and Content-Length framing.
 */

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AUDIT_SCRIPT = fileURLToPath(new URL('./ui-audit.mjs', import.meta.url));
const SERVER_INFO = { name: 'ui-geometry-audit-mcp', version: '0.4.0' };
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'ui_audit_run',
    description:
      'Run zero-dependency, screenshot-free Chrome/Edge CDP UI geometry, floating-menu clipping, result-visibility, and adversarial functional checks against a local/staging URL, returning structured JSON with minimal CSS/DOM fixHints.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target http(s) origin URL (e.g. http://127.0.0.1:3000)' },
        routes: { type: 'string', description: 'Comma-separated route paths (default: "/")' },
        staticOnly: { type: 'boolean', description: 'Run fast passive 15-rule geometry/clipping/visibility check only' },
        strict: { type: 'boolean', description: 'Promote warnings to errors (default: true)' },
        viewports: { type: 'string', description: 'Comma-separated WxH list (default: "1280x800,390x844")' },
        themes: { type: 'string', description: 'Comma-separated themes: dark, light, auto (default: "dark,light")' },
        statesFile: { type: 'string', description: 'Optional path to declared --states JSON file' },
        maxSteps: { type: 'integer', minimum: 1, maximum: 50, description: 'Max active actions per route (default: 20)' },
        noAlang: { type: 'boolean', description: 'Disable auto-discovery of specs/*.alang' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'ui_audit_judge_harness2',
    description:
      'Evaluate a local/staging web app as a screenshot-free Harness² UI judge (0 vision tokens). Returns a strictly typed harness2.ui_judge.v1 JSON verdict with boolean passed, finite [0,1] score, actionable fixHints, and SHA-256 evidence digest.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target http(s) origin URL (e.g. http://127.0.0.1:3000)' },
        routes: { type: 'string', description: 'Comma-separated route paths (default: "/")' },
        staticOnly: { type: 'boolean', description: 'Fast passive 15-rule sweep only (default: false)' },
        viewports: { type: 'string', description: 'Comma-separated WxH list (default: "1280x800")' },
        themes: { type: 'string', description: 'Comma-separated themes (default: "light")' },
        statesFile: { type: 'string', description: 'Optional path to declared --states JSON file' },
        noAlang: { type: 'boolean', description: 'Disable auto-discovery of specs/*.alang' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
];

function assertSafeHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('url is required and must be a non-empty http(s) URL');
  }
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme "${parsed.protocol}"; only http: and https: are allowed`);
  }
  return raw.trim();
}

function runAuditCli(cliArgs) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [AUDIT_SCRIPT, ...cliArgs],
      { timeout: 180_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const exitCode = typeof error?.code === 'number' ? error.code : error ? 2 : 0;
        resolve({ exitCode, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

function buildCliArgs(toolName, args = {}) {
  const url = assertSafeHttpUrl(args.url);
  const cli = ['--url', url];

  if (typeof args.routes === 'string' && args.routes.trim()) {
    cli.push('--routes', args.routes.trim());
  }
  if (typeof args.viewports === 'string' && args.viewports.trim()) {
    cli.push('--viewports', args.viewports.trim());
  } else if (toolName === 'ui_audit_judge_harness2') {
    cli.push('--viewports', '1280x800');
  }
  if (typeof args.themes === 'string' && args.themes.trim()) {
    cli.push('--themes', args.themes.trim());
  } else if (toolName === 'ui_audit_judge_harness2') {
    cli.push('--themes', 'light');
  }
  if (typeof args.statesFile === 'string' && args.statesFile.trim()) {
    cli.push('--states', args.statesFile.trim());
  }
  if (args.staticOnly === true) {
    cli.push('--static-only');
  }
  if (args.noAlang === true) {
    cli.push('--no-alang');
  }
  if (typeof args.maxSteps === 'number' && Number.isInteger(args.maxSteps) && args.maxSteps >= 1) {
    cli.push('--max-steps', String(Math.min(50, args.maxSteps)));
  }

  if (toolName === 'ui_audit_judge_harness2') {
    cli.push('--strict', '--harness2-judge');
  } else {
    if (args.strict !== false) cli.push('--strict');
    cli.push('--json');
  }
  return cli;
}

let framingMode = 'ndjson';

function sendMessage(msg) {
  const json = JSON.stringify(msg);
  if (framingMode === 'content-length') {
    const len = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
  } else {
    process.stdout.write(json + '\n');
  }
}

async function handleRequest(req) {
  const { id, method, params } = req ?? {};
  if (!method) return;

  if (method === 'initialize') {
    sendMessage({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === 'notifications/initialized') {
    return;
  }

  if (method === 'ping') {
    sendMessage({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    sendMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const toolArgs = params?.arguments ?? {};
    if (name !== 'ui_audit_run' && name !== 'ui_audit_judge_harness2') {
      sendMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${String(name)}` },
      });
      return;
    }

    try {
      const cliArgs = buildCliArgs(name, toolArgs);
      const res = await runAuditCli(cliArgs);
      if (res.exitCode === 2 || !res.stdout.trim()) {
        sendMessage({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: res.stderr.trim() || `ui-audit exited with code ${res.exitCode}` }],
          },
        });
        return;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(res.stdout);
      } catch {
        // Return raw text if non-JSON
      }
      sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: parsed ? JSON.stringify(parsed, null, 2) : res.stdout.trim() }],
          ...(parsed ? { structuredContent: parsed } : {}),
          isError: false,
        },
      });
    } catch (err) {
      sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
        },
      });
    }
    return;
  }

  if (id !== undefined) {
    sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
}

let buffer = Buffer.alloc(0);
let queue = Promise.resolve();

function drainBuffer() {
  while (buffer.length > 0) {
    const str = buffer.toString('utf8');
    if (str.startsWith('Content-Length:')) {
      framingMode = 'content-length';
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd < 0) return;
      const header = buffer.subarray(0, headerEnd).toString('utf8');
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const total = headerEnd + 4 + len;
      if (buffer.length < total) return;
      const body = buffer.subarray(headerEnd + 4, total).toString('utf8');
      buffer = buffer.subarray(total);
      try {
        const parsed = JSON.parse(body);
        queue = queue.then(() => handleRequest(parsed));
      } catch {
        // Ignore malformed frame
      }
    } else {
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      const line = buffer.subarray(0, nl).toString('utf8').trim();
      buffer = buffer.subarray(nl + 1);
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        queue = queue.then(() => handleRequest(parsed));
      } catch {
        // Ignore malformed line
      }
    }
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  drainBuffer();
});
