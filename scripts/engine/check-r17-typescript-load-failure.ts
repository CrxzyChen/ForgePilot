import assert from 'node:assert/strict';
import Module from 'node:module';
import { getInstalledTypeScript } from '../../studio/compiler/installed-typescript.ts';
import { runEngineGate } from './evidence.ts';

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-typescript-load-failure', 'HOST_DEPENDENCY_LOAD_ERRORS_AND_RECOVERY_NOT_RUNTIME_QUALIFICATION', [
  { id: 'exact-load-error-propagates-without-success-or-fallback', run() {
    const loader = Module as unknown as { _load: (...args: unknown[]) => unknown };
    const original = loader._load;
    const failure = Object.assign(new Error('owned unavailable dependency probe'), { code: 'MODULE_NOT_FOUND' });
    let attempts = 0;
    loader._load = function (...args: unknown[]) { if (args[0] === 'typescript') { attempts++; throw failure; } return Reflect.apply(original, this, args); };
    try { for (let i = 0; i < 2; i++) assert.throws(() => getInstalledTypeScript(), error => error === failure); }
    finally { loader._load = original; }
    assert.equal(attempts, 2);
    return { exactError: true, attempts, fabricatedSuccess: 0, fallback: 0 };
  } },
  { id: 'later-actual-load-uses-same-installed-module-object', run() {
    const actual = getInstalledTypeScript();
    assert.equal(actual, Module.createRequire(import.meta.url)('typescript'));
    assert.equal(actual, getInstalledTypeScript());
    return { exactModuleIdentity: true, version: actual.version };
  } },
], [process.argv[1]!, 'studio/compiler/installed-typescript.ts', 'docs/design/R17-TYPESCRIPT-FIRST-USE-CONTRACT-v1.json', 'package-lock.json']);
