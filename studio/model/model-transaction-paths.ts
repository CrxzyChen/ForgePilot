
export function hasModelTransactionFiles(
  files: Iterable<{ path: string }>,
): boolean {
  for (const { path } of files)
    if (
      path.endsWith('.model.json') ||
      path.endsWith('.material.json') ||
      path === 'models/AGENTS.md' ||
      path.startsWith('.agents/skills/') ||
      path.startsWith('models/imports/') ||
      path.startsWith('assets/models/') ||
      path.startsWith('assets/import-settings/model-') ||
      path.startsWith('assets/provenance/model-')
    )
      return true;
  return false;
}

