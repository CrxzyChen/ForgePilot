import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { round08Documents } from '../lib/round08.ts';

const root = resolve(import.meta.dirname, "..");
for (const document of round08Documents) {
  const target = join(root, "public/round08", document.file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(root, document.file), target);
}
for (const evidence of [
  "docs/testing/P48-ACCEPTANCE-AUDIT.md",
  "docs/testing/P49-ANIMATION-CONTROL.md",
  "docs/testing/P49-ACCEPTANCE-AUDIT.md",
  "docs/testing/P49-BLENDING.md",
  "docs/testing/P50-ACCEPTANCE-AUDIT.md",
  "docs/testing/P51-ACCEPTANCE-AUDIT.md",
  "docs/testing/P51-EXPRESSION-ASSET.md",
  "docs/testing/P52-ACCEPTANCE-AUDIT.md",
  "docs/testing/R8-OWNER-ACCEPTANCE.md",
]) {
  copyFileSync(join(root, evidence), join(root, "public/round08", evidence));
}
console.log("R8 board downloads synchronized from canonical documents.");
