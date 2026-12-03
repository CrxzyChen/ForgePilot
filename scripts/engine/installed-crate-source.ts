import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// These historical probes inspect the exact pinned crates.io package on disk.
export function installedCrateSource(packageVersion: string, sourceFile: string): string {
  const cargoHome = process.env.CARGO_HOME || join(homedir(), '.cargo');
  const registry = join(cargoHome, 'registry', 'src');
  const caches = readdirSync(registry, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() &&
      (entry.name.startsWith('index.crates.io-') || entry.name === 'github.com-1ecc6299db9ec823'))
    .map((entry) => entry.name)
    .sort();
  for (const cache of caches) {
    const path = join(registry, cache, packageVersion, sourceFile);
    if (existsSync(path)) return path;
  }
  throw new Error(`Pinned crates.io source is missing: ${packageVersion}/${sourceFile}`);
}
