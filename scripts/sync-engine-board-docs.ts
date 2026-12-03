import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { enginePlan, engineDocuments } from '../lib/engine-product.ts';
import { renderEngineChecklist } from './engine-product-docs.ts';
writeFileSync(enginePlan.checklist, renderEngineChecklist());
for (const doc of engineDocuments) {
  const target = `public/engine-product/${doc.path}`;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(doc.path, target);
}
console.log(
  `Synced ${engineDocuments.length} current engine documents and generated checklist.`,
);
