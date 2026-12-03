import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {androidBuildStatus,readAndroidApp} from '../../../studio/workspace/android-build-tools.ts';
import {inspectMobileNativeBuild,readMobileNativeBuild,StudioMobileBuildService} from '../../../studio/workspace/studio-mobile-build-service.ts';
import {includeInstalledAndroidPlatform,installAndroidPlayerPlatform} from '../../install-android-player-platform.mjs';
import {androidGameManifest,packageMobile} from '../../../packaging/mobile/package.mjs';
import {androidMinimumCompileSdk,androidPlayerMinimumSdk,androidSdkLevels,resolveAndroidSdkVersions} from '../../../studio/contracts/android-build.ts';
import {androidLibraryMinimumApi} from '../../../packaging/mobile/native-dependencies.mjs';

const target='aarch64-linux-android';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('Android project SDK levels reach the manifest and use the native Player floor',t=>{
  const project=mkdtempSync(join(tmpdir(),'android-sdk-selection-'));
  t.after(()=>rmSync(project,{recursive:true,force:true}));
  mkdirSync(join(project,'build'));
  const base={version:'android-app/1',applicationId:'com.example.farm',label:'Farm',orientation:'landscape'};
  const template=readFileSync(new URL('../../../packaging/mobile/AndroidManifest.xml',import.meta.url),'utf8');
  const read=selection=>{
    writeFileSync(join(project,'build/android.development.json'),JSON.stringify({...base,...selection}));
    return readAndroidApp(project);
  };
  assert.deepEqual(resolveAndroidSdkVersions(read({})),{minSdk:30,targetSdk:36,compileSdk:36});
  for (const {api} of androidSdkLevels.filter(level=>level.api>=androidMinimumCompileSdk)) {
    const app=read({compileSdk:api});
    assert.deepEqual(resolveAndroidSdkVersions(app),{minSdk:30,targetSdk:api,compileSdk:api});
    assert.ok(androidGameManifest(template,app).includes(`android:minSdkVersion="30" android:targetSdkVersion="${api}"`));
  }
  const selection={minSdk:31,targetSdk:34,compileSdk:35};
  assert.deepEqual(resolveAndroidSdkVersions(read(selection)),selection);
  const oldDevice={minSdk:androidPlayerMinimumSdk,compileSdk:36,targetSdk:36};
  assert.deepEqual(resolveAndroidSdkVersions(read(oldDevice)),oldDevice);
  const mobile={version:'rendering-mobile2d/1',tier:'mobile2d'};
  const oldXml=androidGameManifest(template,{...base,...oldDevice},mobile);
  assert.ok(oldXml.includes(`android:minSdkVersion="${oldDevice.minSdk}"`));
  assert.ok(oldXml.includes('android:glEsVersion="0x00030000"'));
  assert.ok(!oldXml.includes('android.hardware.vulkan.version'));
  assert.throws(()=>androidGameManifest(template,{...base,...oldDevice}),/移动 2D/u);
  assert.ok(androidGameManifest(template,{...base,minSdk:29}).includes('android.hardware.vulkan.version'));
  const threeD={version:'rendering-mobile3d/1',tier:'mobile3d'};
  assert.equal(androidGameManifest(template,{...base,...oldDevice},threeD),oldXml);
  assert.equal(androidGameManifest(template,{...base,...oldDevice},{...threeD,version:'rendering-mobile3d/2'}),oldXml);
  assert.equal(androidGameManifest(template,{...base,...oldDevice},{...threeD,version:'rendering-mobile3d/3'}),oldXml);
  assert.equal(androidGameManifest(template,{...base,...oldDevice},{...threeD,version:'rendering-mobile3d/4'}),oldXml);
  assert.throws(()=>androidGameManifest(template,{...base,...oldDevice},{...threeD,version:'rendering-mobile3d/5'}),/移动 3D/u);
  for(const wrong of [{...mobile,tier:'mobile3d'},{...threeD,tier:'mobile2d'}]) {
    assert.throws(()=>androidGameManifest(template,{...base,...oldDevice},wrong),/移动 3D/u);
  }
  for(const invalid of [{minSdk:androidPlayerMinimumSdk-1},{compileSdk:29},{compileSdk:37},{targetSdk:30.5},{compileSdk:'35'},{minSdk:null},
    {minSdk:33,targetSdk:32},{targetSdk:36,compileSdk:35}]) {
    assert.throws(()=>read(invalid),/Android/u);
    assert.throws(()=>androidGameManifest(template,{...base,...invalid}),/Android/u);
  }
});
test('Android packaging rejects a Player built for newer Android even when the app manifest requests an older OS',()=>{
  const notes='  Android   0x00000084 NT_ANDROID_TYPE_IDENT\n    description data: 1e 00 00 00 72 33 30 00';
  assert.equal(androidLibraryMinimumApi(notes,'Player',30),30);
  assert.throws(()=>androidLibraryMinimumApi(notes,'Player',29),/需要 Android API 30/u);
  assert.throws(()=>androidLibraryMinimumApi('', 'Player',29),/无法确认/u);
});
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'android-player-platform-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const binary=join(root,'build.so'),original=join(root,'local-build.json');
  const bytes=Buffer.alloc(96);
  bytes.set([0x7f,0x45,0x4c,0x46,2,1]);bytes.writeUInt16LE(3,16);bytes.writeUInt16LE(183,18);
  writeFileSync(binary,bytes);
  const native={version:'mobile-native-build/1',target,status:'PASS_BUILD_ONLY',exit:0,sourcesUnchanged:true,
    buildProfile:'release',binary,binarySha256:sha(bytes),source:{'crates/player/src/app.rs':sha('app')},
    hostSource:{'studio/example.ts':sha('host')},tools:{rustc:'pinned-test-toolchain'}};
  writeFileSync(original,JSON.stringify(native));
  return {root,binary,bytes,original,native};
}
await test('platform moves between folders and ships the selected closure through Studio build and package',t=>{
  const f=fixture(t);
  const source=join(f.root,'source'),dist=join(f.root,'dist'),app=join(f.root,'app');
  assert.equal(includeInstalledAndroidPlatform(source,dist),null);
  const installed=installAndroidPlayerPlatform(f.original,join(source,'platforms','android-arm64'));
  assert.equal(installed.originReceiptSha256,sha(readFileSync(f.original)));
  assert.equal(installed.binarySha256,sha(f.bytes));
  writeFileSync(join(source,'platforms','android-arm64','old.so'),'unselected old library');
  const build=includeInstalledAndroidPlatform(source,dist);
  assert(!existsSync(join(dist,'platforms','android-arm64','old.so')));
  const packaged=includeInstalledAndroidPlatform(dist,app);
  assert.equal(packaged.originReceiptSha256,installed.originReceiptSha256);
  assert.equal(sha(readFileSync(packaged.nativeBuildReceipt)),sha(readFileSync(build.nativeBuildReceipt)));
  renameSync(f.binary,join(f.root,'original-gone'));
  const moved=join(f.root,'elsewhere');
  renameSync(app,moved);
  const p=join(moved,'platforms','android-arm64','native-build.json');
  assert.deepEqual(readMobileNativeBuild(p,target).binary,f.bytes);
  assert.throws(()=>readMobileNativeBuild(f.original,target),{code:'ENOENT'});
});
await test('legacy receipts still reject relative paths and stale bytes',t=>{
  const f=fixture(t);
  assert.deepEqual(readMobileNativeBuild(f.original,target).binary,f.bytes);
  writeFileSync(f.original,JSON.stringify({...f.native,binary:'build.so'}));
  assert.throws(()=>readMobileNativeBuild(f.original,target),/MOBILE_BUILD_RECEIPT/);
  writeFileSync(f.original,JSON.stringify({...f.native,binarySha256:'0'.repeat(64)}));
  assert.throws(()=>readMobileNativeBuild(f.original,target),/MOBILE_BINARY_CHANGED/);
});
await test('portable source, ABI, name, hash and target must match',t=>{
  const f=fixture(t);
  const dir=join(f.root,'platform');
  const installed=installAndroidPlayerPlatform(f.original,dir);
  const path=installed.nativeBuildReceipt;
  const receipt=JSON.parse(readFileSync(path));
  for(const patch of [{binary:'../build.so'},{binary:f.binary},{source:{}},{hostSource:{}},{originReceiptSha256:'invalid'},{status:'FAILED'},{target:'aarch64-apple-ios-sim'}]) {
    writeFileSync(path,JSON.stringify({...receipt,...patch}));
    assert.throws(()=>readMobileNativeBuild(path,target));
  }
  writeFileSync(path,JSON.stringify(receipt));
  const corrupt=Buffer.from(f.bytes);corrupt[65]++;
  writeFileSync(installed.binary,corrupt);
  assert.doesNotThrow(()=>inspectMobileNativeBuild(path,target));
  assert.throws(()=>readMobileNativeBuild(path,target),/MOBILE_BINARY_CHANGED/);
  corrupt.writeUInt16LE(62,18);writeFileSync(installed.binary,corrupt);
  assert.throws(()=>inspectMobileNativeBuild(path,target),/MOBILE_BINARY_ABI/);
});
await test('Studio shows a missing or wrong-ABI platform before export',t=>{
  const f=fixture(t),project=join(f.root,'project'),framework=join(f.root,'framework'),settings=join(f.root,'settings.json');
  mkdirSync(join(project,'build'),{recursive:true});
  writeFileSync(join(project,'build','android.development.json'),JSON.stringify({version:'android-app/1',applicationId:'com.example.fixture',label:'Test',orientation:'landscape'}));
  const dir=join(framework,'platforms','android-arm64'),installed=installAndroidPlayerPlatform(f.original,dir);
  writeFileSync(settings,JSON.stringify({nativeBuildReceipt:installed.nativeBuildReceipt}));
  const status=()=>androidBuildStatus(project,framework,settings).tools.nativeBuildReceipt;
  assert.deepEqual(status().missing,[]);
  const corrupt=Buffer.from(f.bytes);corrupt.writeUInt16LE(62,18);writeFileSync(installed.binary,corrupt);
  assert.match(status().missing[0],/arm64 ELF/);
  renameSync(installed.binary,join(dir,'gone.so'));
  assert.match(status().missing[0],/不存在/);
});

await test('only explicit Android local fixed-step pacing enters the hash-verified content closure',async t=>{
  const {root,original}=fixture(t);
  const project=join(root,'project'),desktopOutput=join(root,'desktop');
  mkdirSync(join(project,'build'),{recursive:true});
  mkdirSync(join(desktopOutput,'game'),{recursive:true});
  const contents={'game/player-package.json':'{}','NOTO-SANS-SC-OFL.txt':'font notice','THIRD-PARTY-NOTICES.txt':'engine notice'};
  for(const [path,content] of Object.entries(contents))writeFileSync(join(desktopOutput,path),content);
  const files=Object.fromEntries(Object.entries(contents).map(([path,content])=>[path,sha(content)]));
  const desktop={async build(profile){
    assert.equal(profile,'development');
    return {outputDirectory:desktopOutput,buildId:'fixture',projectRevision:'fixture',files};
  }};
  const service=new StudioMobileBuildService({projectRoot:project,nativeBuildReceipt:original,desktop});
  const config=join(project,'build','android.development.json');
  const base={version:'android-app/1',applicationId:'com.example.clock',label:'Fixture',orientation:'landscape'};
  const mode='local-fixed-step/1',clock='fixed-step-clock.json';
  for(const enabled of [false,true]){
    writeFileSync(config,JSON.stringify(enabled?{...base,clockPacing:mode}:base));
    const app=readAndroidApp(project);
    assert.equal(Object.hasOwn(app,'clockPacing'),enabled);
    const result=await service.build(target,{clockPacing:app.clockPacing});
    assert.equal(Object.hasOwn(result,'clockPacing'),enabled);
    const index=JSON.parse(readFileSync(join(result.outputDirectory,'content-index.json')));
    const row=index.files.find(entry=>entry.path===clock);
    const path=join(result.outputDirectory,'game',clock);
    assert.equal(existsSync(path),enabled);
    if(enabled){
      const bytes=readFileSync(path);
      assert.deepEqual(JSON.parse(bytes),{version:'mobile-fixed-step-clock/1',pacing:mode});
      assert.deepEqual(row,{path:clock,bytes:bytes.length,sha256:sha(bytes)});
    }else{
      assert.equal(row,undefined);
      assert.throws(()=>packageMobile(result.outputDirectory,{androidApp:{...app,clockPacing:mode}}),/MOBILE_CLOCK_PACING_PREPARATION_MISMATCH/);
    }
    const reportPath=join(result.outputDirectory,'MOBILE-PACKAGE.json');
    const mismatchedReport={...result,clockPacing:enabled?undefined:mode};
    writeFileSync(reportPath,JSON.stringify(mismatchedReport));
    assert.throws(()=>packageMobile(result.outputDirectory),/MOBILE_CLOCK_PACING_PREPARATION_MISMATCH/);
  }
  for(const value of [null,false,'local-fixed-step/2']){
    writeFileSync(config,JSON.stringify({...base,clockPacing:value}));
    assert.throws(()=>readAndroidApp(project),/clockPacing/);
    await assert.rejects(service.build(target,{clockPacing:value}),/MOBILE_CLOCK_PACING_UNSUPPORTED/);
  }
  await assert.rejects(service.build('aarch64-apple-ios',{clockPacing:mode}),/MOBILE_CLOCK_PACING_UNSUPPORTED/);
  files['game/FIXED-STEP-CLOCK.json']=sha('project content');
  await assert.rejects(service.build(target),/MOBILE_RESERVED_HOST_PATH/);
});

test('optional water ray queries retain the GLES device floor', () => {
  const template=readFileSync('packaging/mobile/AndroidManifest.xml','utf8');
  const app={version:'android-app/1',applicationId:'com.example.harbor',label:'Harbor',orientation:'landscape',minSdk:26,compileSdk:36,targetSdk:36};
  const profile={version:'rendering-mobile3d/6',tier:'mobile3d'};
  const xml=androidGameManifest(template,app,profile);
  assert.match(xml,/android:glEsVersion="0x00030000"/u);
  assert.doesNotMatch(xml,/android.hardware.vulkan.version/u);
  assert.throws(()=>androidGameManifest(template,app,{...profile,tier:'mobile2d'}),/移动 3D/u);
});
