import { clearWorkspaceScratch, disposableRoot } from '../studio/workspace/workspace-storage.mjs';

await clearWorkspaceScratch();
console.log('Cleared ' + disposableRoot);
