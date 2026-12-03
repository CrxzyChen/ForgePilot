import type { ModelDiagnostic } from './commands/model-jobs.ts';
export class ModelDocumentError extends Error {
  readonly diagnostic: ModelDiagnostic;
  constructor(code: string, path: string, message: string) {
    super(message);
    this.name = 'ModelDocumentError';
    this.diagnostic = { code, path, message };
  }
}
