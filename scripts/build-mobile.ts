/** Explicit developer entry to the same Studio compiler/build service. */
import {parseArgs} from 'node:util';
import {existsSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readAndroidApp} from '../studio/workspace/android-build-tools.ts';
import {StudioGameBuildService} from '../studio/workspace/studio-game-build-service.ts';
import {androidPlatformDirectory,StudioMobileBuildService} from '../studio/workspace/studio-mobile-build-service.ts';
import type {MobileTarget} from '../studio/contracts/mobile-package.ts';
import {packageMobile} from '../packaging/mobile/package.mjs';
const {values}=parseArgs({options:{project:{type:'string'},runtime:{type:'string'},font:{type:'string'},target:{type:'string'},'native-build':{type:'string'},'android-sdk':{type:'string'},'java-home':{type:'string'},'host-control':{type:'boolean'},'application-id':{type:'string'},label:{type:'string'},orientation:{type:'string'},'development-keystore':{type:'string'}}});
for(const key of ['project','runtime','font','target'] as const)if(!values[key])throw Error(`Missing --${key}`);
const defaultAndroidReceipt=resolve(dirname(fileURLToPath(import.meta.url)),'..',androidPlatformDirectory,'native-build.json');
const receipt=values['native-build']??(values.target==='aarch64-linux-android'?defaultAndroidReceipt:undefined);
if(!receipt)throw Error('Missing --native-build');
const desktop=new StudioGameBuildService({projectRoot:resolve(values.project!),runtimeExecutablePath:resolve(values.runtime!),uiFontPath:resolve(values.font!),engineVersion:JSON.parse(readFileSync('package.json','utf8')).version});
const service=new StudioMobileBuildService({projectRoot:resolve(values.project!),desktop,nativeBuildReceipt:resolve(receipt)});
const projectConfig=values.target==='aarch64-linux-android' && existsSync(join(values.project!,'build/android.development.json'))
  ?readAndroidApp(resolve(values.project!)):undefined;
const androidApp=values['application-id']!==undefined||values.label!==undefined||values.orientation!==undefined
  ?{...projectConfig,applicationId:values['application-id']??projectConfig?.applicationId,label:values.label??projectConfig?.label,orientation:values.orientation??projectConfig?.orientation??'unspecified'}:projectConfig;
const prepared=await service.build(values.target as MobileTarget,{developmentControl:values['host-control']===true,clockPacing:androidApp?.clockPacing,startupRadiusMeters:androidApp?.startupRadiusMeters,textureDelivery:androidApp?.textureDelivery});
console.log(JSON.stringify(packageMobile(prepared.outputDirectory,{androidSdk:values['android-sdk'],javaHome:values['java-home'],androidApp,developmentKeystore:values['development-keystore']})));
