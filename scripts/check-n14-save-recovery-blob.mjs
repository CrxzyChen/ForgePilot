// Root-only: observe actual partial /2 blob bytes, then stop the ordinary preview owner.
// The spawn wrapper calls the original implementation unchanged. No native write delay/hook.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,fstatSync,lstatSync,mkdirSync,openSync,closeSync,readSync,readFileSync,readdirSync,statSync,watch,writeFileSync} from 'node:fs';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {performance} from 'node:perf_hooks';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';

const {values:a}=parseArgs({options:{config:{type:'string'}},allowPositionals:false});
assert(a.config);const configPath=resolve(a.config),c=JSON.parse(readFileSync(configPath,'utf8'));
assert.equal(c.version,'c11-real-blob-cancel-config/2');
const R=resolve(fileURLToPath(new URL('..',import.meta.url))),out=resolve(c.output),original=resolve(c.project);
const exe=resolve(c.executable),bindingPath=resolve(c.projectBinding),font=resolve(c.font);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const pin=p=>({path:resolve(p),sha256:sha(p),bytes:statSync(p).size});
const put=(name,data)=>writeFileSync(join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const configBefore=pin(configPath);
assert.equal(sha(exe),c.executableSha256);assert.equal(sha(bindingPath),c.projectBindingSha256);
assert(!existsSync(out));mkdirSync(out,{recursive:true});
const fixture=JSON.parse(readFileSync(bindingPath,'utf8'));assert.equal(resolve(fixture.root),original);
const project=join(out,'project'),temp=join(out,'temp');mkdirSync(project);mkdirSync(temp);
function sourcePath(base,p){
  assert(typeof p==='string'&&p&&!/[\\:\x00-\x1f]/u.test(p));
  assert(p.split('/').every(x=>x&&x!=='.'&&x!=='..'));
  const target=resolve(base,p),rel=relative(base,target);assert(rel&&!isAbsolute(rel)&&!rel.startsWith('..'+sep));
  let walk=base;for(const part of p.split('/')){walk=join(walk,part);if(existsSync(walk))assert(!lstatSync(walk).isSymbolicLink());}
  return target;
}
const keys=Object.keys(fixture.sources);assert(keys.length>0&&keys.length<=4096);
let copiedBytes=0;
for(const p of keys){const from=sourcePath(original,p),to=sourcePath(project,p);assert(lstatSync(from).isFile());
  assert((copiedBytes+=statSync(from).size)<=1024*1024*1024);assert.equal(sha(from),fixture.sources[p],p);
  mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);assert.equal(sha(to),fixture.sources[p],p);}
// Process-local temp selection gives the existing owner a private, attributable temp parent.
process.env.TEMP=temp;process.env.TMP=temp;process.env.TMPDIR=temp;
for(const k of ['AI_GAME_RESTORE_PROFILE','AI_GAME_PLAYER_RENDER_TIMELINE','AI_GAME_PLAYER_WORKER_PROFILE','AI_GAME_PLAYER_GPU_PROFILE','AIGAME_NATIVE_INPUT_REPLAY','C09_RESOURCE_DIAGNOSTIC'])delete process.env[k];
put('method.json',{version:'c11-real-blob-cancel/2',config:configBefore,runner:pin(fileURLToPath(import.meta.url)),
  projectBinding:pin(bindingPath),original,project,sourceFiles:keys.length,copiedBytes,sources:fixture.sources,
  executable:pin(exe),font:pin(font),temp,observer:'Transparent real-spawn tracing plus owned recursive fs.watch. No child replacement, no artificial native wait, no timer-selected success.',
  trigger:'Complete valid AIGBAS02 header, with both same-handle fstats proving 16 <= bytes < 16 + width*height*4. Close the read handle, then immediately call owner.stop.',
  interruptionProof:'Before the production child-close handler can retire scratch, synchronously verify the same blob still has its original header and remains incomplete, pending exists, and the unchanged package has no texturePreparation selection.',
  bounds:{watchEvents:65536,uniqueBlobs:4096,ownerDeadlineMs:185000,textureProductionDeadlineMs:120000},
  qualification:'Functional cancellation only; watcher/hashing/copying overhead is not performance measurement. Missing partial-write evidence stays NOT_CAPTURED. No game window is permitted.'});

const started=performance.now(),at=()=>performance.now()-started;
let service,watcher,observedChild,prepare,partial,stopPromise,stopReason,stopAtMs,stopSettledMs,startOutcome;
let observerError=null,windowAttempted=false,events=0,statReads=0,overflow=false,closeObservation=null;
const blobs=new Map(),nativeEvents=[],readErrors=[];
const originalSpawn=childProcess.spawn;
function requestStop(reason){
  if(stopPromise)return;
  stopReason=reason;stopAtMs=at();
  stopPromise=service.execute('player.preview.stop',{}).then(v=>({ok:true,state:v}),e=>({ok:false,error:String(e),code:e?.code})).finally(()=>{stopSettledMs=at();});
  watcher?.close();
}
function inspect(file,kind){
  if(partial||stopPromise)return;
  const name=String(file??'').replaceAll('\\','/');
  if(!name.startsWith(prepare.pendingName+'/'))return;
  const leaf=name.slice(prepare.pendingName.length+1);if(!/^[a-f0-9]{64}\.bin$/u.test(leaf))return;
  if(!blobs.has(leaf)&&blobs.size>=4096){overflow=true;requestStop('OBSERVER_BLOB_LIMIT');return;}
  let fd;
  try{
    const path=join(prepare.scratch,prepare.pendingName,leaf);
    fd=openSync(path,'r');const s=fstatSync(fd);statReads++;
    const row=blobs.get(leaf)??{file:leaf,firstBytes:s.size,maxBytes:0,observations:0};
    row.maxBytes=Math.max(row.maxBytes,s.size);row.observations++;blobs.set(leaf,row);
    if(!s.isFile()||s.size<16||s.size>16+4096*4096*4)return;
    const header=Buffer.alloc(16);if(readSync(fd,header,0,16,0)!==16)return;
    if(header.subarray(0,8).toString('ascii')!=='AIGBAS02')return;
    const width=header.readUInt32LE(8),height=header.readUInt32LE(12);
    if(!width||!height||width>4096||height>4096)return;
    const expectedBytes=16+width*height*4;
    const latest=fstatSync(fd);statReads++;
    if(!(s.size>=16&&s.size<expectedBytes&&latest.isFile()&&latest.size>=s.size&&latest.size<expectedBytes))return;
    // No artifact I/O between the second partial-size observation and owner cancellation.
    partial={path,blobSha256:leaf.slice(0,-4),kind:'base',format:'AIGBAS02',headerHex:header.toString('hex'),width,height,
      firstObservedBytes:s.size,bytesAtCancelDecision:latest.size,expectedBytes,observedAtMs:at(),watchEvent:kind,
      fileBirthtimeMs:latest.birthtimeMs,fileMtimeMs:latest.mtimeMs,fileDevice:latest.dev,fileInode:latest.ino,pid:observedChild.pid,
      sameHandleTwoStats:true,headerOnlyAtDecision:latest.size===16};
    closeSync(fd);fd=undefined;
    requestStop('REAL_PARTIAL_BASE_BLOB_OBSERVED');
  }catch(e){
    if(['ENOENT','EBUSY','EACCES','EPERM'].includes(e?.code)){if(readErrors.length<16)readErrors.push({code:e.code,atMs:at()});}
    else{observerError=String(e);requestStop('OBSERVER_READ_ERROR');}
  }finally{if(fd!==undefined)closeSync(fd);}
}
// Runs synchronously as our first child-close listener, before production's listener
// rejects its promise and NativePreviewService starts retiring the scratch directory.
function inspectClosedPreparation(code,signal){
  const row={atMs:at(),pid:observedChild.pid,code,signal,partialWasObserved:!!partial,
    pendingExists:false,blobExists:false,packageExists:false,selectionAbsent:false,packageUnchanged:false,
    blobStillIncomplete:false,sameBlobIdentity:false,headerUnchanged:false,errors:[]};
  let fd;
  try{
    const pending=join(prepare.scratch,prepare.pendingName);
    row.pendingExists=existsSync(pending)&&lstatSync(pending).isDirectory()&&!lstatSync(pending).isSymbolicLink();
    if(partial&&existsSync(partial.path)){
      row.blobExists=true;fd=openSync(partial.path,'r');const s=fstatSync(fd);const header=Buffer.alloc(16);
      row.blobBytes=s.size;row.blobExpectedBytes=partial.expectedBytes;row.blobHeaderBytes=readSync(fd,header,0,16,0);
      row.blobHeaderHex=header.toString('hex');row.sameBlobIdentity=s.dev===partial.fileDevice&&s.ino===partial.fileInode;
      row.headerUnchanged=row.blobHeaderBytes===16&&row.blobHeaderHex===partial.headerHex;
      row.blobStillIncomplete=s.isFile()&&s.size>=partial.bytesAtCancelDecision&&s.size<partial.expectedBytes;
      closeSync(fd);fd=undefined;
    }
    if(existsSync(prepare.packagePath)){
      row.packageExists=true;const size=statSync(prepare.packagePath).size;
      assert(size>0&&size<=64*1024*1024,'Bound package read at child close.');
      const bytes=readFileSync(prepare.packagePath),payload=JSON.parse(bytes.toString('utf8'));
      row.packageBytes=bytes.length;row.packageSha256=createHash('sha256').update(bytes).digest('hex');
      row.selectionAbsent=!Object.hasOwn(payload,'texturePreparation');
      row.packageUnchanged=row.packageSha256===prepare.rawPackage.sha256;
    }
  }catch(e){row.errors.push(String(e));}
  finally{if(fd!==undefined)closeSync(fd);}
  closeObservation=row;
  try{put('close-observation.json',row);}catch(e){observerError??='Close evidence: '+String(e);}
}
childProcess.spawn=function(executable,args,options){
  if(resolve(String(executable))!==exe)return originalSpawn.call(this,executable,args,options);
  if(args?.[0]!=='--prepare-model-textures'){
    windowAttempted=true;nativeEvents.push({event:'forbidden-native-launch',atMs:at(),args});
    throw Error('BLOB_CANCEL_HARNESS_FORBIDS_GAME_OR_GPU_LAUNCH');
  }
  assert(!observedChild,'Exactly one texture preparation child.');assert.equal(args.length,2);
  const packagePath=resolve(args[1]),scratch=dirname(packagePath);
  assert.equal(dirname(scratch),temp);assert(basename(scratch).startsWith('aigame-native-preview-'));
  // Preserve and check the real compiler output before spawning the native writer.
  copyFileSync(packagePath,join(out,'package-before.json'));
  const raw=JSON.parse(readFileSync(join(out,'package-before.json'),'utf8'));
  assert(!Object.hasOwn(raw,'texturePreparation'));assert.equal(raw.sdkVersion,'game-sdk/2');
  assert.equal(raw.runtime.native.version,'native-player/16');
  const rawPackage=pin(join(out,'package-before.json'));
  const child=originalSpawn.call(this,executable,args,options);observedChild=child;
  prepare={packagePath,scratch,pid:child.pid,pendingName:'.aigame-textures.pending-'+child.pid,spawnAtMs:at(),rawPackage};
  nativeEvents.push({event:'spawn-return',atMs:at(),pid:child.pid,executable,args,cwd:options.cwd});
  // Attach before production's close handler. Missing write evidence terminates the owner
  // before it can launch a game, and is reported as NOT_CAPTURED, never as cancellation coverage.
  child.once('close',(code,signal)=>{nativeEvents.push({event:'close',atMs:at(),pid:child.pid,code,signal});
    inspectClosedPreparation(code,signal);
    if(!stopPromise)requestStop('PREPARATION_FINISHED_WITHOUT_PARTIAL_WRITE_CAPTURE');});
  child.once('error',error=>{nativeEvents.push({event:'error',atMs:at(),message:String(error)});});
  try{
    watcher=watch(scratch,{recursive:true},(event,file)=>{
      if(++events>65536){overflow=true;requestStop('OBSERVER_EVENT_LIMIT');return;}inspect(file,event);
    });
    watcher.on('error',e=>{observerError=String(e);requestStop('OBSERVER_WATCH_ERROR');});
  }catch(e){
    // Always return the real spawned child so production installs its close/abort
    // handlers. Only then request stop; never strand a child by throwing here.
    observerError=String(e);queueMicrotask(()=>requestStop('OBSERVER_WATCH_ERROR'));
  }
  return child;
};
syncBuiltinESMExports();
let deadline;
try{
  service=new NativePreviewService({projectRoot:project,executable:exe,uiFontPath:font});
  deadline=setTimeout(()=>requestStop('OWNER_DEADLINE_WITHOUT_CAPTURE'),185000);
  startOutcome=await service.execute('player.preview.start',{quality:'high'}).then(state=>({ok:true,state}),e=>({ok:false,error:String(e),code:e?.code}));
  if(!stopPromise)requestStop('START_SETTLED_WITHOUT_PARTIAL_WRITE_CAPTURE');
  await stopPromise;
}catch(e){observerError??=String(e);if(service){requestStop('HARNESS_EXCEPTION');await stopPromise;}}
finally{
  clearTimeout(deadline);watcher?.close();
  if(service)await service.dispose().catch(e=>{observerError??='Dispose: '+String(e);});
  childProcess.spawn=originalSpawn;syncBuiltinESMExports();
}
const stop=stopPromise?await stopPromise:null,finalState=service?.snapshot(),close=nativeEvents.find(x=>x.event==='close');
const sourceMismatches=[];for(const p of keys){if(sha(sourcePath(original,p))!==fixture.sources[p]||sha(sourcePath(project,p))!==fixture.sources[p])sourceMismatches.push(p);}
const checks={realTextureChildObserved:!!prepare,realPartialBaseWriteObserved:!!partial,
  partialSmallerThanEncodedPayload:!!partial&&partial.sameHandleTwoStats&&partial.firstObservedBytes>=16&&partial.firstObservedBytes<partial.expectedBytes&&partial.bytesAtCancelDecision>=partial.firstObservedBytes&&partial.bytesAtCancelDecision<partial.expectedBytes,
  ownerStopImmediatelyRequestedForPartial:stopReason==='REAL_PARTIAL_BASE_BLOB_OBSERVED',
  startRejectedForCancellation:startOutcome?.ok===false&&startOutcome.code==='NATIVE_PREVIEW_CANCELLED',
  nativeCloseObserved:!!close,closeFollowedCancellation:!!close&&close.atMs>=stopAtMs,
  incompleteSameBlobAtChildClose:!!closeObservation&&closeObservation.errors.length===0&&closeObservation.blobStillIncomplete&&closeObservation.sameBlobIdentity&&closeObservation.headerUnchanged,
  unpublishedPendingAtChildClose:!!closeObservation&&closeObservation.pendingExists,
  packageSelectionAbsentAtChildClose:!!closeObservation&&closeObservation.packageExists&&closeObservation.selectionAbsent&&closeObservation.packageUnchanged,
  noGameOrGPUProcessRequested:!windowAttempted,
  ownerStoppedAndRetired:stop?.ok===true&&finalState.status==='stopped'&&finalState.processRetired&&finalState.error===null&&finalState.forced===false,
  ownedScratchDeleted:!!prepare&&!existsSync(prepare.scratch),privateTempEmpty:readdirSync(temp).length===0,
  originalAndCopiedSourcesUnchanged:sourceMismatches.length===0,observerWithinBounds:!overflow&&!observerError,
  configUnchanged:sha(configPath)===configBefore.sha256};
const captured=!!partial,passed=Object.values(checks).filter(Boolean).length,failed=Object.values(checks).filter(x=>!x).length;
const status=failed===0?'PASS_REAL_PARTIAL_BLOB_CANCEL_SCOPED':
  observerError||overflow||sourceMismatches.length||!checks.configUnchanged||!checks.ownerStoppedAndRetired?'FAIL':
    captured?'NOT_CAPTURED_ACTUAL_INTERRUPTION':'NOT_CAPTURED_PARTIAL_BLOB_WRITE';
put('result.json',{version:'c11-real-blob-cancel-result/2',status,checks,passed,failed,prepare,partial,closeObservation,stopReason,stopAtMs,stopSettledMs,
  cancellationSettlementMs:stopSettledMs===undefined?null:stopSettledMs-stopAtMs,startOutcome,stop,finalState,nativeEvents,
  watch:{events,statReads,uniqueBlobs:blobs.size,files:[...blobs.values()],readErrors,overflow},observerError,sourceMismatches,
  selectedDeliveryVersion:'native-texture-delivery/2',algorithm:'rgba8-image0.25.8-mip-f32/1',
  limits:['This is actual CPU/native texture preparation plus owner cancellation, not a game/GPU run or performance measurement.',
    'Only a validated incomplete base blob at both the cancellation request and child close establishes actual interruption. It does not measure exact kernel write instruction position.',
    'Selection is absent in the preserved pre-preparation package; the entire unpublished scratch is retired. No immutable library blob publication is involved.',
    'No retries. Missing partial observation remains NOT_CAPTURED even if stop and cleanup succeed.']});
console.log(JSON.stringify({out,status,passed,failed,partialBytes:partial?.bytesAtCancelDecision}));
process.exitCode=status==='PASS_REAL_PARTIAL_BLOB_CANCEL_SCOPED'?0:1;
