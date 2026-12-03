import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod, lstat, mkdir, mkdtemp, open, readdir, readFile, rename, rm} from 'node:fs/promises';
import {isAbsolute, join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {androidSdkManagerAvailable} from './android-sdk-manager.ts';

const execute = promisify(execFile);
// SHA-256 from developer.android.com/studio#command-tools and decompressed
// HTTP body sizes from Google's SDK repository2-3.xml, cmdline-tools;22.0.
const revision = '15859902';
const releases = {
  win: {bytes:155655386,sha256:'90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a'},
  mac_x86_64: {bytes:156281494,sha256:'c5a6378ab5cf7e0d5701921405115befff13e9ff7417fb588389338f8bd050f3'},
  mac_arm64: {bytes:156083281,sha256:'835b62a26162b229b441d1f6d4680383815a270809eb33522c0d480fa5002c4e'},
  linux: {bytes:181833628,sha256:'4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583'},
};
type Release = {url: string; sha256: string; version: string; bytes: number};

async function exists(path: string) {
  try {return await lstat(path);}
  catch (error) {if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error;}
}

async function download(release: Release, archive: string, fetchFile: typeof fetch) {
  const response = await fetchFile(release.url, {signal: AbortSignal.timeout(60 * 60_000)});
  if (!response.ok || !response.body) throw Error('下载 Android SDK 管理器失败，HTTP ' + response.status);
  const reader = response.body.getReader();
  const handle = await open(archive, 'wx');
  const digest = createHash('sha256');
  let bytes = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > release.bytes) throw Error('下载的 Android SDK 管理器超出官方发布的文件大小。');
      digest.update(value);
      await handle.writeFile(value);
    }
  } finally {
    await reader.cancel().catch(()=>{});
    await handle.close();
  }
  if (bytes !== release.bytes || digest.digest('hex') !== release.sha256)
    throw Error('下载的 Android SDK 管理器未通过文件大小或 SHA-256 校验，请重试。');
}

/** The caller supplies the digest from its trusted release catalog, never from the downloaded file. */
export async function installAndroidCommandLineTools(
  sdkRoot: string, javaHome: string, release: Release, fetchFile: typeof fetch,
) {
  if (!/^\d+(?:\.\d+)*$/u.test(release.version)) throw Error('无效的 Android SDK 管理器版本。');
  const container = join(sdkRoot,'cmdline-tools');
  const destination = join(container,release.version);
  await mkdir(container,{recursive:true});
  if (androidSdkManagerAvailable(sdkRoot)) return;
  if (await exists(destination)) throw Error('SDK 管理器目录已存在且不完整，请检查 ' + destination);
  const staging = await mkdtemp(join(sdkRoot,'.studio-android-tools-'));
  try {
    const archive = join(staging,'tools.zip');
    await download(release,archive,fetchFile);
    // Check the archive hash before extracting any entries.
    const windows = process.platform === 'win32';
    await execute(join(javaHome,'bin',windows ? 'jar.exe' : 'jar'),['xf',archive],{
      cwd:staging, windowsHide:true, timeout:180_000,
    });
    const tools = join(staging,'cmdline-tools');
    const bin = join(tools,'bin');
    const launcher = join(bin,windows ? 'sdkmanager.bat' : 'sdkmanager');
    for (const file of [launcher,join(tools,'source.properties'),join(tools,'NOTICE.txt')]) {
      if (!(await exists(file))?.isFile()) throw Error('下载的 Android SDK 管理器缺少 ' + file);
    }
    const metadata = await readFile(join(tools,'source.properties'),'utf8');
    if (/^Pkg\.Revision\s*=\s*([^\r\n]+)/mu.exec(metadata)?.[1].trim() !== release.version)
      throw Error('下载的 Android SDK 管理器版本与选定的版本不一致。');
    const native = join(bin,windows ? 'android.exe' : 'android');
    if (!(await exists(native))?.isFile() && !(await exists(join(tools,'lib','sdkmanager-classpath.jar')))?.isFile())
      throw Error('下载的 Android SDK 管理器缺少可执行程序。');
    if (!windows) {
      for (const entry of await readdir(bin,{withFileTypes:true})) {
        if (entry.isFile()) await chmod(join(bin,entry.name),0o755);
      }
    }
    // A second Studio may finish first. Publishing one complete directory keeps
    // interrupted downloads and partial extractions out of the SDK's search path.
    if (androidSdkManagerAvailable(sdkRoot)) return;
    if (await exists(destination)) throw Error('SDK 管理器目录已存在且不完整，请检查 ' + destination);
    try {await rename(tools,destination);}
    catch (error) {if (!androidSdkManagerAvailable(sdkRoot)) throw error;}
  } finally {
    await rm(staging,{force:true,recursive:true,maxRetries:3});
  }
}

const pending = new Map<string,Promise<void>>();

export async function ensureAndroidSdkManager(sdkRoot: string, javaHome: string): Promise<void> {
  if (!isAbsolute(sdkRoot) || !isAbsolute(javaHome)) throw Error('Android SDK 和 JDK 需要使用绝对路径。');
  if (androidSdkManagerAvailable(sdkRoot)) return;
  const root = resolve(sdkRoot);
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const host = process.platform === 'win32' && process.arch === 'x64' ? 'win' :
    process.platform === 'darwin' && process.arch === 'arm64' ? 'mac_arm64' :
    process.platform === 'darwin' && process.arch === 'x64' ? 'mac_x86_64' :
    process.platform === 'linux' && process.arch === 'x64' ? 'linux' : null;
  if (!host) throw Error('当前主机架构需要使用已安装的 Android SDK 管理器。');
  const url = `https://dl.google.com/android/repository/commandlinetools-${host}-${revision}_latest.zip`;
  const work = installAndroidCommandLineTools(root,javaHome,{url,...releases[host],version:'22.0'},fetch);
  pending.set(key,work);
  try {await work;} finally {pending.delete(key);}
}
