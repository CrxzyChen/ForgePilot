import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test, {type TestContext} from 'node:test';
import {androidSdkLicenseSha1, androidSdkManagerAvailable, androidSdkPackages, hasAndroidSdkLicense, installMissingAndroidSdkPackages} from './android-sdk-manager.ts';

function put(path:string) {
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,'fixture');
}
function fixture(t:TestContext) {
  const base = mkdtempSync(join(tmpdir(),'studio sdk & manager '));
  t.after(() => rmSync(base,{force:true,recursive:true}));
  const sdk = join(base,'Android SDK');
  const javaHome = join(base,'JDK');
  const bin = join(sdk,'cmdline-tools','latest','bin');
  const cli = join(bin,process.platform === 'win32' ? 'android.exe' : 'android');
  put(cli);
  put(join(bin,process.platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager'));
  mkdirSync(join(sdk,'licenses'));
  writeFileSync(join(sdk,'licenses','android-sdk-license'),androidSdkLicenseSha1+'\n');
  const components = androidSdkPackages(sdk,35);
  for (const pkg of components.slice(1)) for (const missing of pkg.missing) put(join(sdk,missing));
  return {sdk,javaHome,cli};
}

void test('selected compile platform only, shared SDK roots serialize jobs and recheck after install',async t => {
  const {sdk,javaHome,cli} = fixture(t);
  const argsSeen: string[][] = [];
  const run = async (command:{file:string;args:string[];javaHome:string}) => {
    assert.equal(command.file,cli);
    assert.equal(command.javaHome,javaHome);
    const stage=command.args[0].slice('--sdk='.length);
    assert.equal(dirname(stage),sdk);
    assert.ok(hasAndroidSdkLicense(stage));
    argsSeen.push(command.args.slice(1));
    await new Promise(done=>setImmediate(done));
    put(join(stage,command.args[4],'android.jar'));
    put(join(stage,'emulator','emulator')); // Only the requested package may be published.
    return '';
  };
  assert.ok(androidSdkManagerAvailable(sdk));
  assert.throws(()=>androidSdkPackages(sdk,29));
  await Promise.all([35,35,34].map(level=>installMissingAndroidSdkPackages(sdk,javaHome,level,run)));
  assert.deepEqual(argsSeen,[35,34].map(level=>['sdk','--ignore-outdated-xmls','install','platforms/android-'+level]));
  assert.equal(existsSync(join(sdk,'emulator')),false);
  await installMissingAndroidSdkPackages(sdk,javaHome,35,run);
  assert.equal(argsSeen.length,2);
});

void test('a fresh SDK needs explicit license acceptance before launching the manager',async t=>{
  const {sdk,javaHome} = fixture(t);
  const license=join(sdk,'licenses','android-sdk-license');
  writeFileSync(license,'obsolete-sdk-license\n');
  assert.equal(hasAndroidSdkLicense(sdk),false);
  let runs = 0;
  const run=async () => {runs++;return '';};
  await assert.rejects(installMissingAndroidSdkPackages(sdk,javaHome,35,run),/确认.*许可/);
  assert.equal(runs,0);
  put(join(sdk,'platforms/android-35/android.jar'));
  await installMissingAndroidSdkPackages(sdk,javaHome,35,run);
  assert.equal(runs,0);
});

void test('zero exit cannot admit absent files, license refusal and a failed download can be retried',async t => {
  const {sdk,javaHome} = fixture(t);
  await assert.rejects(installMissingAndroidSdkPackages(sdk,javaHome,35,async ()=>'Done'),/仍缺少 platforms\/android-35\/android.jar/);
  await assert.rejects(installMissingAndroidSdkPackages(sdk,javaHome,35,async ()=>'SDK license not accepted'),/许可尚待确认/);
  await assert.rejects(installMissingAndroidSdkPackages(sdk,javaHome,35,async ()=>{
    throw Error('Terms of Service and License Agreement for the Android SDK\nnetwork offline');
  }),/network offline/);
  put(join(sdk,'platforms/android-35/previous-file'));
  await installMissingAndroidSdkPackages(sdk,javaHome,35,async command=>{
    put(join(command.args[0].slice('--sdk='.length),'platforms/android-35/android.jar'));
    return 'Done';
  });
  assert.ok(androidSdkPackages(sdk,35).every(pkg=>pkg.missing.length===0));
  const backup=readdirSync(sdk).find(name=>name.startsWith('.studio-sdk-replaced-'));
  assert.ok(backup);
  assert.equal(readFileSync(join(sdk,backup,'package/previous-file'),'utf8'),'fixture');
  assert.ok(!readdirSync(sdk).some(name=>name.startsWith('.studio-sdk-download-')));
});

void test('an external SDK supplies the official launcher for the selected destination',async t => {
  const {sdk,javaHome} = fixture(t);
  const source = join(dirname(sdk),'Manager source');
  const jar = join(source,'cmdline-tools','12.0','lib','sdkmanager-classpath.jar');
  put(jar);
  const previousHome = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = source;
  t.after(()=>{
    if (previousHome !== undefined) process.env.ANDROID_HOME=previousHome;
    else delete process.env.ANDROID_HOME;
  });
  rmSync(join(sdk,'cmdline-tools'),{recursive:true});
  assert.ok(androidSdkManagerAvailable(sdk));
  await installMissingAndroidSdkPackages(sdk,javaHome,35,async command=>{
    assert.equal(command.file,join(javaHome,'bin',process.platform === 'win32'?'java.exe':'java'));
    const stage=command.args[3].slice('--sdk_root='.length);
    assert.equal(dirname(stage),sdk);
    assert.deepEqual(command.args,['-classpath',jar,'com.android.sdklib.tool.sdkmanager.SdkManagerCli','--sdk_root='+stage,'--install','platforms;android-35']);
    put(join(stage,'platforms/android-35/android.jar'));
    return '';
  });
});
