/** Cold mobile packaging consumes the ordinary Studio compiler/resource closure.
 * It owns build provenance, never an alternate Runtime or native device state. */
import {createHash,randomBytes} from 'node:crypto';
import {closeSync,copyFileSync,lstatSync,mkdirSync,openSync,readFileSync,readSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {admitMobileIndex,mobileRelativePath,MOBILE_TARGETS,MOBILE_CONTENT_LIMITS,type MobileTarget,type MobileContentIndex} from '../contracts/mobile-package.ts';
import {startupMeshBounds} from './mobile-startup-bounds.ts';
import {androidStartupFile,validateStartupRadius,androidFixedStepClockFile,localFixedStepPacing,embeddedModelImages,type AndroidApp} from '../contracts/android-build.ts';
import {StudioGameBuildService} from './studio-game-build-service.ts';
import {selectGameBuildOutput} from './game-build-output.ts';
import type {SourceHandoff} from '../contracts/source-handoff.ts';
import {verifySourceHandoff} from './source-handoff.ts';

const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function file(root:string,path:string):string {
  mobileRelativePath(path);let current=root;
  if(lstatSync(root).isSymbolicLink())throw Error('MOBILE_CONTENT_LINK');
  for(const part of path.split('/')) {current=join(current,part);if(lstatSync(current).isSymbolicLink())throw Error('MOBILE_CONTENT_LINK');}
  const rel=relative(realpathSync(root),realpathSync(current));
  if(!rel||rel.startsWith('..')||isAbsolute(rel)||!statSync(current).isFile())throw Error('MOBILE_INVALID_PATH');return current;
}
export function admitMobileBinary(bytes:Buffer,target:MobileTarget):void {
  if(bytes.length<64)throw Error('MOBILE_BINARY_ABI');
  if(target==='aarch64-linux-android') {
    if(bytes.subarray(0,4).toString('hex')!=='7f454c46'||bytes[4]!==2||bytes[5]!==1||bytes.readUInt16LE(16)!==3||bytes.readUInt16LE(18)!==183)throw Error('MOBILE_BINARY_ABI');
  } else {
    if(bytes.readUInt32LE(0)!==0xfeedfacf||bytes.readUInt32LE(4)!==0x100000c||bytes.readUInt32LE(12)!==2)throw Error('MOBILE_BINARY_ABI');
    const count=bytes.readUInt32LE(16),size=bytes.readUInt32LE(20);if(count>256||size>1024*1024||size+32>bytes.length)throw Error('MOBILE_BINARY_ABI');
    let offset=32,platform:number|undefined;
    for(let n=0;n<count;n++) {
      if(offset+8>32+size)throw Error('MOBILE_BINARY_ABI');const command=bytes.readUInt32LE(offset),length=bytes.readUInt32LE(offset+4);
      if(length<8||offset+length>32+size)throw Error('MOBILE_BINARY_ABI');
      if(command===0x32) {if(length<24||platform!==undefined)throw Error('MOBILE_BINARY_ABI');platform=bytes.readUInt32LE(offset+8);}
      offset+=length;
    }
    if(platform!==(target==='aarch64-apple-ios-sim'?7:2))throw Error('MOBILE_BINARY_ABI');
  }
}

export const androidPlatformDirectory = 'platforms/android-arm64';
const androidTarget = 'aarch64-linux-android';
const sha256Pattern = /^[0-9a-f]{64}$/u;

function validSourceInventory(input:unknown):boolean {
  return !!input && typeof input==='object' && !Array.isArray(input) &&
    Object.keys(input).length>0 && Object.entries(input).every(([path,hash])=>
      path.length>0 && typeof hash==='string' && sha256Pattern.test(hash));
}

/** /1 names its original build machine's absolute file. /2 resolves a single
 * content-addressed Android library inside the installed platform directory. */
export function inspectMobileNativeBuild(path:string,target:MobileTarget) {
  const receiptPath=resolve(path);
  if(statSync(receiptPath).size>1024*1024)throw Error('MOBILE_BUILD_RECEIPT_CAPACITY');
  const receiptBytes=readFileSync(receiptPath);
  const receipt=JSON.parse(receiptBytes.toString('utf8'));
  let native=receipt;
  if(receipt?.version==='mobile-native-build/2') {
    if(target!==androidTarget || receipt.target!==target || !sha256Pattern.test(receipt.binarySha256) ||
      receipt.binary!==`player-${receipt.binarySha256}.so` || !sha256Pattern.test(receipt.originReceiptSha256) ||
      receipt.buildProfile!=='release' || !validSourceInventory(receipt.source) || !validSourceInventory(receipt.hostSource) ||
      !receipt.tools || typeof receipt.tools!=='object' || Array.isArray(receipt.tools) || !Object.keys(receipt.tools).length ||
      lstatSync(receiptPath).isSymbolicLink())throw Error('MOBILE_ANDROID_PLATFORM_RECEIPT');
    native={...receipt,version:'mobile-native-build/1',binary:file(dirname(receiptPath),receipt.binary)};
  }
  if(!native || native.version!=='mobile-native-build/1'||!native.hostSource||!native.tools||native.status!=='PASS_BUILD_ONLY'||native.exit!==0||native.sourcesUnchanged!==true||native.target!==target||typeof native.binary!=='string'||!isAbsolute(native.binary)||!native.source||typeof native.source!=='object')throw Error('MOBILE_BUILD_RECEIPT');
  const info=statSync(native.binary);
  if(!info.isFile())throw Error('MOBILE_INVALID_PATH');
  if(info.size>1024*1024*1024)throw Error('MOBILE_BINARY_CAPACITY');
  if(target===androidTarget) {
    const header=Buffer.alloc(64);
    const fd=openSync(native.binary,'r');
    try {admitMobileBinary(header.subarray(0,readSync(fd,header,0,header.length,0)),target);}
    finally {closeSync(fd);}
  }
  return {native,receipt,receiptBytes};
}

export function readMobileNativeBuild(path:string,target:MobileTarget) {
  const result=inspectMobileNativeBuild(path,target);
  const {native}=result;
  const binary=readFileSync(native.binary);
  if(sha(binary)!==native.binarySha256)throw Error('MOBILE_BINARY_CHANGED');
  admitMobileBinary(binary,target);
  return {...result,binary};
}
export class StudioMobileBuildService {
  readonly #options:{projectRoot:string;desktop:StudioGameBuildService;nativeBuildReceipt:string};
  constructor(options:{projectRoot:string;desktop:StudioGameBuildService;nativeBuildReceipt:string}) {this.#options=options;}
  async build(target:MobileTarget, options:{developmentControl?:boolean; source?:SourceHandoff; clockPacing?:AndroidApp['clockPacing']; startupRadiusMeters?:number; textureDelivery?:AndroidApp['textureDelivery']}={}) {
    if(!MOBILE_TARGETS.includes(target))throw Error('MOBILE_TARGET_UNSUPPORTED');
    if(options.textureDelivery!==undefined && (target!==androidTarget || options.textureDelivery!==embeddedModelImages))
      throw Error('MOBILE_TEXTURE_DELIVERY_UNSUPPORTED');
    if(options.clockPacing!==undefined && (target!==androidTarget || options.clockPacing!==localFixedStepPacing))throw Error('MOBILE_CLOCK_PACING_UNSUPPORTED');
    if(options.startupRadiusMeters!==undefined) {if(target!==androidTarget)throw Error('MOBILE_STARTUP_TARGET');validateStartupRadius(options.startupRadiusMeters);}
    const {native,binary,receiptBytes}=readMobileNativeBuild(this.#options.nativeBuildReceipt,target);
    verifySourceHandoff(this.#options.projectRoot,options.source);
    const desktop=await this.#options.desktop.build('development',options.source,options.textureDelivery);
    const root=resolve(desktop.outputDirectory),game=JSON.parse(readFileSync(file(root,'game/player-package.json'),'utf8'));
    if(game.runtime?.native?.network)throw Error('MOBILE_NETWORK_UNSUPPORTED');
    if(game.runtime?.native?.program?.behaviors && game.runtime.native.program.behaviors.version!=='native-object-behavior/1')throw Error('MOBILE_BEHAVIOR_LIFECYCLE_UNSUPPORTED');
    if(game.runtime?.native?.program?.game_pause)throw Error('MOBILE_GAME_PAUSE_UNSUPPORTED');
    if(game.runtime?.native?.program?.game_flow)throw Error('MOBILE_GAME_FLOW_UNSUPPORTED');
    const selected=Object.entries(desktop.files).filter(([path])=>path.startsWith('game/'));
    if(options.textureDelivery===embeddedModelImages && (game.texturePreparation!==undefined || selected.some(([path])=>path.startsWith('game/.aigame-textures/'))))
      throw Error('MOBILE_TEXTURE_DELIVERY_MISMATCH');
    if(target===androidTarget && selected.some(([path])=>[androidFixedStepClockFile,androidStartupFile].includes(path.split('/')[1].toLowerCase())))throw Error('MOBILE_RESERVED_HOST_PATH');
    if(!selected.some(([p])=>p==='game/player-package.json'))throw Error('MOBILE_CONTENT_MISSING');
    if(selected.length+2>MOBILE_CONTENT_LIMITS.files)throw Error('MOBILE_PACKAGE_CAPACITY');
    const index:MobileContentIndex={version:'mobile-content-index/1',files:[]};
    for(const [path,expected] of selected) {
      const source=file(root,path);if(statSync(source).size>MOBILE_CONTENT_LIMITS.fileBytes)throw Error('MOBILE_PACKAGE_CAPACITY');
      const data=readFileSync(source);if(sha(data)!==expected)throw Error('MOBILE_CONTENT_CHANGED');
      index.files.push({path:path.slice(5),bytes:data.length,sha256:expected});
    }
    // Include notices in the immutable content closure delivered to both native packages.
    for(const notice of ['NOTO-SANS-SC-OFL.txt','THIRD-PARTY-NOTICES.txt']) {
      const data=readFileSync(file(root,notice));if(sha(data)!==desktop.files[notice])throw Error('MOBILE_CONTENT_CHANGED');
      index.files.push({path:notice,bytes:data.length,sha256:sha(data)});
    }
    const hostFiles=new Map<string,Buffer>();
    if(options.startupRadiusMeters!==undefined) {
      if(game.runtime.native.rendering_features?.tier!=='mobile3d')throw Error('MOBILE_STARTUP_REQUIRES_3D');
      const bounds:Record<string,number[][]>={};
      const models:Record<string,{far:number|null;projected:boolean;shadow:boolean}>={};
      for(const [path] of selected) if(path.toLowerCase().endsWith('.glb')) {
        const limits={far:0,projected:false,shadow:false};
        const key=path.slice(5);
        bounds[key]=startupMeshBounds(readFileSync(file(root,path)),limits);
        models[key]={...limits,far:Number.isFinite(limits.far)?limits.far:null};
      }
      if(!Object.keys(bounds).length)throw Error('MOBILE_STARTUP_MESHES_MISSING');
      hostFiles.set(androidStartupFile,Buffer.from(JSON.stringify({version:'mobile-startup-region/1',radiusMeters:options.startupRadiusMeters,bounds})));
      if(options.textureDelivery===embeddedModelImages)hostFiles.set('mesh-residency.json',Buffer.from(JSON.stringify({version:'mobile-mesh-residency/1',models})));
    }
    if(options.developmentControl)hostFiles.set('development-host.json',Buffer.from(JSON.stringify({version:'mobile-development-host/1',transport:'private-files',owner:`preview:mobile-${randomBytes(16).toString('hex')}`})));
    if(options.clockPacing)hostFiles.set(androidFixedStepClockFile,Buffer.from(JSON.stringify({version:'mobile-fixed-step-clock/1',pacing:options.clockPacing})));
    for(const [path,bytes] of hostFiles)index.files.push({path,bytes:bytes.length,sha256:sha(bytes)});
    // The legacy closure remains valid up to 512 MiB. Keep its prepared pixels
    // when exporting larger Android games to a player admitting the extended index.
    if(target===androidTarget && index.files.reduce((sum,row)=>sum+row.bytes,0)>MOBILE_CONTENT_LIMITS.packageBytes) {
      if(!Array.isArray(native.contentIndexVersions) || !native.contentIndexVersions.includes(2))throw Error('MOBILE_EXTENDED_INDEX_PLAYER_REQUIRED');
      index.version='mobile-content-index/2';
    }
    admitMobileIndex(index);
    const buildId=`mobile-${randomBytes(12).toString('hex')}`;
    const output=selectGameBuildOutput(this.#options.projectRoot,join(this.#options.projectRoot,'out','mobile',target,buildId));
    try {
      for(const row of index.files) {
        const generated=hostFiles.get(row.path);
        if(generated) {writeFileSync(join(output.bundle,'game',row.path),generated,{flag:'wx'});continue;}
        const path=row.path==='NOTO-SANS-SC-OFL.txt'||row.path==='THIRD-PARTY-NOTICES.txt'?row.path:`game/${row.path}`;
        const destination=join(output.bundle,'game',row.path);mkdirSync(dirname(destination),{recursive:true});copyFileSync(file(root,path),destination);
        if(sha(readFileSync(destination))!==row.sha256)throw Error('MOBILE_CONTENT_CHANGED');
      }
      const binaryName=target==='aarch64-linux-android'?'libaigame_mobile.so':'ai-game-player';
      writeFileSync(join(output.bundle,binaryName),binary,{flag:'wx'});
      writeFileSync(join(output.bundle,'content-index.json'),JSON.stringify(index),{flag:'wx'});
      const report={version:'mobile-player-package/1',status:'PREPARED_NOT_RUN',buildId,target,outputDirectory:output.bundle,
        developmentControl:!!options.developmentControl,...(options.startupRadiusMeters!==undefined && {startupRadiusMeters:options.startupRadiusMeters}),...(options.clockPacing && {clockPacing:options.clockPacing}),binary:binaryName,binarySha256:native.binarySha256,nativeBuildReceiptSha256:sha(receiptBytes),nativeSourceSha256:sha(Buffer.from(JSON.stringify(native.source))),nativeHostSourceSha256:sha(Buffer.from(JSON.stringify(native.hostSource))),tools:native.tools,
        ...(options.textureDelivery && {textureDelivery:options.textureDelivery}),
        studioBuildId:desktop.buildId,projectRevision:desktop.projectRevision,contentIndexSha256:sha(Buffer.from(JSON.stringify(index))),
        ordinary:'NOT_RUN',performance:'NOT_QUALIFIED',devices:'NOT_QUALIFIED',signing:'NOT_SIGNED',distribution:'NOT_QUALIFIED'};
      writeFileSync(join(output.bundle,'MOBILE-PACKAGE.json'),JSON.stringify(report,null,2),{flag:'wx'});return report;
    } catch(error) {output.retire(false);throw error;}
  }
}
