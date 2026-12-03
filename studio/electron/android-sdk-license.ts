import {createHash} from 'node:crypto';
import {appendFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {app, BrowserWindow, dialog, net, shell} from 'electron';
import {androidSdkLicenseSha1, hasAndroidSdkLicense} from '../workspace/android-sdk-manager.ts';

const repository = 'https://dl.google.com/android/repository/repository2-3.xml';
const officialToolsTerms = 'https://developer.android.com/studio#command-tools';

/** Display exactly the repository agreement whose digest the SDK records. */
async function packageTerms(signal: AbortSignal): Promise<string> {
  const response = await net.fetch(repository, {signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)])});
  if (!response.ok) throw Error('无法读取 Android 官方 SDK 许可，请检查网络后重试。');
  const xml = await response.text();
  const license = /<license\b[^>]*\bid="android-sdk-license"[^>]*>([\s\S]*?)<\/license>/u.exec(xml)?.[1];
  const entities: Record<string,string> = {amp:'&',apos:"'",quot:'"',lt:'<',gt:'>'};
  const terms = license?.replace(/&(amp|apos|quot|lt|gt|#\d+|#x[0-9a-f]+);/giu, (_match,key:string) =>
    key.startsWith('#x') ? String.fromCodePoint(parseInt(key.slice(2),16)) :
      key.startsWith('#') ? String.fromCodePoint(Number(key.slice(1))) : entities[key]);
  if (!terms || createHash('sha1').update(terms).digest('hex') !== androidSdkLicenseSha1)
    throw Error('Google 的 SDK 许可与本版 Studio 识别的版本不同，请在 Android SDK Manager 中查阅最新条款。');
  return terms;
}

export async function reviewAndroidSdkLicense(sdkRoot:string, needsManager:boolean, signal:AbortSignal) {
  const needsPackages = !hasAndroidSdkLicense(sdkRoot);
  if (!needsPackages && !needsManager) return;
  const terms = needsPackages ? await packageTerms(signal) : undefined;
  const buttons = ['取消','同意并下载'];
  const packageButton = terms ? buttons.push('阅读 SDK 组件许可') - 1 : -1;
  const toolsButton = needsManager ? buttons.push('阅读命令行工具许可') - 1 : -1;
  for (;;) {
    signal.throwIfAborted();
    const options: Electron.MessageBoxOptions = {
      type:'question', title:'Android SDK 许可', message:'接受 Google 的许可并下载所选组件？',
      detail:(terms ? 'SDK 组件采用 Android SDK License Agreement。\n' : '') +
        (needsManager ? '首次安装还将从 Google 下载 Android SDK Command-line Tools。\n' : '') + sdkRoot,
      buttons, defaultId:0, cancelId:0, noLink:true, signal,
    };
    const parent = BrowserWindow.getFocusedWindow();
    const {response} = await (parent ? dialog.showMessageBox(parent,options) : dialog.showMessageBox(options));
    signal.throwIfAborted();
    if (response === 0) throw Error('已取消 Android SDK 下载。');
    if (response === 1) break;
    if (response === packageButton && terms) {
      const folder = join(app.getPath('userData'),'android','agreements');
      mkdirSync(folder,{recursive:true});
      const path = join(folder,androidSdkLicenseSha1+'.txt');
      writeFileSync(path,terms,'utf8');
      const error = await shell.openPath(path);
      if (error) throw Error('无法打开 Android SDK 许可文本。'+error);
    }
    if (response === toolsButton) await shell.openExternal(officialToolsTerms);
  }
  if (terms && !hasAndroidSdkLicense(sdkRoot)) {
    const folder = join(sdkRoot,'licenses');
    mkdirSync(folder,{recursive:true});
    appendFileSync(join(folder,'android-sdk-license'),'\n'+androidSdkLicenseSha1+'\n','utf8');
  }
}
