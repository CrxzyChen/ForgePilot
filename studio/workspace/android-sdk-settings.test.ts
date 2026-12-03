import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {composeProject} from '../project/template-composer.ts';
import {readAndroidApp} from './android-build-tools.ts';
import {androidAppConfigPath, androidConfigHash, saveAndroidSdkVersions} from './android-sdk-settings.ts';
import {StudioCommandRegistry} from './studio-command-registry.ts';
import {androidPlayerMinimumSdk} from '../contracts/android-build.ts';

await test('Android SDK selections use guarded project edits and preserve unrelated fields on older projects', () => {
  const root=mkdtempSync(join(tmpdir(),'android-sdk-project-'));
  composeProject({destination:root,templateRoot:resolve('templates'),name:'Android SDK',
    namespace:'android-sdk-test',engineVersion:'0.4.0-preview.1',preset:'android-2d'});
  const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug',process.platform==='win32'?'kernelctl.exe':'kernelctl')});
  const file=join(root,androidAppConfigPath);
  const selected={compileSdk:35,targetSdk:34,minSdk:31};
  try {
    const old={...JSON.parse(readFileSync(file,'utf8')),label:'原有项目',projectNote:'留存'};
    writeFileSync(file,JSON.stringify(old,null,2)+'\n');
    const expected=androidConfigHash(root);
    const app=readAndroidApp(root);
    saveAndroidSdkVersions(registry,app,selected,expected);
    assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{...old,...selected});
    assert.throws(()=>saveAndroidSdkVersions(registry,app,selected,expected),/已更新/u);
    const saved=androidConfigHash(root);
    assert.throws(()=>saveAndroidSdkVersions(registry,app,{...selected,minSdk:androidPlayerMinimumSdk-1},saved),/minSdk/u);
    assert.equal(androidConfigHash(root),saved);
    unlinkSync(file);
    const fallback=readAndroidApp(root);
    assert.equal(androidConfigHash(root),null);
    saveAndroidSdkVersions(registry,fallback,selected,null);
    assert.deepEqual(readAndroidApp(root),{...fallback,...selected});
    assert.throws(()=>saveAndroidSdkVersions(registry,fallback,selected,null),/已存在/u);
  } finally {registry.dispose();}
});
