import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { verifyCapabilityEvidenceRevision } from './capability-evidence-revision.ts';

const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const readBounded = (file: string, limit: number) => {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > limit)
    throw new Error('EVIDENCE_FILE_LIMIT');
  const bytes = readFileSync(file);
  if (bytes.length > limit) throw new Error('EVIDENCE_FILE_LIMIT');
  return bytes;
};
const fingerprint = (file: string) =>
  hash(readBounded(file, 256 * 1024 * 1024));

/** Build/audit process only. All options are selected by the trusted host, never
 * supplied by a project or MCP request. This executes code, not report metadata.
 * The child writes JSON to CAPABILITY_EVIDENCE_REPORT and acknowledges
 * CAPABILITY_EVIDENCE_EXECUTION_ID in executionId. No shell is involved.
 * Explicit input coverage is not a transitive dependency or installation attestation.
 */
export function executeCapabilityEvidence(options: {
  root: string;
  executable: string;
  entrypoint: string;
  args?: readonly string[];
  requiredInputs: readonly string[];
  outcomeField: 'status' | 'correctness';
  hashField: 'hashes' | 'sourceHashes';
  timeoutMs: number;
}) {
  const root = realpathSync(options.root);
  const id = randomUUID();
  const failures: string[] = [];
  const inputs: Record<string, string> = Object.create(null);
  const paths: Record<string, string> = Object.create(null);
  let executable: string | null = null;
  let executableHash: string | null = null;
  let exitCode: number | null = null;
  let signal: string | null = null;
  let processError: string | null = null;
  let report: string | null = null;
  let binding: ReturnType<typeof verifyCapabilityEvidenceRevision> | null =
    null;
  let stdout = '',
    stderr = '';
  const receipt = () => ({
    version: 'capability-evidence-execution/2' as const,
    id,
    state: failures.length ? ('REJECTED' as const) : ('EXECUTED' as const),
    qualification: 'NOT_EVALUATED' as const,
    trust: 'HOST_OBSERVED_LOCAL_EXECUTION' as const,
    inputCoverage: 'EXPLICIT_ONLY' as const,
    executable,
    executableHash,
    entrypoint: options.entrypoint,
    args: [...(options.args ?? [])],
    inputs,
    exitCode,
    signal,
    processError,
    report,
    binding,
    failures,
    stdout,
    stderr,
  });
  try {
    if (
      !Number.isSafeInteger(options.timeoutMs) ||
      options.timeoutMs < 1 ||
      options.timeoutMs > 60000
    )
      throw new Error('EVIDENCE_TIMEOUT_INVALID');
    if (!isAbsolute(options.executable))
      throw new Error('EVIDENCE_EXECUTABLE_INVALID');
    executable = realpathSync(options.executable);
    executableHash = fingerprint(executable);
    if (
      !options.requiredInputs.length ||
      new Set(options.requiredInputs).size !== options.requiredInputs.length ||
      !options.requiredInputs.includes(options.entrypoint)
    )
      throw new Error('EVIDENCE_INPUT_SET_INVALID');
    for (const path of options.requiredInputs) {
      if (
        !path ||
        isAbsolute(path) ||
        path.includes('\\') ||
        path.split('/').some((p) => !p || p === '.' || p === '..')
      )
        throw new Error('EVIDENCE_PATH_INVALID');
      const file = realpathSync(join(root, path));
      const local = relative(root, file);
      if (
        isAbsolute(local) ||
        local === '..' ||
        local.startsWith(`..\\`) ||
        local.startsWith('../')
      )
        throw new Error('EVIDENCE_PATH_ESCAPE');
      paths[path] = file;
      inputs[path] = fingerprint(file);
    }
  } catch (error) {
    failures.push(
      error instanceof Error ? error.message : 'EVIDENCE_PRECHECK_FAILED',
    );
    return receipt();
  }
  // A new host-created directory prevents accidental reuse of an old PASS report.
  try {
    const base = join(root, 'artifacts/capability-evidence-execution');
    mkdirSync(base, { recursive: true });
    const local = relative(root, realpathSync(base));
    if (
      isAbsolute(local) ||
      local === '..' ||
      local.startsWith('..\\') ||
      local.startsWith('../')
    )
      throw new Error('EVIDENCE_OUTPUT_ESCAPE');
    const output = mkdtempSync(join(base, 'run-'));
    report = relative(root, join(output, 'result.json')).replaceAll('\\', '/');
  } catch {
    failures.push('EVIDENCE_OUTPUT_INVALID');
    return receipt();
  }
  const child = spawnSync(
    executable!,
    [paths[options.entrypoint], ...(options.args ?? [])],
    {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: options.timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        CAPABILITY_EVIDENCE_REPORT: resolve(root, report),
        CAPABILITY_EVIDENCE_EXECUTION_ID: id,
      },
    },
  );
  stdout = child.stdout ?? '';
  stderr = child.stderr ?? '';
  exitCode = child.status;
  signal = child.signal;
  processError = child.error?.message ?? null;
  if (child.error || child.status !== 0 || child.signal)
    failures.push('EVIDENCE_EXECUTION_FAILED');
  try {
    if (
      realpathSync(options.executable) !== executable ||
      fingerprint(executable!) !== executableHash
    )
      failures.push('EVIDENCE_EXECUTABLE_CHANGED');
    for (const [path, before] of Object.entries(inputs))
      if (
        realpathSync(join(root, path)) !== paths[path] ||
        fingerprint(paths[path]) !== before
      )
        failures.push(`EVIDENCE_INPUT_CHANGED:${path}`);
    const bytes = readBounded(join(root, report), 4 * 1024 * 1024);
    const observedReport: unknown = JSON.parse(bytes.toString('utf8'));
    if (
      !observedReport ||
      typeof observedReport !== 'object' ||
      Array.isArray(observedReport) ||
      !Object.hasOwn(observedReport, 'executionId') ||
      (observedReport as Record<string, unknown>).executionId !== id
    )
      failures.push('EVIDENCE_EXECUTION_ID_MISMATCH');
    binding = verifyCapabilityEvidenceRevision(root, {
      report,
      sha256: hash(bytes),
      outcomeField: options.outcomeField,
      hashField: options.hashField,
      requiredInputs: options.requiredInputs,
    });
    if (binding.state !== 'MATCHED') failures.push('EVIDENCE_REPORT_REJECTED');
  } catch {
    failures.push('EVIDENCE_POSTCHECK_FAILED');
  }
  return receipt();
}
