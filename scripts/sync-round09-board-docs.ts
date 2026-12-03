import { mkdirSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { round09Documents } from '../lib/round09.ts';

for (const doc of round09Documents) {
  const target = `public/round09/${doc.file}`;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(doc.file, target);
}
console.log('Synced R9 specification, checklist and evidence guide.');
