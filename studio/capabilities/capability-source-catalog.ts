import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import type { CapabilityReferences } from './capability-admission.ts';

/** Build/source validation only: no filesystem scan in runtime discovery or Tick. */
export function readCapabilitySourceCatalog(
  engineRoot: string,
  commands: readonly string[],
) {
  const root = realpathSync(engineRoot);
  const hashes: Record<string, string> = {};
  const read = (path: string) => {
    const target = realpathSync(join(root, path));
    const within = relative(root, target);
    if (
      isAbsolute(within) ||
      within === '..' ||
      within.startsWith('..\\') ||
      within.startsWith('../')
    )
      throw new ProjectError(
        'CAPABILITY_CATALOG_ESCAPE',
        'Catalog resource escapes engine root.',
      );
    const bytes = readFileSync(target);
    hashes[path] = createHash('sha256').update(bytes).digest('hex');
    return JSON.parse(bytes.toString('utf8'));
  };
  const schemas = new Set<string>();
  for (const file of readdirSync(join(root, 'schemas')).sort()) {
    if (!file.endsWith('.schema.json')) continue;
    const schema = read(`schemas/${file}`);
    if (typeof schema.$id !== 'string' || !schema.$id.trim()) continue; // Anonymous schemas cannot satisfy a named capability reference.
    if (schemas.has(schema.$id))
      throw new ProjectError('CAPABILITY_SCHEMA_ID_DUPLICATE', schema.$id);
    schemas.add(schema.$id);
  }
  const pkg = read('package.json');
  if (
    !pkg.scripts ||
    typeof pkg.scripts !== 'object' ||
    Array.isArray(pkg.scripts)
  )
    throw new ProjectError(
      'CAPABILITY_TEST_CATALOG_INVALID',
      'Package scripts are missing.',
    );
  const tests = new Set<string>(
    Object.entries(pkg.scripts)
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([name]) => name),
  );
  const references: CapabilityReferences = {
    schemas,
    commands: new Set(commands),
    tests,
  };
  return { scope: 'engine-source-tree' as const, references, hashes };
}
