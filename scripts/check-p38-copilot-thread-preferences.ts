import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { readCopilotThreadPreference, writeCopilotThreadPreference, preferenceMatchesServer } from '../studio/electron/copilot-thread-preferences.ts';
import type { CopilotThreadConfiguration } from '../studio/electron/copilot-thread-configuration.ts';
const root = temporaryFixture('p38-thread-preferences');
const other = join(root, 'other-project');
mkdirSync(other);
const configuration: CopilotThreadConfiguration = {
  threadId: 'thread:one',
  model: 'fixture:server',
  modelProvider: 'openai',
  reasoningEffort: 'high',
  source: 'thread/resume',
};
try {
  assert.equal(readCopilotThreadPreference(root, configuration.threadId), null);
  writeCopilotThreadPreference(root, configuration, 'fixture:next', 'low');
  const first = readCopilotThreadPreference(root, configuration.threadId)!;
  assert.equal(first.model, 'fixture:next');
  assert.equal(first.effort, 'low');
  assert(preferenceMatchesServer(first, configuration));
  assert(
    !preferenceMatchesServer(first, {
      ...configuration,
      model: 'changed-server',
    }),
  );
  assert.equal(
    readCopilotThreadPreference(other, configuration.threadId),
    null,
  );
  assert.equal(readCopilotThreadPreference(root, 'thread:two'), null);
  writeCopilotThreadPreference(
    root,
    { ...configuration, threadId: 'thread:two' },
    'fixture:second',
    null,
  );
  assert.deepEqual(
    readCopilotThreadPreference(root, configuration.threadId),
    first,
  );
  writeCopilotThreadPreference(
    root,
    configuration,
    'fixture:changed',
    'medium',
  );
  assert.equal(
    readCopilotThreadPreference(root, configuration.threadId)!.model,
    'fixture:changed',
  );
  const path = join(
    root,
    '.aigame/local/copilot-preferences',
    createHash('sha256').update(configuration.threadId).digest('hex') + '.json',
  );
  const saved = readFileSync(path, 'utf8');
  assert.throws(
    () => writeCopilotThreadPreference(root, configuration, '', 'low'),
    /无效/,
  );
  assert.equal(readFileSync(path, 'utf8'), saved);
  writeFileSync(path, JSON.stringify({ ...first, threadId: 'wrong' }));
  assert.throws(
    () => readCopilotThreadPreference(root, configuration.threadId),
    /无效/,
  );
  writeFileSync(path, ' '.repeat(4097));
  assert.throws(
    () => readCopilotThreadPreference(root, configuration.threadId),
    /大小限制/,
  );
  console.log(
    'PASS per-project/thread preference persistence, server baseline reconciliation and bounded records; liveAccount=false',
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
