import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('output/imagegen/white-dress-workflow-v3');
const plan = JSON.parse(readFileSync(join(root, 'plan.json'), 'utf8'));
assert.equal(new Set(plan.parts.map((p) => p.id)).size, plan.parts.length);
for (const part of plan.parts)
  assert.ok(
    part.parent === 'body' || plan.parts.some((p) => p.id === part.parent),
  );
const common = `Use case: stylized-concept. Output is a 3D-render-style modeling design sheet, NOT 2D illustration and NOT a real mesh. Input 1 is original identity reference; input 2 is the master proposed 3D shape. Preserve master style, proportions and part design. Neutral soft directional studio light, off-white background, readable clay volumes with a small colored view. No painted-only illusion of shape. No dense text or fake wireframes. Hidden interior is proposed construction. Each view shows the SAME object, not alternatives. Fill the page with the isolated part, never replace it with clothed character portraits. Small installation locator is the only permitted assembled figure. Human anatomy is limited to isolated head/neck or a featureless fully clothed gray locator.\n`;
for (const part of plan.parts)
  writeFileSync(
    join(root, `${part.id}.txt`),
    `${common}\nPART ID: ${part.id}\n${part.brief}\nAssembly parent: ${part.parent}; instances: ${part.repeat}. Labels should be concise view names only. All required views must be unobscured and uncropped.\n`,
  );
writeFileSync(
  join(root, 'assembly.txt'),
  `Use case: stylized-concept. Create a 3D rendered exploded ASSEMBLY reference of the character from input 2, input 1 fixes identity. Not a painted illustration. Fully clothed neutral figure as small central locator, surrounding isolated parts with thin clear placement leader lines. Hair groups lifted apart, bodice separate from sleeves, short inner skirt separate from long open-front train, shoes and ornaments separated. No unclothed body. Stable short labels for these parts: ${plan.parts.map((p) => p.id).join(', ')}. Show intended layering and connections without redesign. This is a proposed assembly diagram, not proof of dimensional fit. Neutral clay/white/brown/gold, soft studio lighting, off-white background. Prioritize assembly clarity over beauty.\n`,
);
console.log(
  JSON.stringify({
    parts: plan.parts.length,
    prompts: plan.parts.length + 1,
    result: 'plan prepared before generation',
  }),
);
