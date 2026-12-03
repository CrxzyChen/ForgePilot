import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {delimiter, dirname, isAbsolute, join, normalize, resolve} from 'node:path';
import {androidMinimumCompileSdk, androidSdkLevels} from '../contracts/android-build.ts';
import mobileToolchain from '../../packaging/mobile/toolchain.json' with {type:'json'};

const {buildTools:androidBuildToolsVersion, ndk:androidNdkVersion} = mobileToolchain.android;

const windows = process.platform === 'win32';
const executable = (name: string) => windows ? name + '.exe' : name;
const isFile = (path: string) => statSync(path, {throwIfNoEntry: false})?.isFile() === true;

// SHA-1 is Android's on-disk license identifier, matching the UTF-8 text of
// android-sdk-license in Google's repository2-3.xml for these stable packages.
export const androidSdkLicenseSha1 = 'efa68a6b3c661d18699d5c026771d5911cdc2f83';
export function hasAndroidSdkLicense(sdkRoot:string):boolean {
  const path = join(sdkRoot,'licenses','android-sdk-license');
  if (!isFile(path)) return false;
  return readFileSync(path,'utf8').split(/\r?\n/u).some(line=>line.trim() === androidSdkLicenseSha1);
}

export function defaultAndroidSdkDirectory() {
  if (windows) return join(process.env.LOCALAPPDATA || join(homedir(),'AppData','Local'), 'Android','Sdk');
  if (process.platform === 'darwin') return join(homedir(),'Library','Android','sdk');
  return join(homedir(),'Android','Sdk');
}

/** Only the compile platform needs to be present. minSdk and targetSdk are APK metadata. */
export function androidSdkPackages(sdkRoot: string, compileSdk: number) {
  if (compileSdk < androidMinimumCompileSdk || !androidSdkLevels.some(level => level.api === compileSdk)) throw Error('不支持的 Android 编译 SDK。');
  const ndk = 'ndk/' + androidNdkVersion;
  const tools = 'build-tools/' + androidBuildToolsVersion;
  const host = windows ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const llvm = ndk + '/toolchains/llvm/prebuilt/' + host;
  const packages = [
    {id:'platforms;android-' + compileSdk, required:['platforms/android-' + compileSdk + '/android.jar']},
    {id:'build-tools;' + androidBuildToolsVersion, required:[
      tools + '/' + executable('aapt2'), tools + '/' + executable('zipalign'),
      tools + '/' + (windows ? 'lib/d8.jar' : 'd8'), tools + '/' + (windows ? 'lib/apksigner.jar' : 'apksigner'),
    ]},
    {id:'ndk;' + androidNdkVersion, required:[
      llvm + '/bin/' + executable('llvm-strip'), llvm + '/bin/' + executable('llvm-readelf'),
      llvm + '/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so', ndk + '/NOTICE', ndk + '/NOTICE.toolchain',
    ]},
  ];
  return packages.map(({id,required}) => ({id,missing:required.filter(path => !isFile(join(sdkRoot,path)))}));
}

type Manager = {cli:string} | {jar:string} | {sdkmanager:string};

function managerAt(bin: string): Manager | undefined {
  // In command-line tools 23+ sdkmanager is a shim for the native Android CLI.
  // In older Windows releases launch its Java entry directly; no cmd.exe string
  // interpolates a user-selected SDK path or Java installation.
  const cli = join(bin, executable('android'));
  if (isFile(cli) && isFile(join(bin, windows ? 'sdkmanager.bat' : 'sdkmanager'))) return {cli};
  const jar = join(dirname(bin),'lib','sdkmanager-classpath.jar');
  if (isFile(jar)) return {jar};
  const command = join(bin,'sdkmanager');
  if (!windows && isFile(command)) return {sdkmanager:command};
}

function findManager(sdkRoot: string): Manager | undefined {
  const roots = new Set([sdkRoot, process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, defaultAndroidSdkDirectory()]);
  for (const root of roots) {
    if (!root || !isAbsolute(root)) continue;
    const container = join(root,'cmdline-tools');
    if (statSync(container,{throwIfNoEntry:false})?.isDirectory()) {
      const revisions = readdirSync(container).filter(name => /^\d+(?:\.\d+)*$/u.test(name))
        .sort((left,right) => right.localeCompare(left,'en',{numeric:true}));
      for (const version of ['latest', ...revisions, '']) {
        const manager = managerAt(join(container,version,'bin'));
        if (manager) return manager;
      }
    }
    const legacy = managerAt(join(root,'tools','bin'));
    if (legacy) return legacy;
  }
  const externalCli = process.env.ANDROID_CLI_BIN;
  if (externalCli && isAbsolute(externalCli) && (!windows || /\.exe$/iu.test(externalCli)) && isFile(externalCli)) return {cli:externalCli};
  for (const bin of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(bin)) continue;
    const manager = managerAt(bin);
    if (manager) return manager;
    const cli = join(bin,executable('android-cli'));
    if (isFile(cli)) return {cli};
  }
  const androidUserHome = process.env.ANDROID_USER_HOME || join(homedir(),'.android');
  const cli = join(androidUserHome,'bin',executable('android-cli'));
  if (isFile(cli)) return {cli};
}

export function androidSdkManagerAvailable(sdkRoot: string) {return findManager(sdkRoot) !== undefined;}

type Command = {file:string; args:string[]; javaHome:string};
type RunCommand = (command: Command) => Promise<string>;

function runCommand({file,args,javaHome}: Command): Promise<string> {
  return new Promise((accept,reject) => {
    const child = spawn(file,args,{
      env:{...process.env,JAVA_HOME:javaHome}, windowsHide:true, shell:false,
      stdio:['ignore','pipe','pipe'],
    });
    let tail = '';
    let expired = false;
    const append = (chunk: string) => {tail = (tail + chunk).slice(-12_000);};
    child.stdout.setEncoding('utf8').on('data',append);
    child.stderr.setEncoding('utf8').on('data',append);
    const timer = setTimeout(() => {expired = true; child.kill();}, 60 * 60_000);
    timer.unref();
    child.once('error',error => {clearTimeout(timer); reject(error);});
    child.once('close',(code,signal) => {
      clearTimeout(timer);
      if (expired) reject(Error('下载 Android SDK 超时。请检查网络并重试。'));
      else if (code === 0) accept(tail);
      else reject(Error(tail.trim() || 'SDK Manager 退出：' + (code ?? signal)));
    });
  });
}

async function install(sdkRoot:string,javaHome:string,compileSdk:number,run:RunCommand) {
  const needsInstall = androidSdkPackages(sdkRoot,compileSdk).filter(pkg => pkg.missing.length);
  if (!needsInstall.length) return;
  const manager = findManager(sdkRoot);
  if (!manager) throw Error('未找到 Android SDK 管理器。请先在 Android Studio 的 SDK Manager 中安装 Android SDK Command-line Tools (latest)，然后重新检查。');
  if (!hasAndroidSdkLicense(sdkRoot)) throw Error('需要先确认该目录的 Android SDK 许可。');
  for (const pkg of needsInstall) {
    // The official CLI reconciles an entire SDK (including emulator upgrades)
    // even when installing one platform. Give it a fresh SDK on this volume
    // and publish only the requested, verified package after it exits.
    const stage = mkdtempSync(join(sdkRoot,'.studio-sdk-download-'));
    const relative = pkg.id.replace(';','/');
    const destination = join(sdkRoot,relative);
    const command = 'cli' in manager ?
      {file:manager.cli,args:['--sdk='+stage,'sdk','--ignore-outdated-xmls','install',relative]} :
      'jar' in manager ? {file:join(javaHome,'bin',executable('java')),args:['-classpath',manager.jar,
        'com.android.sdklib.tool.sdkmanager.SdkManagerCli','--sdk_root='+stage,'--install',pkg.id]} :
        {file:manager.sdkmanager,args:['--sdk_root='+stage,'--install',pkg.id]};
    try {
      mkdirSync(join(stage,'licenses'));
      writeFileSync(join(stage,'licenses','android-sdk-license'),androidSdkLicenseSha1+'\n');
      const output = await run({...command,javaHome});
      const missing = (root:string) => androidSdkPackages(root,compileSdk).find(item => item.id === pkg.id)!.missing;
      const remaining = missing(stage);
      if (remaining.length) throw Error((output.trim() + '\n仍缺少 ' + remaining.join('、')).trim());
      if (!missing(sdkRoot).length) continue;
      mkdirSync(dirname(destination),{recursive:true});
      // A broken install may contain user files. Keep the complete previous
      // directory outside the SDK package hierarchy and restore on publish failure.
      let backup: string | undefined;
      if (existsSync(destination)) {
        backup = join(mkdtempSync(join(sdkRoot,'.studio-sdk-replaced-')),'package');
        renameSync(destination,backup);
      }
      try {renameSync(join(stage,relative),destination);} catch (error) {
        if (backup && !existsSync(destination)) renameSync(backup,destination);
        throw error;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (/licen[sc]es?[^\n]{0,140}(?:not (?:been )?accepted|declined|required to be accepted)|(?:must|please) accept[^\n]{0,70}licen[sc]e|accept\?\s*\(y\/n\)|许可[^\n]{0,30}(?:尚未|未)接受/iu.test(reason)) {
        throw Error(pkg.id + ' 的 Android SDK 许可尚待确认。请在该 SDK 的 Android SDK Manager 中确认许可后重试。');
      }
      throw Error('安装 ' + pkg.id + ' 失败。' + reason.slice(-2500));
    } finally {
      await rm(stage,{recursive:true,force:true,maxRetries:3,retryDelay:150});
    }
  }
}

const installations = new Map<string,Promise<void>>();

/** SDK roots are shared between projects. Recheck the filesystem after the preceding job. */
export async function installMissingAndroidSdkPackages(sdkRoot:string,javaHome:string,compileSdk:number,run:RunCommand=runCommand) {
  if (!isAbsolute(sdkRoot) || !isAbsolute(javaHome)) throw Error('Android SDK 和 JDK 需要使用绝对路径。');
  const canonical = existsSync(sdkRoot) ? realpathSync.native(sdkRoot) : normalize(resolve(sdkRoot));
  const key = windows ? canonical.toLowerCase() : canonical;
  const previous = installations.get(key);
  const work = (previous?.catch(() => {}) ?? Promise.resolve()).then(() => install(canonical,javaHome,compileSdk,run));
  installations.set(key,work);
  try {await work;} finally {if (installations.get(key) === work) installations.delete(key);}
}
