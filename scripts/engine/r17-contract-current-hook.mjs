// Process-local contract input selection. Original assertions and imports remain intact.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const request = JSON.parse(readFileSync(process.env.R17_CURRENT_CONTRACT_REQUEST, 'utf8'));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(hash(request.actor.path), request.actor.sha256);
assert.equal(hash(request.contract.path), request.contract.sha256);
assert.equal(hash(request.profile.path), request.profile.sha256);
const target = pathToFileURL(request.actor.path).href;
const before = "const contractPath = 'docs/design/R17-AUTHORING-CONTRACT-v1.json';";
const after = `const contractPath = ${JSON.stringify(request.contract.path)};`;
registerHooks({ load(url, context, nextLoad) {
  const result = nextLoad(url, context);
  if (url !== target) return result;
  const source = typeof result.source === 'string' ? result.source : Buffer.from(result.source).toString('utf8');
  assert.equal(source, readFileSync(request.actor.path, 'utf8'));
  assert.equal(source.split(before).length, 2);
  return { ...result, source: source.replace(before, after) };
} });
