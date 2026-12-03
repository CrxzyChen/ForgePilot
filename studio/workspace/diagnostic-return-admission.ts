import { ProjectError } from '../contracts/project.ts';
import type { ProjectDiagnostic } from './studio-language-service.ts';

export const DIAGNOSTIC_RETURN_BUDGET_BYTES = 1024 * 1024;

/** Invocation-owned exact JSON charge; each occurrence counts independently. */
export function createDiagnosticReturnAdmission() {
  let bytes = 2, rows = 0;
  let currentPath = '';
  const charge = (count: number) => {
    bytes += count;
    if (bytes > DIAGNOSTIC_RETURN_BUDGET_BYTES)
      throw new ProjectError(
        'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED',
        '源码诊断结果超过 1 MiB，请选定较小的文件范围或修复当前文件后重试。',
        { path: currentPath, maxReturnedDiagnosticBytes: DIAGNOSTIC_RETURN_BUDGET_BYTES },
      );
  };
  const string = (value: string) => {
    charge(2);
    if (value.length > DIAGNOSTIC_RETURN_BUDGET_BYTES - bytes) charge(value.length);
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      if (code === 34 || code === 92) charge(2);
      else if (code <= 31) charge([8, 9, 10, 12, 13].includes(code) ? 2 : 6);
      else if (code <= 127) charge(1);
      else if (code <= 2047) charge(2);
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { charge(4); index++; }
        else charge(6);
      } else charge(code >= 0xdc00 && code <= 0xdfff ? 6 : 3);
    }
  };
  return (diagnostic: ProjectDiagnostic): void => {
    currentPath = diagnostic.path;
    if (rows) charge(1);
    charge(2);
    let fields = 0;
    for (const [key, value] of Object.entries(diagnostic)) {
      if (fields++) charge(1);
      string(key); charge(1);
      if (typeof value === 'string') string(value);
      else if (typeof value === 'number') charge(Number.isFinite(value) ? String(value).length : 4);
      else throw new ProjectError('WORKSPACE_DIAGNOSTIC_RESULT_INVALID', 'Source diagnostic fields must be strings or numbers.');
    }
    rows++;
  };
}
