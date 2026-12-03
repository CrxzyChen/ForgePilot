import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Includes legacy host-local approval scratch and private compute-service scratch. */
export function previewScratchNames(root) {
  const names = [];
  const roots = [
    ...new Set(
      [root, process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY].filter(Boolean),
    ),
  ];
  for (const [index, base] of roots.entries()) {
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (/^aigame-(changeset-preview|animation-approval)-/u.test(entry.name))
        names.push(`${index}/${entry.name}`);
      if (/^fp-compute-[a-f0-9]{24}$/u.test(entry.name)) {
        for (const child of readdirSync(join(base, entry.name))) {
          if (child.startsWith('aigame-changeset-preview-'))
            names.push(`${index}/${entry.name}/${child}`);
        }
      }
    }
  }
  return names.sort();
}
