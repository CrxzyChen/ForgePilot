import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {resolveAndroidSdkVersions, type AndroidBuildResult, type AndroidSdkVersions, type AndroidTool} from '../contracts/android-build.ts';
import type {SourceHandoff} from '../contracts/source-handoff.ts';
import {StudioMobileBuildService} from '../workspace/studio-mobile-build-service.ts';
import type {StudioGameBuildService} from '../workspace/studio-game-build-service.ts';
import {androidBuildStatus, androidToolNames, saveAndroidTool} from '../workspace/android-build-tools.ts';
import {installMissingAndroidSdkPackages} from '../workspace/android-sdk-manager.ts';
import {androidConfigHash, saveAndroidSdkVersions} from '../workspace/android-sdk-settings.ts';
import {ensureAndroidSdkManager} from '../workspace/android-sdk-bootstrap.ts';
import {reviewAndroidSdkLicense} from './android-sdk-license.ts';
import {verifySourceHandoff} from '../workspace/source-handoff.ts';
import type {StudioCommandRegistry} from '../workspace/studio-command-registry.ts';

const execute = promisify(execFile);
type HostOptions = {projectRoot:string; desktop:StudioGameBuildService; registry:StudioCommandRegistry; frameworkRoot:string; userData:string; packageWorker:string};
export class AndroidBuildHost {
  readonly #options: HostOptions;
  #busy = false;
  #last: AndroidBuildResult | null = null;
  #lastConfig: string | null = null;
  constructor(options: HostOptions) { this.#options = options; }
  private get settings() { return join(this.#options.userData,'android','toolchain.json'); }
  status() {
    const status = androidBuildStatus(this.#options.projectRoot,this.#options.frameworkRoot,this.settings);
    return {...status,latest:status.configHash === this.#lastConfig ? this.#last : null};
  }
  private available() {
    if (this.#busy) throw Error('Android 组件下载或 APK 构建正在进行。');
  }
  private confirm(source:SourceHandoff) {
    if (!source) throw Error('缺少项目来源确认。');
    verifySourceHandoff(this.#options.projectRoot, source);
  }
  private checkConfig(expected:string|null) {
    this.#options.registry.lifetimeSignal.throwIfAborted();
    if (androidConfigHash(this.#options.projectRoot) !== expected)
      throw Error('Android 应用配置已更新，请重新检查后重试。');
  }
  configure(tool:AndroidTool,path:string) {
    this.available();
    saveAndroidTool(this.settings,tool,path);
  }
  saveVersions(versions:AndroidSdkVersions, expected:string|null, source:SourceHandoff) {
    this.available();
    this.confirm(source);
    this.checkConfig(expected);
    saveAndroidSdkVersions(this.#options.registry,this.status().app,versions,expected);
    return this.status();
  }
  private async ensurePackages(status:ReturnType<AndroidBuildHost['status']>) {
    if (status.tools.javaHome.missing.length) throw Error('JDK 缺少 '+status.tools.javaHome.missing.join('、'));
    if (status.sdkPackages.some(component => component.missing.length)) {
      const root = status.tools.androidSdk.path, jdk = status.tools.javaHome.path;
      await reviewAndroidSdkLicense(root,!status.sdkManagerAvailable,this.#options.registry.lifetimeSignal);
      this.checkConfig(status.configHash);
      if (!status.sdkManagerAvailable) await ensureAndroidSdkManager(root,jdk);
      this.checkConfig(status.configHash);
      await installMissingAndroidSdkPackages(root,jdk,
        resolveAndroidSdkVersions(status.app).compileSdk);
    }
  }
  async installPackages(source:SourceHandoff, expected:string|null) {
    this.available();
    this.confirm(source);
    this.checkConfig(expected);
    this.#busy = true;
    try {
      await this.ensurePackages(this.status());
      this.checkConfig(expected);
      return this.status();
    } finally { this.#busy = false; }
  }
  latest() { return this.status().latest; }
  async build(source:SourceHandoff, expectedConfigHash?:string|null) {
    this.available();
    this.confirm(source);
    if (expectedConfigHash !== undefined) this.checkConfig(expectedConfigHash);
    this.#busy = true;
    try {
      const status = this.status();
      const {tools,app,configHash} = status;
      if (tools.nativeBuildReceipt.missing.length) throw Error(androidToolNames.nativeBuildReceipt+' 缺少 '+tools.nativeBuildReceipt.missing.join('、'));
      await this.ensurePackages(status);
      this.checkConfig(configHash);
      const {desktop,projectRoot,packageWorker,userData} = this.#options;
      const mobile = new StudioMobileBuildService({desktop,projectRoot,nativeBuildReceipt:tools.nativeBuildReceipt.path});
      const prepared = await mobile.build('aarch64-linux-android',{source,clockPacing:app.clockPacing,startupRadiusMeters:app.startupRadiusMeters,textureDelivery:app.textureDelivery});
      this.checkConfig(configHash);
      const options = {androidSdk:tools.androidSdk.path,javaHome:tools.javaHome.path,androidApp:app,
        developmentKeystore:join(userData,'android','debug.keystore')};
      let output;
      try {
        output = await execute(process.execPath,[packageWorker,prepared.outputDirectory,JSON.stringify(options)],{
          env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}, windowsHide:true, timeout:15*60_000, maxBuffer:256*1024,
        });
      } catch(error) {
        const details = (error as {stderr?:string}).stderr?.trim() || (error as Error).message;
        throw Error(details + '；构建目录：' + prepared.outputDirectory);
      }
      const result: AndroidBuildResult = JSON.parse(output.stdout);
      const versions = resolveAndroidSdkVersions(app);
      if (result.buildId !== prepared.buildId || !/^[a-f0-9]{64}$/u.test(result.sha256) ||
          result.projectRevision !== prepared.projectRevision || result.applicationId !== app.applicationId ||
          result.sdkVersions?.compileSdk !== versions.compileSdk || result.sdkVersions?.targetSdk !== versions.targetSdk ||
          result.sdkVersions?.minSdk !== versions.minSdk ||
          result.artifact !== join(prepared.outputDirectory,'AI-Game-Development.apk')) throw Error('Android 打包回执不匹配。');
      this.#last = result;
      this.#lastConfig = configHash;
      return result;
    } finally { this.#busy = false; }
  }
}
