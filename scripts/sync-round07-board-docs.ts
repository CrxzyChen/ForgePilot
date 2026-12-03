import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { round07Documents } from '../lib/round07.ts';

for (const doc of round07Documents) {
  const destination = resolve('public/round07', doc.file);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(resolve(doc.file), destination);
}
console.log('R7 board downloads synchronized.');
