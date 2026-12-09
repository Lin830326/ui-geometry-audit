/**
 * 選配 A-Lang Ω 業務規則、128-bit 定點計價預言機與 Verifier 簽章橋接模組（零外部依賴）。
 * - 支援自動掃描專案 specs/*.{alang,alir,albc}
 * - 支援原生 Go VM 驗證 rule 防繞過與 transform 精度比對
 * - 支援全綠通過後呼叫 `alang a2a sign-token` 簽發 Ed25519 Verifier Capability Token
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const SPEC_EXTS = new Set(['.alang', '.alir', '.albc']);

/**
 * 偵測本機是否已安裝 alang CLI 執行檔。
 */
export function findAlangBinary() {
  const envBin = process.env.ALANG_BIN;
  if (envBin && existsSync(envBin)) return envBin;

  const localCandidate =
    process.platform === 'win32'
      ? join(homedir(), '.local', 'bin', 'alang.exe')
      : join(homedir(), '.local', 'bin', 'alang');
  if (existsSync(localCandidate)) return localCandidate;

  const lookupCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const probe = spawnSync(lookupCmd, ['alang'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout) {
    const firstLine = probe.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (firstLine && existsSync(firstLine)) return firstLine;
  }
  return null;
}

function collectSpecFilesRecursive(dirPath, out = []) {
  let entries = [];
  try {
    entries = readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const full = join(dirPath, ent.name);
    if (ent.isDirectory()) {
      collectSpecFilesRecursive(full, out);
    } else if (ent.isFile() && SPEC_EXTS.has(extname(ent.name).toLowerCase())) {
      out.push(resolve(full));
    }
  }
  return out.sort();
}

/**
 * 自動探索專案內的 A-Lang 規格檔：
 * 1. 若明確傳入 explicitSpec（單檔或資料夾），直接使用它。
 * 2. 否則自動檢查 <projectDir>/specs 目錄中的 .alang / .alir / .albc 檔案。
 */
export function discoverAlangSpecs({ explicitSpec = null, projectDir = process.cwd(), disabled = false } = {}) {
  if (disabled) return [];
  if (explicitSpec) {
    const abs = resolve(explicitSpec);
    if (!existsSync(abs)) return [];
    const st = statSync(abs);
    if (st.isDirectory()) return collectSpecFilesRecursive(abs);
    return [abs];
  }
  const specsDir = join(resolve(projectDir), 'specs');
  if (!existsSync(specsDir)) return [];
  try {
    if (statSync(specsDir).isDirectory()) {
      return collectSpecFilesRecursive(specsDir);
    }
  } catch {
    return [];
  }
  return [];
}

/**
 * 呼叫 `alang run <specPath> --unit <unit> --input <json>` 執行原生 Go VM 規則或定點轉換。
 */
export function runAlangUnit({ specPath, unit, input, alangBin = findAlangBinary() }) {
  if (!alangBin) {
    return { available: false, ok: false, error: 'alang binary not found' };
  }
  if (!specPath || !existsSync(specPath)) {
    return { available: true, ok: false, error: `alang spec not found: ${specPath}` };
  }
  if (!unit) {
    return { available: true, ok: false, error: 'alang unit name is required' };
  }

  const proc = spawnSync(
    alangBin,
    ['run', specPath, '--unit', unit, '--input', JSON.stringify(input ?? {})],
    { encoding: 'utf8', timeout: 5000 },
  );

  const rawOut = (proc.stdout || '').trim();
  if (!rawOut) {
    return {
      available: true,
      ok: false,
      error: (proc.stderr || proc.error?.message || `alang exited with status ${proc.status}`).trim(),
    };
  }

  try {
    const parsed = JSON.parse(rawOut);
    return { available: true, ...parsed };
  } catch (err) {
    return {
      available: true,
      ok: false,
      error: `Failed to parse alang output: ${err.message} (${rawOut.slice(0, 200)})`,
    };
  }
}

/**
 * 將頁面顯示的幣別或千分位字串（如 "$1,050.00"、"NT$ 1,050"）正規化為數值以供精確比對。
 */
export function parseNumericLike(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[,$\s¥€£元NTnt%]/g, '').trim();
  if (!cleaned) return null;
  const match = /-?\d+(?:\.\d+)?/.exec(cleaned);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function coerceInputValues(rawInput) {
  const coerced = {};
  for (const [key, val] of Object.entries(rawInput ?? {})) {
    if (typeof val === 'number' || typeof val === 'boolean') {
      coerced[key] = val;
    } else if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed === 'true') coerced[key] = true;
      else if (trimmed === 'false') coerced[key] = false;
      else if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) coerced[key] = Number(trimmed);
      else coerced[key] = trimmed;
    } else if (val !== undefined && val !== null) {
      coerced[key] = val;
    }
  }
  return coerced;
}

function resolveSpecForUnit(unit, specPaths, cache) {
  if (cache.has(unit)) return cache.get(unit);
  const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`(?:\\((?:rule|transform|memory)\\s+${escaped}\\b|\\bUNIT\\s+(?:rule|transform|memory)\\s+${escaped}\\b)`);
  for (const p of specPaths) {
    if (extname(p).toLowerCase() === '.albc') continue;
    try {
      const text = readFileSync(p, 'utf8');
      if (declRe.test(text)) {
        cache.set(unit, p);
        return p;
      }
    } catch {
      // 忽略讀取失敗的單一規格檔
    }
  }
  const fallback = specPaths[0] ?? null;
  cache.set(unit, fallback);
  return fallback;
}

/**
 * 依據頁面上綁定或 API 擷取的 A-Lang 契約執行規則防繞過與計價精度驗證。
 * 支援單檔 specPath 或多檔 specPaths 陣列。
 */
export function evaluateAlangOracles({
  specPaths = [],
  specPath = null,
  explicitUnit = null,
  bindings = [],
  alangBin = findAlangBinary(),
}) {
  const violations = [];
  const allSpecs = specPaths.length > 0 ? specPaths : specPath ? [specPath] : [];
  if (allSpecs.length === 0 || !alangBin || bindings.length === 0) return violations;

  const unitCache = new Map();

  for (const binding of bindings) {
    const unit = binding.unit || explicitUnit;
    if (!unit) continue;
    const chosenSpec = resolveSpecForUnit(unit, allSpecs, unitCache);
    if (!chosenSpec) continue;

    const input = coerceInputValues(binding.inputs);
    const res = runAlangUnit({ specPath: chosenSpec, unit, input, alangBin });
    if (!res.available) continue;

    // 1. 規則型（rule）：若 A-Lang 判定違規（ok: false），系統卻放行（httpAccepted: true），判定業務紅線失守
    if (res.kind === 'rule') {
      if (res.ok === false && binding.httpAccepted) {
        const reason = Array.isArray(res.errors) && res.errors.length > 0 ? res.errors.join('; ') : 'rule constraint violated';
        violations.push({
          rule: 'alang_domain_rule_bypass',
          severity: 'error',
          detail: `A-Lang rule "${unit}" rejected input ${JSON.stringify(input)} (${reason}), but app accepted it (${binding.contextLabel ?? 'action'})`,
        });
      }
      continue;
    }

    // 2. 轉換/計價型（transform）：比對 A-Lang 128-bit 精確計算值與頁面/API 實際輸出
    if (res.kind === 'transform' && res.ok === true && res.value && typeof res.value === 'object') {
      const actualOutputs = binding.actualOutputs ?? {};
      for (const [field, expectedVal] of Object.entries(res.value)) {
        if (!(field in actualOutputs)) continue;
        const actualRaw = actualOutputs[field];
        const expectedNum = typeof expectedVal === 'number' ? expectedVal : parseNumericLike(expectedVal);
        const actualNum = parseNumericLike(actualRaw);
        if (expectedNum !== null && actualNum !== null) {
          if (Math.abs(expectedNum - actualNum) > 1e-6) {
            violations.push({
              rule: 'alang_domain_calculation_drift',
              severity: 'error',
              detail: `A-Lang transform "${unit}" expected ${field}=${expectedNum} for input ${JSON.stringify(input)}, but UI/API rendered "${actualRaw}" (${actualNum})`,
            });
          }
        } else if (String(expectedVal).trim() !== String(actualRaw).trim()) {
          violations.push({
            rule: 'alang_domain_calculation_drift',
            severity: 'error',
            detail: `A-Lang transform "${unit}" expected ${field}="${expectedVal}", but UI/API rendered "${actualRaw}"`,
          });
        }
      }
    }
  }

  return violations;
}

/**
 * 透過 `alang ir <specFile> --to alir --stats` 取得規格的正規 canonical_hash。
 */
export function getAlangCanonicalHash(specFile, alangBin = findAlangBinary()) {
  if (!alangBin || !specFile || !existsSync(specFile)) return '';
  const proc = spawnSync(alangBin, ['ir', specFile, '--to', 'alir', '--stats'], {
    encoding: 'utf8',
    timeout: 5000,
  });
  if (proc.status !== 0 || !proc.stdout) return '';
  try {
    const parsed = JSON.parse(proc.stdout.trim());
    return String(parsed.canonical_hash || parsed.stats?.canonical_hash || '');
  } catch {
    return '';
  }
}

function generateAlangKeypair(alangBin) {
  const proc = spawnSync(alangBin, ['a2a', 'keygen'], { encoding: 'utf8', timeout: 5000 });
  if (proc.status !== 0 || !proc.stdout) {
    throw new Error(`alang a2a keygen failed: ${(proc.stderr || '').trim()}`);
  }
  const parsed = JSON.parse(proc.stdout.trim());
  if (!parsed.priv_key) throw new Error('alang a2a keygen did not return priv_key');
  return { priv_key: parsed.priv_key, pub_key: parsed.pub_key };
}

function resolveVerifierPrivKey({ verifierKey, projectDir, alangBin }) {
  const explicit = verifierKey || process.env.UGA_VERIFIER_KEY;
  if (explicit) {
    if (existsSync(explicit)) {
      const raw = readFileSync(explicit, 'utf8').trim();
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        if (!parsed.priv_key) throw new Error(`Verifier key file ${explicit} is missing "priv_key"`);
        return parsed.priv_key;
      }
      return raw;
    }
    return explicit.trim();
  }

  // 若專案有 .alang-cas/，重用或自動建立持久化 verifier 金鑰對
  const casDir = join(resolve(projectDir), '.alang-cas');
  if (existsSync(casDir)) {
    const keyFile = join(casDir, 'uga-verifier.key.json');
    if (existsSync(keyFile)) {
      const parsed = JSON.parse(readFileSync(keyFile, 'utf8'));
      if (parsed.priv_key) return parsed.priv_key;
    }
    const kp = generateAlangKeypair(alangBin);
    writeFileSync(keyFile, JSON.stringify(kp, null, 2) + '\n', 'utf8');
    return kp.priv_key;
  }

  // 否則產生一次性 Ed25519 Verifier 金鑰對
  return generateAlangKeypair(alangBin).priv_key;
}

/**
 * 測試全綠通過後，呼叫 `alang a2a sign-token` 簽發主體為 verifier 的 Ed25519 Capability Token。
 */
export function issueAlangVerifierToken({
  specPaths = [],
  projectDir = process.cwd(),
  verifierKey = null,
  gates = 'ui_audit,browser_verified',
  fencing = 1,
  principalId = 'uga-verifier',
  alangBin = findAlangBinary(),
}) {
  if (!alangBin) {
    throw new Error('Cannot issue verifier token: alang CLI binary not found on PATH or ALANG_BIN.');
  }
  const privKey = resolveVerifierPrivKey({ verifierKey, projectDir, alangBin });
  const specHash = specPaths.length === 1 ? getAlangCanonicalHash(specPaths[0], alangBin) : '';

  const cmdArgs = [
    'a2a',
    'sign-token',
    '--priv',
    privKey,
    '--principal',
    'verifier',
    '--id',
    principalId,
    '--gates',
    gates,
    '--fencing',
    String(fencing),
  ];
  if (specHash) {
    cmdArgs.push('--spec-hash', specHash);
  }

  const proc = spawnSync(alangBin, cmdArgs, { encoding: 'utf8', timeout: 5000 });
  if (proc.status !== 0 || !proc.stdout) {
    throw new Error(`alang a2a sign-token failed: ${(proc.stderr || proc.stdout || '').trim()}`);
  }
  return JSON.parse(proc.stdout.trim());
}
