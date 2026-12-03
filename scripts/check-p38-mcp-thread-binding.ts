import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMcpThreadBinding, bindMcpThread, readMcpBoundThread } from '../studio/workspace/mcp-thread-binding.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-mcp-thread-binding-'));
const first = createMcpThreadBinding(root),
  second = createMcpThreadBinding(root);
assert.notEqual(first, second);
assert.throws(() => readMcpBoundThread(root, first), /not confirmed/);
bindMcpThread(root, first, 'thread:first');
bindMcpThread(root, second, 'thread:second');
assert.equal(readMcpBoundThread(root, first), 'thread:first');
assert.equal(readMcpBoundThread(root, second), 'thread:second');
bindMcpThread(root, first, 'thread:first');
assert.throws(
  () => bindMcpThread(root, first, 'thread:second'),
  /cannot be reassigned/,
);
assert.throws(() => readMcpBoundThread(root, '../outside'), /Invalid host/);
assert.equal(readMcpBoundThread(root, first), 'thread:first');
console.log(
  JSON.stringify({
    gate: 'P38 immutable MCP host thread binding',
    root,
    result: 'passed',
  }),
);
