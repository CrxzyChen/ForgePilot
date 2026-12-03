import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { round06Documents } from '../lib/round06.ts';

const root = resolve(import.meta.dirname, '..');
for (const document of round06Documents) {
  const target = join(root, 'public/round06', document.file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(root, document.file), target);
}
console.log('R6 board document downloads synchronized from canonical docs.');
