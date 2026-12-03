import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {androidPlatformDirectory,readMobileNativeBuild} from '../studio/workspace/studio-mobile-build-service.ts';

const target='aarch64-linux-android';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Publish the immutable library before switching the discovery receipt. An
 * in-flight export can finish using the library named by its previous receipt. */
export function installAndroidPlayerPlatform(sourceReceipt,destination) {
  const {receipt,native,receiptBytes,binary}=readMobileNativeBuild(sourceReceipt,target);
  if(receipt.buildProfile!=='release')throw Error('MOBILE_ANDROID_PLATFORM_RELEASE_REQUIRED');
  const directory=resolve(destination);
  const path=join(directory,'native-build.json');
  const metadata={
    version:'mobile-native-build/2',target,buildProfile:'release',status:native.status,
    exit:native.exit,sourcesUnchanged:native.sourcesUnchanged,
    binary:`player-${native.binarySha256}.so`,binarySha256:native.binarySha256,
    originReceiptSha256:receipt.version==='mobile-native-build/2'?receipt.originReceiptSha256:digest(receiptBytes),
    source:native.source,hostSource:native.hostSource,tools:native.tools,
    ...(native.contentIndexVersions && {contentIndexVersions:native.contentIndexVersions}),
  };
  mkdirSync(directory,{recursive:true});
  if(lstatSync(directory).isSymbolicLink())throw Error('MOBILE_CONTENT_LINK');
  const stage=mkdtempSync(join(directory,'.platform-'));
  try {
    const stageReceipt=join(stage,'native-build.json');
    const stageLibrary=join(stage,metadata.binary);
    writeFileSync(stageLibrary,binary,{flag:'wx'});
    writeFileSync(stageReceipt,JSON.stringify(metadata)+'\n',{flag:'wx'});
    readMobileNativeBuild(stageReceipt,target);
    const library=join(directory,metadata.binary);
    const existing=lstatSync(library,{throwIfNoEntry:false});
    if(existing) {
      if(!existing.isFile() || existing.size!==binary.length || digest(readFileSync(library))!==metadata.binarySha256)
        throw Error('MOBILE_BINARY_CHANGED');
    } else {
      renameSync(stageLibrary,library);
    }
    renameSync(stageReceipt,path);
    return {nativeBuildReceipt:path,binary:library,binarySha256:metadata.binarySha256,originReceiptSha256:metadata.originReceiptSha256};
  } finally {rmSync(stage,{recursive:true,force:true});}
}

export function includeInstalledAndroidPlatform(frameworkRoot,installedFrameworkRoot) {
  const directory=join(frameworkRoot,androidPlatformDirectory);
  const info=lstatSync(directory,{throwIfNoEntry:false});
  if(!info)return null;
  if(!info.isDirectory())throw Error('MOBILE_INVALID_PATH');
  return installAndroidPlayerPlatform(join(directory,'native-build.json'),join(installedFrameworkRoot,androidPlatformDirectory));
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {values}=parseArgs({options:{'native-build':{type:'string'},output:{type:'string'}}});
  if(!values['native-build'])throw Error('Missing --native-build');
  const frameworkRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
  console.log(JSON.stringify(installAndroidPlayerPlatform(values['native-build'],values.output??join(frameworkRoot,androidPlatformDirectory))));
}
