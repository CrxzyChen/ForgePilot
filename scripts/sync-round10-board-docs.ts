import { mkdirSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { round10Documents } from '../lib/round10.ts';

for (const doc of round10Documents) {
  const target = `public/round10/${doc.file}`;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(doc.file, target);
}
console.log('Synced R10 development documents and machine-readable plans.');
