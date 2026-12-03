// Host build tools only. No engine state, guest code or target runtime fallback.
import {createScratch,removeScratch} from '../../studio/workspace/workspace-storage.mjs';
import {spawnSync} from 'node:child_process';
import {chmodSync,copyFileSync,cpSync,existsSync,linkSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {androidDependencies,androidLibraryMinimumApi} from './native-dependencies.mjs';
import {androidStartupFile,androidFixedStepClockFile,androidPlayerMinimumSdk,androidVulkanMinimumSdk,defaultAndroidSdkVersions,localFixedStepPacing,resolveAndroidSdkVersions,validatePresentationFps} from '../../studio/contracts/android-build.ts';
import {admitMobileIndex} from '../../studio/contracts/mobile-package.ts';
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
export function androidGameManifest(template,app,renderingFeatures) {
  const {applicationId,label,orientation,immersive}=app;
  const {minSdk,targetSdk}=resolveAndroidSdkVersions(app);
  if(minSdk<androidVulkanMinimumSdk) {
    if(!((renderingFeatures?.version==='rendering-mobile2d/1' && renderingFeatures.tier==='mobile2d') ||
         (['rendering-mobile3d/1','rendering-mobile3d/2','rendering-mobile3d/3','rendering-mobile3d/4','rendering-mobile3d/5','rendering-mobile3d/6'].includes(renderingFeatures?.version) && renderingFeatures.tier==='mobile3d')))
      throw Error('Android 8 和 9 构建需要项目选用移动 2D 或移动 3D 渲染。其他渲染配置最低可选 Android 10（API 29）。');
    template=template.replace('<uses-feature android:name="android.hardware.vulkan.version" android:version="0x00401000" android:required="true" />',
      '<uses-feature android:glEsVersion="0x00030000" android:required="true" />');
  }
  if(typeof applicationId!=='string'||applicationId.length>160||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u.test(applicationId))throw Error('MOBILE_ANDROID_APPLICATION_ID');
  if(typeof label!=='string'||!label.trim()||label.length>80||/[@?\\]/u.test(label)||Array.from(label).some(c=>c.charCodeAt(0)<32))throw Error('MOBILE_ANDROID_LABEL');
  if(!['landscape','portrait','unspecified'].includes(orientation))throw Error('MOBILE_ANDROID_ORIENTATION');
  if(immersive!==undefined && typeof immersive!=='boolean')throw Error('MOBILE_ANDROID_IMMERSIVE');
  const fullscreen=immersive?' android:immersive="true"':'';
  const escaped=label.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return template.replace('package="com.aigame.player.development"',()=>`package="${applicationId}"`)
    .replace(/android:minSdkVersion="\d+"/u,`android:minSdkVersion="${minSdk}"`)
    .replace(/android:targetSdkVersion="\d+"/u,`android:targetSdkVersion="${targetSdk}"`)
    .replace('android:label="AI Game Player"',()=>`android:label="${escaped}"`)
    .replace('android:theme="@android:style/Theme.Material.NoActionBar"',app.startupRadiusMeters===undefined?'android:theme="@android:style/Theme.Material.NoActionBar"':'android:theme="@style/AiGameStartup"')
    .replace('<activity ',()=>`<activity android:screenOrientation="${orientation}"${fullscreen} `);
}
export function packageMobile(prepared,{androidSdk,javaHome,androidApp,frameworkRoot,developmentKeystore}={}) {
  const here=frameworkRoot?resolve(frameworkRoot,'packaging/mobile'):dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../..');
  const report=JSON.parse(readFileSync(join(prepared,'MOBILE-PACKAGE.json'),'utf8'));
  if(report.version!=='mobile-player-package/1'||report.status!=='PREPARED_NOT_RUN'||sha(join(prepared,report.binary))!==report.binarySha256||sha(join(prepared,'content-index.json'))!==report.contentIndexSha256)throw Error('MOBILE_PREPARATION_CHANGED');
  const index=JSON.parse(readFileSync(join(prepared,'content-index.json'),'utf8'));admitMobileIndex(index);
  function verifyContent(root) {
    for(const row of index.files) {
      let path=root;
      for(const part of row.path.split('/')) {path=join(path,part);if(lstatSync(path).isSymbolicLink())throw Error('MOBILE_CONTENT_LINK');}
      if(!statSync(path).isFile()||statSync(path).size!==row.bytes||sha(path)!==row.sha256)throw Error('MOBILE_CONTENT_CHANGED');
    }
  }
  verifyContent(join(prepared,'game'));
  const commands=[];
  function run(command,args,env={}) {
    const r=spawnSync(command,args,{encoding:'utf8',env:{...process.env,...env},timeout:180000,maxBuffer:4*1024*1024,windowsHide:true});
    commands.push({command,args,exit:r.status,stdout:r.stdout,stderr:r.stderr});
    writeFileSync(join(prepared,'tool-commands.json'),JSON.stringify(commands,null,2));
    if(r.status!==0||r.error)throw Error(`MOBILE_TOOL_FAILED:${command}:${r.status}`);
    return r.stdout;
  }
  const toolSources={};for(const path of ['package.mjs','native-dependencies.mjs','AndroidManifest.xml','Info.plist','toolchain.json'])toolSources[path]=sha(join(here,path));
  let artifact,signing;
  if(report.target==='aarch64-linux-android') {
    if(report.textureDelivery!==androidApp?.textureDelivery)throw Error('MOBILE_TEXTURE_DELIVERY_MISMATCH');
    const toolchain=JSON.parse(readFileSync(join(here,'toolchain.json'),'utf8')).android;
    if(!Number.isInteger(toolchain.minimumApi) || toolchain.minimumApi<1 || toolchain.minimumApi>androidPlayerMinimumSdk || toolchain.compileApi!==defaultAndroidSdkVersions.compileSdk)
      throw Error('MOBILE_ANDROID_TOOLCHAIN_CONTRACT_MISMATCH');
    const {buildTools:androidBuildToolsVersion,ndk:androidNdkVersion}=toolchain;
    if(index.files.some(row=>row.path===androidStartupFile)!==(report.startupRadiusMeters!==undefined) ||
      androidApp?.startupRadiusMeters!==report.startupRadiusMeters)throw Error('MOBILE_STARTUP_PREPARATION_MISMATCH');
    const indexedClock=index.files.some(row=>row.path===androidFixedStepClockFile);
    if(indexedClock!==(report.clockPacing!==undefined) || (indexedClock && report.clockPacing!==localFixedStepPacing) ||
      (androidApp?.clockPacing!==undefined && androidApp.clockPacing!==report.clockPacing))throw Error('MOBILE_CLOCK_PACING_PREPARATION_MISMATCH');
    if(!androidSdk||!javaHome)throw Error('MOBILE_ANDROID_SDK_REQUIRED');
    androidSdk=resolve(androidSdk);javaHome=resolve(javaHome);
    const sdkVersions=resolveAndroidSdkVersions(androidApp);
    const minApi=String(sdkVersions.minSdk),targetApi=String(sdkVersions.targetSdk);
    const bt=join(androidSdk,'build-tools',androidBuildToolsVersion),platform=join(androidSdk,'platforms',`android-${sdkVersions.compileSdk}`,'android.jar');
    const ndk=join(androidSdk,'ndk',androidNdkVersion,'toolchains','llvm','prebuilt',process.platform==='darwin'?'darwin-x86_64':process.platform==='linux'?'linux-x86_64':'windows-x86_64','bin');
    const exe=name=>process.platform==='win32'?`${name}.exe`:name;
    for(const p of [join(bt,exe('aapt2')),platform,join(ndk,exe('llvm-strip')),join(javaHome,'bin',exe('javac'))])if(!existsSync(p))throw Error('MOBILE_ANDROID_TOOLCHAIN_MISSING');
    const work=createScratch('android-build');
    try {
      const classes=join(work,'classes'),dex=join(work,'dex'),files=join(work,'files');
      const libraryMinimum=(path,name)=>androidLibraryMinimumApi(run(join(ndk,exe('llvm-readelf')),['--notes',path]),name,sdkVersions.minSdk);
      const playerApi=libraryMinimum(join(prepared,report.binary),'libaigame_mobile.so');
      for(const p of [classes,dex,join(files,'lib','arm64-v8a'),join(files,'assets')])mkdirSync(p,{recursive:true});
      const java=join(repo,'crates/platform/drivers/src/mobile/java/com/aigame/player/GameActivity.java');toolSources['GameActivity.java']=sha(java);
      const environment={JAVA_HOME:javaHome};
      run(join(javaHome,'bin',exe('javac')),['-encoding','UTF-8','--release','8','-classpath',platform,'-d',classes,java]);
      const jar=join(work,'classes.jar');run(join(javaHome,'bin',exe('jar')),['cf',jar,'-C',classes,'.']);
      const javaExec=join(javaHome,'bin',exe('java'));
      const dexArgs=['--lib',platform,'--min-api',minApi,'--output',dex,jar];
      if(process.platform==='win32')run(javaExec,['-cp',join(bt,'lib','d8.jar'),'com.android.tools.r8.D8',...dexArgs],environment);
      else run(join(bt,'d8'),dexArgs,environment);
      const apk=join(work,'unsigned.apk');
      let manifest=join(here,'AndroidManifest.xml');
      if(androidApp){
        const rendering=sdkVersions.minSdk<androidVulkanMinimumSdk && index.files.some(row=>row.path==='player-package.json')
          ? JSON.parse(readFileSync(join(prepared,'game','player-package.json'),'utf8')).runtime?.native?.rendering_features : undefined;
        const xml=androidGameManifest(readFileSync(manifest,'utf8'),androidApp,rendering);
        manifest=join(work,'AndroidManifest.xml');writeFileSync(manifest,xml,{flag:'wx'});
        report.androidApp={...androidApp,manifestSha256:sha(manifest)};
      }
      const startupArgs=[];
      if(report.startupRadiusMeters!==undefined) {
        const resources=join(work,'startup-res'),compiled=join(work,'startup-res.zip');
        cpSync(join(here,'startup-res'),resources,{recursive:true});
        for(const path of ['drawable/startup_landscape.xml','drawable/startup_caption.xml','drawable-zh/startup_caption.xml','drawable/startup_window.xml','values/styles.xml'])toolSources['startup-res/'+path]=sha(join(here,'startup-res',path));
        if(/[\u3400-\u9fff]/u.test(androidApp.label))copyFileSync(join(resources,'drawable-zh','startup_caption.xml'),join(resources,'drawable','startup_caption.xml'));
        run(join(bt,exe('aapt2')),['compile','--dir',resources,'-o',compiled]);
        startupArgs.push(compiled);
      }
      run(join(bt,exe('aapt2')),['link',...startupArgs,'-I',platform,'--manifest',manifest,'--min-sdk-version',minApi,'--target-sdk-version',targetApi,'-o',apk]);
      report.sdkVersions=sdkVersions;
      for(const {path} of index.files) {
        const destination=join(files,'assets','game',path);
        mkdirSync(dirname(destination),{recursive:true});copyFileSync(join(prepared,'game',path),destination);
      }
      copyFileSync(join(prepared,'content-index.json'),join(files,'assets','content-index.json'));
      if (androidApp?.presentationFps !== undefined) {
        const fps = validatePresentationFps(androidApp.presentationFps);
        writeFileSync(join(files,'assets','player-presentation.json'), JSON.stringify({version:'mobile-presentation/1',fps}));
        report.presentationFps = fps;
      }
      copyFileSync(join(dex,'classes.dex'),join(files,'classes.dex'));
      const library=join(files,'lib','arm64-v8a','libaigame_mobile.so');copyFileSync(join(prepared,report.binary),library);run(join(ndk,exe('llvm-strip')),['--strip-debug',library]);
      const closure=androidDependencies(run(join(ndk,exe('llvm-readelf')),['--dynamic',library]));
      report.nativeDependencies={minimumApi:playerApi,needed:closure.needed,bundled:{}};
      for(const name of closure.bundled) {
        const source=join(ndk,'../sysroot/usr/lib/aarch64-linux-android',name),destination=join(files,'lib','arm64-v8a',name);
        copyFileSync(source,destination);
        const transitive=androidDependencies(run(join(ndk,exe('llvm-readelf')),['--dynamic',destination]));
        if(transitive.bundled.length)throw Error('MOBILE_NATIVE_DEPENDENCY_CYCLE');
        report.nativeDependencies.bundled[name]={minimumApi:libraryMinimum(destination,name),sha256:sha(destination),needed:transitive.needed,source};
      }
      for(const name of ['NOTICE','NOTICE.toolchain']) {
        const source=join(androidSdk,'ndk',androidNdkVersion,name);copyFileSync(source,join(files,'assets','ANDROID-NDK-'+name));toolSources['NDK/'+name]=sha(source);
      }
      verifyContent(join(files,'assets','game'));
      const packagedRuntimeSha256=sha(library);
      run(join(javaHome,'bin',exe('jar')),['u0f',apk,'-C',files,'.']);
      const aligned=join(work,'aligned.apk');run(join(bt,exe('zipalign')),['-P','16','-f','4',apk,aligned]);
      const persistent=Boolean(developmentKeystore);
      const key=persistent?resolve(developmentKeystore):join(work,'development.keystore');
      if(!existsSync(key)){
        mkdirSync(dirname(key),{recursive:true});
        const keyDir=mkdtempSync(join(dirname(key),'.create-key-'));
        try {
          const candidate=join(keyDir,'development.keystore');
          run(join(javaHome,'bin',exe('keytool')),['-genkeypair','-keystore',candidate,'-storepass','android','-keypass','android','-alias','androiddebugkey','-dname','CN=Android Debug,O=Android,C=US','-keyalg','RSA','-keysize','2048','-validity',persistent?'10000':'30']);
          chmodSync(candidate,0o600);
          try{linkSync(candidate,key);}catch(error){if(error.code!=='EEXIST')throw error;}
        } finally{rmSync(keyDir,{recursive:true,force:true});}
      }
      artifact=join(prepared,'AI-Game-Development.apk');
      const signer=process.platform==='win32'?javaExec:join(bt,'apksigner');
      const signerArgs=process.platform==='win32'?['-jar',join(bt,'lib','apksigner.jar')]:[];
      run(signer,[...signerArgs,'sign','--ks',key,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android','--key-pass','pass:android','--out',artifact,aligned],environment);
      run(signer,[...signerArgs,'verify','--verbose',artifact],environment);run(join(bt,exe('zipalign')),['-c','-P','16','4',artifact]);
      const badging=run(join(bt,exe('aapt2')),['dump','badging',artifact]);
      if(/^minSdkVersion:'(\d+)'/mu.exec(badging)?.[1]!==minApi ||
        /^targetSdkVersion:'(\d+)'/mu.exec(badging)?.[1]!==targetApi ||
        /^package:[^\r\n]* compileSdkVersion='(\d+)'/mu.exec(badging)?.[1]!==String(sdkVersions.compileSdk)) {
        throw Error('MOBILE_ANDROID_SDK_MANIFEST_MISMATCH');
      }
      signing=persistent?'LOCAL_DEVELOPMENT_KEY':'TEMPORARY_DEVELOPMENT_KEY';report.packagedRuntimeSha256=packagedRuntimeSha256;
    } finally {removeScratch(work,'android-build');}
  } else if(report.target==='aarch64-apple-ios-sim'||report.target==='aarch64-apple-ios') {
    if(process.platform!=='darwin')throw Error('MOBILE_XCODE_HOST_REQUIRED');
    artifact=join(prepared,'AI-Game.app');mkdirSync(artifact);
    cpSync(join(prepared,'game'),join(artifact,'game'),{recursive:true});
    verifyContent(join(artifact,'game'));
    copyFileSync(join(prepared,'content-index.json'),join(artifact,'content-index.json'));
    copyFileSync(join(prepared,report.binary),join(artifact,'ai-game-player'));chmodSync(join(artifact,'ai-game-player'),0o755);
    copyFileSync(join(here,'Info.plist'),join(artifact,'Info.plist'));
    if(report.target==='aarch64-apple-ios-sim') {run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',artifact]);run('/usr/bin/codesign',['--verify','--strict',artifact]);signing='SIMULATOR_AD_HOC';}
    else {signing='NOT_SIGNED';}
  } else {throw Error('MOBILE_TARGET_UNSUPPORTED');}
  function files(root,prefix='') {return readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(root,e.name),`${prefix}${e.name}/`):[[`${prefix}${e.name}`,sha(join(root,e.name))]]);}
  const final={...report,status:'PACKAGED_NOT_RUN',artifact,artifactFiles:statSync(artifact).isFile()?{[artifact]:sha(artifact)}:Object.fromEntries(files(artifact)),signing,toolSources,
    ordinary:'NOT_RUN',performance:'NOT_QUALIFIED',devices:'NOT_QUALIFIED',distribution:'NOT_QUALIFIED'};
  writeFileSync(join(prepared,'MOBILE-DELIVERY.json'),JSON.stringify(final,null,2));return final;
}
