import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

type EvidenceSelection = {
  report: string;
  sha256: string;
  outcomeField: 'status' | 'correctness';
  hashField: 'hashes' | 'sourceHashes';
  requiredInputs: readonly string[];
};
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const hashPattern = /^[a-f0-9]{64}$/;

/** Host-only audit: the selection must come from a trusted runner, not project metadata.
 * MATCHED means these explicit inputs still match a pinned passing report, not qualification.
 */
export function verifyCapabilityEvidenceRevision(
  root: string,
  selection: EvidenceSelection,
) {
  const mismatches: Array<{ code: string; path: string }> = [];
  const inputs: Record<string, string> = Object.create(null);
  let reportHash: string | null = null;
  const reject = (code: string, path: string) => {
    mismatches.push({ code, path });
  };
  const read = (path: string, budget: number): Buffer | undefined => {
    try {
      if (
        !path ||
        isAbsolute(path) ||
        path.includes('\\') ||
        path.split('/').some((part) => !part || part === '.' || part === '..')
      ) {
        reject('EVIDENCE_PATH_INVALID', path);
        return;
      }
      const base = realpathSync(root),
        file = realpathSync(join(base, path));
      const local = relative(base, file);
      if (
        isAbsolute(local) ||
        local === '..' ||
        local.startsWith('../') ||
        local.startsWith('..\\')
      ) {
        reject('EVIDENCE_PATH_ESCAPE', path);
        return;
      }
      const stat = statSync(file);
      if (!stat.isFile() || stat.size > budget) {
        reject('EVIDENCE_FILE_LIMIT', path);
        return;
      }
      const bytes = readFileSync(file);
      if (bytes.length > budget) {
        reject('EVIDENCE_FILE_LIMIT', path);
        return;
      }
      return bytes;
    } catch {
      reject('EVIDENCE_FILE_UNAVAILABLE', path);
      return;
    }
  };
  if (!hashPattern.test(selection.sha256))
    reject('EVIDENCE_HASH_INVALID', selection.report);
  if (
    !selection.requiredInputs.length ||
    new Set(selection.requiredInputs).size !== selection.requiredInputs.length
  )
    reject('EVIDENCE_INPUT_SET_INVALID', selection.report);
  const bytes = read(selection.report, 4 * 1024 * 1024);
  if (bytes) {
    reportHash = digest(bytes);
    if (reportHash !== selection.sha256)
      reject('EVIDENCE_REPORT_CHANGED', selection.report);
    else {
      let report: unknown;
      try {
        report = JSON.parse(bytes.toString('utf8'));
      } catch {
        reject('EVIDENCE_REPORT_INVALID', selection.report);
      }
      if (!report || typeof report !== 'object' || Array.isArray(report)) {
        if (!mismatches.some((m) => m.code === 'EVIDENCE_REPORT_INVALID'))
          reject('EVIDENCE_REPORT_INVALID', selection.report);
      } else {
        const row = report as Record<string, unknown>;
        if (row[selection.outcomeField] !== 'PASS')
          reject('EVIDENCE_NOT_PASSED', selection.report);
        const hashes = row[selection.hashField];
        for (const path of selection.requiredInputs) {
          const declared =
            hashes &&
            typeof hashes === 'object' &&
            !Array.isArray(hashes) &&
            Object.hasOwn(hashes, path)
              ? (hashes as Record<string, unknown>)[path]
              : undefined;
          if (typeof declared !== 'string' || !hashPattern.test(declared)) {
            reject('EVIDENCE_INPUT_UNRECORDED', path);
            continue;
          }
          const current = read(path, 256 * 1024 * 1024);
          if (!current) continue;
          inputs[path] = digest(current);
          if (inputs[path] !== declared) reject('EVIDENCE_INPUT_CHANGED', path);
        }
      }
    }
  }
  return {
    version: 'capability-evidence-revision/1' as const,
    state: mismatches.length ? ('MISMATCHED' as const) : ('MATCHED' as const),
    qualification: 'NOT_EVALUATED' as const,
    trust: 'HOST_SELECTED_LOCAL_REPORT' as const,
    reportHash,
    inputRevision: mismatches.length
      ? null
      : createHash('sha256')
          .update(
            JSON.stringify(
              Object.entries(inputs).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0,
              ),
            ),
          )
          .digest('hex'),
    inputs,
    mismatches,
  };
}
