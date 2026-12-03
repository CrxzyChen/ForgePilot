import {sourceWorkspace} from './workspace-storage.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join} from 'node:path';
import {embeddedModelImages, validatePresentationFps, validateStartupRadius, localFixedStepPacing, resolveAndroidSdkVersions, type AndroidApp, type AndroidBuildStatus, type AndroidTool} from '../contracts/android-build.ts';
import {assertModelTransactionPaths} from '../compiler/resource-path.ts';
import {readProjectManifest} from '../project/project-schema.ts';
import {androidPlatformDirectory,inspectMobileNativeBuild} from './studio-mobile-build-service.ts';
import {androidSdkManagerAvailable, androidSdkPackages, defaultAndroidSdkDirectory} from './android-sdk-manager.ts';
import {androidConfigHash} from './android-sdk-settings.ts';

export const androidToolNames: Record<AndroidTool, string> = {
  androidSdk: 'Android SDK', javaHome: 'JDK', nativeBuildReceipt: 'Android Player 构建清单',
};

export function readAndroidApp(projectRoot: string): AndroidApp {
  const config = 'build/android.development.json';
  assertModelTransactionPaths(projectRoot, [config]);
  const path = join(projectRoot, config);
  if (!existsSync(path)) {
    const manifest = readProjectManifest(join(projectRoot, 'project.aigame.json'));
    const id = createHash('sha256').update(manifest.id).digest('hex').slice(0, 20);
    return {applicationId: 'com.aigame.game' + id, label: manifest.name, orientation: 'unspecified'};
  }
  if (statSync(path).size > 8192) throw Error('Android 应用配置超过 8 KiB。');
  const app = JSON.parse(readFileSync(path,'utf8'));
  if (app?.textureDelivery !== undefined && app.textureDelivery !== embeddedModelImages)
    throw Error('不支持的 Android 模型纹理交付方式。');
  if (app?.immersive !== undefined && typeof app.immersive !== 'boolean')
    throw Error('build/android.development.json 中的 immersive 必须是布尔值。');
  if (app?.clockPacing !== undefined && app.clockPacing !== localFixedStepPacing)
    throw Error('build/android.development.json 中的 clockPacing 须为 '+localFixedStepPacing+'。');
  if (app?.version !== 'android-app/1' || typeof app.applicationId !== 'string' ||
      !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u.test(app.applicationId) || app.applicationId.length > 160 ||
      typeof app.label !== 'string' || !app.label.trim() || app.label.length > 80 || /[@?\\]/u.test(app.label) ||
      Array.from(app.label as string).some(c=>c.charCodeAt(0)<32) ||
      !['landscape', 'portrait', 'unspecified'].includes(app.orientation))
    throw Error('请检查 build/android.development.json 中的版本、应用 ID、名称和方向。');
  const versions = resolveAndroidSdkVersions(app);
  return {applicationId: app.applicationId, label: app.label, orientation: app.orientation,
    ...(app.presentationFps !== undefined && {presentationFps: validatePresentationFps(app.presentationFps)}),
    ...(app.textureDelivery !== undefined && {textureDelivery: embeddedModelImages}),
    ...(app.startupRadiusMeters !== undefined && {startupRadiusMeters: validateStartupRadius(app.startupRadiusMeters)}),
    ...(app.minSdk !== undefined && {minSdk: versions.minSdk}),
    ...(app.targetSdk !== undefined && {targetSdk: versions.targetSdk}),
    ...(app.compileSdk !== undefined && {compileSdk: versions.compileSdk}),
    ...(app.immersive !== undefined && {immersive: app.immersive}),
    ...(app.clockPacing !== undefined && {clockPacing: localFixedStepPacing})};
}

type Locations = Partial<Record<AndroidTool,string>>;
function savedPaths(settings: string): Locations {
  if (!existsSync(settings)) return {};
  const settingsData = JSON.parse(readFileSync(settings, 'utf8'));
  return Object.fromEntries(Object.keys(androidToolNames).flatMap(k => {
    const value = settingsData[k];
    return typeof value === 'string' && isAbsolute(value) ? [[k, value]] : [];
  }));
}
export function saveAndroidTool(settings: string, tool: AndroidTool, path: string) {
  if (!Object.hasOwn(androidToolNames, tool) || !isAbsolute(path)) throw Error('无效的 Android 工具路径。');
  const locations = {...savedPaths(settings), [tool]:path};
  mkdirSync(dirname(settings), {recursive:true});
  const staged = settings + '.' + randomUUID();
  writeFileSync(staged,JSON.stringify(locations,null,2),{flag:'wx'});
  renameSync(staged,settings);
}
export function androidBuildStatus(project: string, frameworkRoot: string, settings: string): AndroidBuildStatus {
  const saved = savedPaths(settings);
  const win = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const exe = win ? '.exe' : '';
  const localSdk = sourceWorkspace && join(sourceWorkspace,'.local','toolchains','android-sdk');
  const sdk = saved.androidSdk || process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (localSdk && statSync(localSdk,{throwIfNoEntry:false})?.isDirectory() ? localSdk : defaultAndroidSdkDirectory());
  const jdk = saved.javaHome || process.env.JAVA_HOME || (win ?
    join(process.env.ProgramFiles || 'C:/Program Files','Android','Android Studio','jbr') : mac ?
      '/Applications/Android Studio.app/Contents/jbr/Contents/Home' : '/opt/android-studio/jbr');
  const receipt = saved.nativeBuildReceipt || process.env.AIGAME_ANDROID_NATIVE_BUILD || join(frameworkRoot,androidPlatformDirectory,'native-build.json');
  const missingPlatform:string[]=[];
  if(!statSync(receipt,{throwIfNoEntry:false})?.isFile()) missingPlatform.push('native-build.json');
  else {
    try {inspectMobileNativeBuild(receipt,'aarch64-linux-android');}
    catch(error) {
      const code=(error as NodeJS.ErrnoException).code;
      const reason=error instanceof Error?error.message:'';
      missingPlatform.push(code==='ENOENT'?'清单引用的 Player 动态库不存在':
        reason==='MOBILE_BINARY_ABI'?'Player 动态库须为 Android arm64 ELF':
        'Android arm64 Player 构建清单或动态库无效');
    }
  }
  const inspect = (path: string, required: string[]) => ({path, missing:required.filter(p=>!statSync(join(path,p),{throwIfNoEntry:false})?.isFile())});
  const app = readAndroidApp(project);
  const sdkPackages = androidSdkPackages(sdk,resolveAndroidSdkVersions(app).compileSdk);
  return {app,sdkPackages,sdkManagerAvailable:androidSdkManagerAvailable(sdk),configHash:androidConfigHash(project),tools:{
    androidSdk:{path:sdk,missing:sdkPackages.flatMap(pkg=>pkg.missing)},
    javaHome:inspect(jdk,['java','javac','jar','keytool'].map(n=>'bin/'+n+exe)),
    nativeBuildReceipt:{path:receipt,missing:missingPlatform},
  }};
}
