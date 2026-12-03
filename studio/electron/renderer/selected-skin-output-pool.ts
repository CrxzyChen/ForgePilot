import {ControllerGpuCandidate,ControllerGpuCandidateError,type ControllerGpuCandidateResult} from './controller-gpu-candidate.ts';
import { WebGlSkinner, type OwnedSkinOutputArena } from './webgl-animation-skinner.ts';
import { selectedPaletteByteKey } from './selected-palette-byte-key.ts';
import {validateSkinOutputSegment} from './skin-output-numeric-kernel.ts';
import {SkinOutputCertificate} from './skin-output-certificate.ts';
import type { NativeControllerMorphGpuInput } from '../../contracts/native-controller-morph-gpu.ts';
import { isOwnedNativeControllerMorphGpuInput } from '../../animation/native-controller-morph-gpu.ts';
import {admitSelectedSkinPalette,type OwnedSelectedSkinPalette} from './selected-skin-palette-admission.ts';

type Bounds = { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
type Input = { owner: object; bytes: Uint8Array; bones: number; rows: number; kernel: WebGlSkinner;
  morph?: NativeControllerMorphGpuInput; morphSignature?: string };
type OutputArena = {storage:OwnedSkinOutputArena;rows:number};
type Row = { input: Input; key: string; buffer: WebGLBuffer; bytes: number; bounds: Bounds; leases: number;arena?:OutputArena;offset?:number };
export type SelectedSkinRequest = {owner:object;vertices:Uint8Array;boneCount:number;palette:Uint8Array|OwnedSelectedSkinPalette;
  morph?: { input: NativeControllerMorphGpuInput; weights: readonly [number,number] } };
type PendingRow = { plan: InputPlan; key:string; palette:Uint8Array; bytes:number; buffer?:WebGLBuffer; recycled?:boolean;
  min:[number,number,number];max:[number,number,number];row?:Row; morphWeights?: readonly [number,number];offset?:number };
type InputPlan = { owner:object;bytes:Uint8Array;bones:number;count:number;input?:Input;pending:Map<string,PendingRow>;fresh:boolean;
  morph?: NativeControllerMorphGpuInput; morphSignature?: string };
const inputCpuBytes = (input: Pick<Input,'bytes'|'morph'>) => input.bytes.byteLength*2+(input.morph?.deltas.byteLength ?? 0)*2;
const morphSignatures = new WeakMap<NativeControllerMorphGpuInput,string>();
function morphSignature(input: NativeControllerMorphGpuInput, count: number) {
  if (!(input.deltas instanceof Float32Array) || input.deltas.length !== count*24 || count < 1 || count > 1536)
    throw Error('SELECTED_SKIN_MORPH_INPUT_INVALID');
  const cached=morphSignatures.get(input);if(cached!==undefined)return cached;
  if (!(input.deltas instanceof Float32Array) || input.deltas.length !== count*24 || count < 1 || count > 1536
    || !/^[a-f0-9]{64}$/u.test(input.profileHash) || !/^[a-f0-9]{64}$/u.test(input.baseHash)
    || !Array.isArray(input.targetIds) || input.targetIds.length !== 2
    || Array.from(input.targetIds).some(id=>typeof id!=='string'||id.length>160||!/^morph:[a-z0-9][a-z0-9_./-]*$/u.test(id))
    || input.targetIds[0] >= input.targetIds[1] || !Array.isArray(input.defaultWeights) || input.defaultWeights.length !== 2
    || Array.from(input.defaultWeights).some(v=>typeof v!=='number'||!Number.isFinite(v)||v < -1||v > 1)
    || (input.partTransform===null)!==(input.inverseTransform===null)
    || [input.partTransform,input.inverseTransform].some(m=>m!==null&&(!Array.isArray(m)||m.length!==16||Array.from(m).some(v=>typeof v!=='number'||!Number.isFinite(v)))))
    throw Error('SELECTED_SKIN_MORPH_INPUT_INVALID');
  const signature=JSON.stringify([input.profileHash,input.baseHash,input.targetIds,input.defaultWeights,input.partTransform,input.inverseTransform]);
  if(isOwnedNativeControllerMorphGpuInput(input))
    morphSignatures.set(input,signature);
  return signature;
}
function copyMorph(input: NativeControllerMorphGpuInput): NativeControllerMorphGpuInput {
  return {...input,deltas:input.deltas.slice(),targetIds:[...input.targetIds],defaultWeights:[...input.defaultWeights],
    partTransform:input.partTransform?.slice()??null,inverseTransform:input.inverseTransform?.slice()??null};
}
export type SelectedSkinLease = {
  readonly buffer: WebGLBuffer;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly influenceBuffer: WebGLBuffer;
  readonly bounds: Bounds;
  release(): void;
};

/** Context-local derived outputs. Published rows cannot be updated by consumers. */
export class SelectedSkinOutputPool {
  private readonly gl: WebGL2RenderingContext;
  private readonly inputs = new Map<object, Input>();
  private readonly rows = new Map<Input, Map<string, Row>>();
  private readonly spares = new Map<Input, WebGLBuffer[]>();
  private spareBytes = 0;
  private spareCount = 0;
  private readonly arenas = new Set<OutputArena>();
  private spareArena:OutputArena|undefined;
  private recycledOutputArenas=0;
  private directOutputBytes=0;
  private recycledOutputBuffers = 0;
  private inputBytes = 0;
  private instancingBytes=0;
  private instancedSubmissions=0;
  private instancedOutputs=0;
  private instancedPaletteBytes=0;
  private instancedWeightBytes=0;
  private readonly maxTextureSize:number;
  private payloadBytes = 0;
  private rowCount = 0;
  private allocations = 0;
  private outputBufferAllocations = 0;
  private deformations = 0;
  private paletteTextureUploads=0;
  private paletteTextureReuses=0;
  private readbacks = 0;
  private reusedOutputs = 0;
  private disposed = false;
  private asyncCandidate:{cancel():void}|undefined;
  private pendingPayload:{gpu:number;cpu:number;outputs:number}|undefined;
  private staging:WebGLBuffer|undefined;
  private stagingBytes=0;
  private stagingAllocations=0;
  private batchReadbacks=0;
  private batchValidatedOutputs=0;
  private copiedOutputBytes=0;
  private readbackScratch:Float32Array|undefined;
  private readbackScratchAllocations=0;
  private certificate:SkinOutputCertificate|undefined;
  private certificateInUse=false;
  private pendingInputs:Set<Input>|undefined;
  private certificateSubmissions=0;
  private certificateReadbacks=0;
  private certifiedOutputs=0;
  private certificateFallbacks=0;
  constructor(gl: WebGL2RenderingContext) { this.gl = gl; this.maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE); }

  report() {
    return { allocations: this.allocations, deformations: this.deformations,
      batchPaletteTextureUploads:this.paletteTextureUploads,batchPaletteTextureReuses:this.paletteTextureReuses,
      readbacks: this.readbacks, pooledReuse: this.reusedOutputs, outputBufferAllocations: this.outputBufferAllocations,
      residentInputKernels: this.inputs.size,
      residentUniqueOutputs: this.rowCount, residentGpuPayloadBytes: this.payloadBytes+(this.pendingPayload?.gpu??0),
      pendingOutputs:this.pendingPayload?.outputs??0,pendingCpuBytes:this.pendingPayload?.cpu??0,
      residentImmutableInputBytes: this.inputBytes, residentStagingGpuBytes:this.stagingBytes,
      residentInstancingCpuBytes:this.instancingBytes,residentInstancingGpuBytes:this.instancingBytes,
      residentInputCpuPayloadBytes:this.inputBytes+this.instancingBytes+(this.certificate?.cpuBytes??0),
      residentCertificateGpuBytes:this.certificate?.gpuBytes??0,residentCertificateCpuBytes:this.certificate?.cpuBytes??0,
      certificateSubmissions:this.certificateSubmissions,certificateReadbacks:this.certificateReadbacks,
      certifiedOutputs:this.certifiedOutputs,certificateFallbacks:this.certificateFallbacks,
      instancedSubmissions:this.instancedSubmissions,instancedOutputs:this.instancedOutputs,
      instancedPaletteBytes:this.instancedPaletteBytes,instancedWeightBytes:this.instancedWeightBytes,
      stagingAllocations:this.stagingAllocations,batchReadbacks:this.batchReadbacks,
      residentReadbackScratchBytes:this.readbackScratch?.byteLength??0,
      readbackScratchAllocations:this.readbackScratchAllocations,
      spareOutputBuffers:this.spareCount,spareGpuPayloadBytes:this.spareBytes,recycledOutputBuffers:this.recycledOutputBuffers,
      residentOutputArenas:this.arenas.size,spareOutputArenaBytes:this.spareArena?.storage.bytes??0,
      recycledOutputArenas:this.recycledOutputArenas,directOutputBytes:this.directOutputBytes,
      batchValidatedOutputs:this.batchValidatedOutputs,copiedOutputBytes:this.copiedOutputBytes };
  }

  /** No pending row escapes. All original numeric output validation precedes publication. */
  acquireAll(requests:readonly SelectedSkinRequest[],gpuAllowance=256*1024*1024):SelectedSkinLease[] {
    if(this.asyncCandidate)throw Error('SELECTED_SKIN_ASYNC_BATCH_PENDING');
    const task=this.acquireAllSteps(requests,gpuAllowance,false),step=task.next();
    if(!step.done){task.return([]);throw Error('SELECTED_SKIN_SYNC_TRANSACTION_INCOMPLETE');}
    return step.value;
  }
  /** Private full-controller batch. Readiness alone never produces output leases. */
  beginAsyncBatch(requests:readonly SelectedSkinRequest[],identity:string,gpuAllowance=256*1024*1024){
    return this.beginAsyncWithStorage(requests,identity,gpuAllowance,false);
  }
  /** Ordinary controller presentation writes directly to disjoint private ranges. */
  beginAsyncContiguousBatch(requests:readonly SelectedSkinRequest[],identity:string,gpuAllowance=256*1024*1024){
    return this.beginAsyncWithStorage(requests,identity,gpuAllowance,true);
  }
  /** Compatible private kernels share submission, while leases retain caller order. */
  beginAsyncInstancedBatch(requests:readonly SelectedSkinRequest[],identity:string,gpuAllowance=256*1024*1024){
    return this.beginAsyncWithStorage(requests,identity,gpuAllowance,true,true);
  }
  private beginAsyncWithStorage(requests:readonly SelectedSkinRequest[],identity:string,gpuAllowance:number,contiguous:boolean,instanced=false):{
    poll(identity:string):ControllerGpuCandidateResult<SelectedSkinLease[]>;cancel():void;
  } {
    if(this.asyncCandidate)throw Error('SELECTED_SKIN_ASYNC_BATCH_PENDING');
    if(typeof identity!=='string'||!identity||identity.length>32768)throw Error('SELECTED_SKIN_ASYNC_IDENTITY_INVALID');
    if(requests.some(request=>!request.morph))throw Error('SELECTED_SKIN_ASYNC_CONTROLLER_REQUIRED');
    const task=this.acquireAllSteps(requests,gpuAllowance,true,contiguous,instanced),step=task.next();
    if(step.done){
      let closed=false;
      return{poll:(key)=>{if(closed)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_CLOSED');
        if(key!==identity){closed=true;for(const lease of step.value)lease.release();throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_STALE');}
        closed=true;return{status:'ready',value:step.value};},cancel:()=>{if(!closed){closed=true;for(const lease of step.value)lease.release();}}};
    }
    const nextFence=()=>new ControllerGpuCandidate(this.gl,identity,{
      validateAndPublish:()=>task.next(),
      cancel:()=>{try{task.return([]);}finally{this.asyncCandidate=undefined;}}
    });
    let fence=nextFence(),closed=false;
    const candidate={poll:(key:string):ControllerGpuCandidateResult<SelectedSkinLease[]>=>{
      if(closed)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_CLOSED');
      try{const result=fence.poll(key);if(result.status==='pending')return result;
        if(!result.value.done){fence=nextFence();return{status:'pending'};}
        closed=true;this.asyncCandidate=undefined;return{status:'ready',value:result.value.value};
      }catch(error){candidate.cancel();throw error;}
    },cancel:()=>{if(closed)return;closed=true;try{fence.cancel();}finally{this.asyncCandidate=undefined;}}};
    this.asyncCandidate=candidate;return candidate;
  }
  private *acquireAllSteps(requests:readonly SelectedSkinRequest[],gpuAllowance:number,deferred:boolean,contiguous=false,instanced=false):Generator<void,SelectedSkinLease[],void> {
    if(this.disposed)throw Error('SELECTED_SKIN_POOL_DISPOSED');
    if(!Number.isFinite(gpuAllowance)||gpuAllowance<0)throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
    const gpuLimit=Math.min(256*1024*1024,gpuAllowance);
    if(requests.length>4096)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');
    const basePayload=this.payloadBytes-(this.certificate?.gpuBytes??0);
    const plans=new Map<object,InputPlan>(),pending:PendingRow[]=[],ordered:(Row|PendingRow)[]=[];
    let newInputsBytes=0,newKernelBytes=0,newRowBytes=0;
    // Admission is CPU-only. No kernel or output allocation before all requests pass.
    for(const request of requests){
      const {owner,vertices,boneCount,morph}=request;
      const palette=admitSelectedSkinPalette(request.palette,boneCount);
      let signature: string | undefined, weights: readonly [number,number] | undefined;
      if(morph){
        signature=morphSignature(morph.input,vertices.byteLength/128);
        if(!Array.isArray(morph.weights)||morph.weights.length!==2||Array.from(morph.weights).some(v=>typeof v!=='number'||!Number.isFinite(v)||v < -1||v > 1))
          throw Error('SELECTED_SKIN_MORPH_WEIGHT_INVALID');
        weights=[morph.weights[0],morph.weights[1]];
      }
      const key=palette.key()+(weights?'/morph/'+selectedPaletteByteKey(new Uint8Array(new Float32Array(weights).buffer)):'');
      let plan=plans.get(owner);
      if(!plan){
        const existing=this.inputs.get(owner),count=vertices.byteLength/128;
        if(existing&&(existing.bones!==boneCount||existing.bytes.byteLength!==vertices.byteLength||existing.morphSignature!==signature))
          throw Error('SELECTED_SKIN_INPUT_OWNER_CHANGED');
        if(!Number.isInteger(count)||count<1||count>1_000_000)throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
        if(!existing){
          newInputsBytes+=vertices.byteLength*2+(morph?.input.deltas.byteLength??0)*2;newKernelBytes+=count*192+boneCount*64+(morph?.input.deltas.byteLength??0);
          if(this.inputBytes+newInputsBytes>64*1024*1024
            ||basePayload-this.spareBytes-(this.spareArena?.storage.bytes??0)+newKernelBytes+newRowBytes>gpuLimit)
            throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
        }
        plan={owner,bytes:existing?.bytes??vertices.slice(),bones:boneCount,count,input:existing,pending:new Map(),fresh:!existing,
          morph:existing?.morph??(morph?copyMorph(morph.input):undefined),morphSignature:signature};
        plans.set(owner,plan);
      }else if(plan.bones!==boneCount||plan.bytes.byteLength!==vertices.byteLength||plan.morphSignature!==signature)
        throw Error('SELECTED_SKIN_INPUT_OWNER_CHANGED');
      const live=plan.input?this.rows.get(plan.input)?.get(key):undefined;
      if(live){ordered.push(live);continue;}
      let row=plan.pending.get(key);
      if(!row){
        if(this.rowCount+pending.length>=256
          ||basePayload-this.spareBytes-(this.spareArena?.storage.bytes??0)+newKernelBytes+newRowBytes+plan.count*64>gpuLimit)
          throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
        row={plan,key,palette:palette.copy(),bytes:plan.count*64,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],morphWeights:weights};
        plan.pending.set(key,row);pending.push(row);newRowBytes+=row.bytes;}
      ordered.push(row);
    }
    let existingGrowth=0;
    if(instanced){
      // Only private storage changes order; ordered still refers to the original rows.
      const order=new Map(Array.from(plans.values(),(plan,i)=>[plan,i]));
      pending.sort((a,b)=>order.get(a.plan)!-order.get(b.plan)!);
      for(const plan of plans.values())if(plan.pending.size&&!plan.input?.kernel.instancingPayloadBytes){
        const bytes=WebGlSkinner.instancePayloadBytes(this.maxTextureSize,plan.bones);
        if(plan.fresh){newKernelBytes+=bytes;newInputsBytes+=bytes;}else existingGrowth+=bytes;
      }
    }
    const retainedRows=Array.from(new Set(ordered.filter((row):row is Row=>!('plan'in row))));
    const pinBytes=deferred?(retainedRows.length*128+plans.size*16):0;
    const paletteBytes=deferred?pending.reduce((sum,row)=>sum+row.palette.byteLength,0):0;
    const limit=Math.floor((16*1024*1024-paletteBytes-pinBytes)/64)*64;
    if(limit<64)throw Error('SELECTED_SKIN_ASYNC_STAGING_BUDGET_EXCEEDED');
    type Segment={row:PendingRow;offset:number;bytes:number;target:number};
    const chunks:{segments:Segment[];bytes:number}[]=[];
    const prepareReadbackChunks=()=>{
    let chunk={segments:[] as Segment[],bytes:0};
    for(const row of pending)for(let offset=0;offset<row.bytes;){
      if(chunk.bytes===limit){chunks.push(chunk);chunk={segments:[],bytes:0};}
      const bytes=Math.min(row.bytes-offset,limit-chunk.bytes);
      chunk.segments.push({row,offset,bytes,target:chunk.bytes});chunk.bytes+=bytes;offset+=bytes;
    }
    if(chunk.bytes)chunks.push(chunk);
    };
    // Contiguous storage needs no gather plan. Build its CPU fallback metadata
    // only if the fenced certificate cannot validate the complete batch.
    if(!contiguous)prepareReadbackChunks();
    const needed=contiguous?0:chunks.reduce((maximum,c)=>c.segments.length>1?Math.max(maximum,c.bytes):maximum,0);
    const stageGrowth=Math.max(0,needed-this.stagingBytes);
    if(this.rowCount+pending.length>256||this.inputBytes+this.instancingBytes+newInputsBytes+existingGrowth+pinBytes>64*1024*1024
      ||basePayload-this.spareBytes-(this.spareArena?.storage.bytes??0)+newKernelBytes+newRowBytes+stageGrowth+existingGrowth>gpuLimit)
      throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
    if(!pending.length){if(this.payloadBytes>gpuLimit)this.releaseCertificate();this.reusedOutputs+=ordered.length;return ordered.map(row=>this.lease(row as Row));}
    const certificateMetadata=pending.length*64;
    const certificateEligible=deferred&&contiguous&&pending.every(row=>!!row.plan.morph)
      &&newRowBytes/64<=SkinOutputCertificate.capacityVertices
      &&pending.reduce((sum,row)=>sum+Math.ceil(row.plan.count/128),0)<=SkinOutputCertificate.capacityBlocks
      &&basePayload-this.spareBytes-(this.spareArena?.storage.bytes??0)+newKernelBytes+newRowBytes+stageGrowth+existingGrowth+SkinOutputCertificate.gpuBytes<=gpuLimit
      &&this.inputBytes+this.instancingBytes+newInputsBytes+existingGrowth+pinBytes+SkinOutputCertificate.cpuBytes+certificateMetadata<=64*1024*1024
      &&newRowBytes+paletteBytes+pinBytes+SkinOutputCertificate.cpuBytes+certificateMetadata<=16*1024*1024;
    let grewStaging=false;
    const gl=this.gl;
    const published:Row[]=[],registered:Input[]=[],issued:Row[]=[];
    const assertGl=()=>{const error=gl.getError();if(error!==gl.NO_ERROR)throw Error(`SELECTED_SKIN_BATCH_GL_ERROR:${error}`);};
    let completed=false;
    let copiedBeforeFence=false;
    let candidateArena:OutputArena|undefined,borrowedArena:OutputArena|undefined,arenaCounted=false;
    let certificate:SkinOutputCertificate|undefined,newCertificate=false,certificateCommitted=false;
    const holds:SelectedSkinLease[]=[];
    try{
      if(!certificateEligible)this.releaseCertificate();
      if(deferred){for(const row of retainedRows)holds.push(this.lease(row));this.pendingInputs=new Set();}
      if(!deferred)assertGl();
      for(const plan of plans.values())if(!plan.input){
        const kernel=new WebGlSkinner(gl,plan.bytes,plan.bones,plan.morph);this.allocations++;
        plan.input={owner:plan.owner,bytes:plan.bytes,bones:plan.bones,rows:0,kernel,morph:plan.morph,morphSignature:plan.morphSignature};
      }
      if(deferred)for(const plan of plans.values())this.pendingInputs!.add(plan.input!);
      // CPU admission has completed. Borrow only unleased storage for this
      // immutable input; reclaim unused spares before allocating the candidate.
      if(!contiguous)for(const row of pending){const available=this.spares.get(row.plan.input!);if(available?.length){
        row.buffer=available.pop()!;row.recycled=true;this.spareCount--;this.spareBytes-=row.bytes;this.payloadBytes-=row.bytes;
        this.recycledOutputBuffers++;}}
      this.clearSpares();
      if(contiguous&&this.spareArena?.storage.bytes===newRowBytes&&this.spareArena.storage.usage===(certificateEligible?'copy':'read')){borrowedArena=this.spareArena;this.spareArena=undefined;
        this.payloadBytes-=borrowedArena.storage.bytes;this.recycledOutputArenas++;}
      else this.clearSpareArena();
      if(instanced)for(const plan of plans.values())if(plan.pending.size&&!plan.input!.kernel.instancingPayloadBytes){
        const kernel=plan.input!.kernel;kernel.prepareInstancing();
        // Successful existing-kernel warmup stays charged if a later candidate fails.
        if(!plan.fresh){this.instancingBytes+=kernel.instancingPayloadBytes;this.payloadBytes+=kernel.instancingPayloadBytes;}
      }
      if(certificateEligible){
        certificate=this.certificate??new SkinOutputCertificate(gl);newCertificate=certificate!==this.certificate;
        this.certificateInUse=true;
        if((this.readbackScratch?.byteLength??0)>newRowBytes)this.readbackScratch=undefined;
      }
      if(pending.some(row=>row.plan.morph)){
        if(contiguous){
          const jobs=pending.map(row=>({kernel:row.plan.input!.kernel,palette:row.palette,weights:row.morphWeights}));
          const allocated=()=>{this.outputBufferAllocations++;},submitted=()=>{this.deformations++;};
          const palette=(reused:boolean)=>{if(reused)this.paletteTextureReuses++;else this.paletteTextureUploads++;};
          const usage=certificateEligible?'copy':'read';
          const storage=instanced
            ?WebGlSkinner.submitUnpublishedInstancedBatch(jobs,allocated,submitted,palette,borrowedArena?.storage,
              (count,paletteBytes,weightBytes)=>{this.instancedSubmissions++;this.instancedOutputs+=count;this.instancedPaletteBytes+=paletteBytes;this.instancedWeightBytes+=weightBytes;},usage)
            :WebGlSkinner.submitUnpublishedContiguousBatch(jobs,allocated,submitted,palette,borrowedArena?.storage,usage);
          candidateArena={storage,rows:0};pending.forEach((row,i)=>{row.buffer=storage.buffer;row.offset=storage.offsets[i];});this.directOutputBytes+=storage.bytes;
        }else{
        const outputs=(deferred?WebGlSkinner.submitUnpublishedOwnedBatch:WebGlSkinner.allocateAndUpdateOwnedBatch)(pending.map(row=>({kernel:row.plan.input!.kernel,palette:row.palette,weights:row.morphWeights})),()=>{this.outputBufferAllocations++;},()=>{this.deformations++;},reused=>{if(reused)this.paletteTextureReuses++;else this.paletteTextureUploads++;},pending.map(row=>row.buffer));
        pending.forEach((row,i)=>{row.buffer=outputs[i]!;});
        }
      }else for(const row of pending){
        if(!row.buffer){row.buffer=row.plan.input!.kernel.createOutputBuffer();this.outputBufferAllocations++;}
        row.plan.input!.kernel.updateOutput(row.palette,row.buffer);this.deformations++;
      }
      if(deferred&&needed){
        // The fence covers the gather copy too. Copying only after readiness
        // would create another GPU dependency immediately before readback.
        const previousRead=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),previousWrite=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
        try{
          if(needed>this.stagingBytes){
            if(!this.staging){this.staging=gl.createBuffer()??undefined;if(!this.staging)throw Error('SELECTED_SKIN_STAGING_ALLOCATION_FAILED');this.stagingAllocations++;}
            grewStaging=true;gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,needed,gl.DYNAMIC_READ);
            if(gl.getBufferParameter(gl.COPY_WRITE_BUFFER,gl.BUFFER_SIZE)!==needed)throw Error('SELECTED_SKIN_STAGING_STORAGE_UNAVAILABLE');
            this.payloadBytes+=needed-this.stagingBytes;this.stagingBytes=needed;
          }
          gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging!);
          for(const s of chunks[0].segments){gl.bindBuffer(gl.COPY_READ_BUFFER,s.row.buffer!);
            gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,s.offset,s.target,s.bytes);this.copiedOutputBytes+=s.bytes;}
          copiedBeforeFence=true;
        }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);}
      }
      if(certificate){
        certificate.enqueue(candidateArena!.storage.buffer,newRowBytes/64,pending.map(row=>({start:row.offset!/64,count:row.plan.count,min:row.min,max:row.max})));
        this.certificateSubmissions++;
      }
      if(deferred){this.pendingPayload={gpu:newKernelBytes+newRowBytes+(newCertificate?certificate!.gpuBytes:0),cpu:newInputsBytes+paletteBytes+pinBytes+(certificate?certificateMetadata:0)+(newCertificate?certificate!.cpuBytes:0),outputs:pending.length};yield;}
      let certified=false;
      if(certificate){certified=certificate.read();this.certificateReadbacks++;this.readbacks++;this.batchReadbacks++;if(certified)this.certifiedOutputs+=pending.length;else this.certificateFallbacks++;}
      if(!certified){
      if(contiguous)prepareReadbackChunks();
      const previousRead=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),previousWrite=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
      try{
        if(needed>this.stagingBytes){
          if(!this.staging){this.staging=gl.createBuffer()??undefined;if(!this.staging)throw Error('SELECTED_SKIN_STAGING_ALLOCATION_FAILED');this.stagingAllocations++;}
          grewStaging=true;gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,needed,gl.DYNAMIC_READ);
          if(gl.getBufferParameter(gl.COPY_WRITE_BUFFER,gl.BUFFER_SIZE)!==needed)throw Error('SELECTED_SKIN_STAGING_STORAGE_UNAVAILABLE');
          this.payloadBytes+=needed-this.stagingBytes;this.stagingBytes=needed;
        }
        for(const c of chunks){
          const output=this.readbackArray(c.bytes);
          if(candidateArena){
            if(c!==chunks[0]){gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);yield;}
            const first=c.segments[0]!;gl.bindBuffer(gl.COPY_READ_BUFFER,candidateArena.storage.buffer);
            gl.getBufferSubData(gl.COPY_READ_BUFFER,first.row.offset!+first.offset,output);
          }else if(c.segments.length>1){
            gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging!);
            if(!copiedBeforeFence||c!==chunks[0])for(const s of c.segments){gl.bindBuffer(gl.COPY_READ_BUFFER,s.row.buffer!);
              gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,s.offset,s.target,s.bytes);this.copiedOutputBytes+=s.bytes;}
            if(deferred&&c!==chunks[0]){
              gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);
              yield;
            }
            gl.bindBuffer(gl.COPY_READ_BUFFER,this.staging!);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,output);
          }else{const s=c.segments[0];gl.bindBuffer(gl.COPY_READ_BUFFER,s.row.buffer!);gl.getBufferSubData(gl.COPY_READ_BUFFER,s.offset,output);}
          this.readbacks++;this.batchReadbacks++;
          assertGl();
          for(const s of c.segments)validateSkinOutputSegment(output,s.target/4,(s.target+s.bytes)/4,!!s.row.plan.morph,s.row.min,s.row.max);
        }
      }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);}
      }
      // All GPU reads and per-output numeric checks completed before publishing.
      for(const plan of plans.values())if(plan.fresh){const input=plan.input!;this.inputs.set(plan.owner,input);
        registered.push(input);this.inputBytes+=inputCpuBytes(input);this.instancingBytes+=input.kernel.instancingPayloadBytes;this.payloadBytes+=input.kernel.gpuPayloadBytes;}
      if(candidateArena){this.arenas.add(candidateArena);this.payloadBytes+=candidateArena.storage.bytes;arenaCounted=true;}
      for(const candidate of pending){
        const input=candidate.plan.input!,bounds=Object.freeze({min:Object.freeze(candidate.min),max:Object.freeze(candidate.max)});
        const row:Row={input,key:candidate.key,buffer:candidate.buffer!,bytes:candidate.bytes,bounds,leases:0,arena:candidateArena,offset:candidate.offset};candidate.row=row;
        const rows=this.rows.get(input)??new Map<string,Row>();rows.set(row.key,row);this.rows.set(input,rows);
        published.push(row);input.rows++;this.rowCount++;if(candidateArena)candidateArena.rows++;else this.payloadBytes+=row.bytes;
      }
      const leases=ordered.map(candidate=>{const row='plan'in candidate?candidate.row!:candidate;
        const lease=this.lease(row);issued.push(row);return lease;});
      this.batchValidatedOutputs+=pending.length;
      this.reusedOutputs+=ordered.length-pending.length;
      if(newCertificate){this.certificate=certificate;this.payloadBytes+=certificate!.gpuBytes;certificateCommitted=true;}
      completed=true;return leases;
    }finally{
      if(!completed){
      for(const row of issued)row.leases--;
      for(const row of published){const rows=this.rows.get(row.input)!;rows.delete(row.key);
        if(!rows.size)this.rows.delete(row.input);row.input.rows--;this.rowCount--;if(!row.arena)this.payloadBytes-=row.bytes;}
      for(const input of registered){this.inputs.delete(input.owner);this.inputBytes-=inputCpuBytes(input);this.instancingBytes-=input.kernel.instancingPayloadBytes;
        this.payloadBytes-=input.kernel.gpuPayloadBytes;}
      for(const candidate of pending)if(candidate.buffer&&!candidateArena){
        if(candidate.recycled)this.keepSpare(candidate.plan.input!,candidate.buffer,candidate.bytes);
        else gl.deleteBuffer(candidate.buffer);}
      if(candidateArena){if(arenaCounted){this.arenas.delete(candidateArena);this.payloadBytes-=candidateArena.storage.bytes;}
        candidateArena.rows=0;this.keepSpareArena(candidateArena);}
      else if(borrowedArena)this.keepSpareArena(borrowedArena);
      for(const plan of plans.values())if(plan.fresh)plan.input?.kernel.dispose();
      this.readbackScratch=undefined;
      if(grewStaging)this.releaseStaging();

      }
      certificate?.cancel();this.certificateInUse=false;
      if(newCertificate&&!certificateCommitted)certificate?.dispose();
      this.pendingInputs=undefined;
      for(const hold of holds)hold.release();
      for(const plan of plans.values())if(plan.input)this.releaseUnusedInput(plan.input);
      if(!this.inputs.size)this.releaseCertificate();
      this.pendingPayload=undefined;
    }
  }

  private clearSpareArena(){if(this.spareArena){this.gl.deleteBuffer(this.spareArena.storage.buffer);
    this.payloadBytes-=this.spareArena.storage.bytes;this.spareArena=undefined;}}
  private keepSpareArena(arena:OutputArena){
    this.clearSpareArena();
    if(this.disposed||!this.inputs.size){this.gl.deleteBuffer(arena.storage.buffer);return;}
    this.spareArena=arena;this.payloadBytes+=arena.storage.bytes;
  }

  private keepSpare(input:Input,buffer:WebGLBuffer,bytes:number){
    if(this.disposed||input.rows===0||this.spareCount>=256){this.gl.deleteBuffer(buffer);return;}
    const available=this.spares.get(input)??[];available.push(buffer);this.spares.set(input,available);
    this.spareCount++;this.spareBytes+=bytes;this.payloadBytes+=bytes;
  }
  private clearSpares(input?:Input){
    for(const [owner,buffers] of this.spares){if(input&&owner!==input)continue;
      const bytes=owner.kernel.vertexCount*64;for(const buffer of buffers){this.gl.deleteBuffer(buffer);
        this.spareCount--;this.spareBytes-=bytes;this.payloadBytes-=bytes;}this.spares.delete(owner);}
  }

  private readbackArray(bytes:number){
    if(!Number.isSafeInteger(bytes)||bytes<4||bytes>16*1024*1024||bytes%4)
      throw Error('SELECTED_SKIN_READBACK_SCRATCH_BUDGET_EXCEEDED');
    if(!this.readbackScratch||this.readbackScratch.byteLength<bytes){
      this.readbackScratch=new Float32Array(bytes/4);this.readbackScratchAllocations++;
    }
    const output=this.readbackScratch.byteLength===bytes?this.readbackScratch:this.readbackScratch.subarray(0,bytes/4);
    // Fresh arrays were positive-zero initialized. A silent/partial GPU write
    // must never validate against a prior successful candidate's values.
    output.fill(0);return output;
  }
  private releaseCertificate(){
    if(this.certificateInUse)return;
    if(this.certificate){this.payloadBytes-=this.certificate.gpuBytes;this.certificate.dispose();this.certificate=undefined;}
  }
  private releaseUnusedInput(input:Input){
    if(input.rows||this.pendingInputs?.has(input)||this.inputs.get(input.owner)!==input)return;
    this.clearSpares(input);input.kernel.dispose();this.payloadBytes-=input.kernel.gpuPayloadBytes;
    this.inputs.delete(input.owner);this.inputBytes-=inputCpuBytes(input);this.instancingBytes-=input.kernel.instancingPayloadBytes;
    if(!this.inputs.size)this.releaseStaging();
  }
  private releaseStaging(){if(this.staging)this.gl.deleteBuffer(this.staging);this.staging=undefined;
    this.releaseCertificate();
    this.clearSpareArena();
    this.readbackScratch=undefined;
    this.payloadBytes-=this.stagingBytes;this.stagingBytes=0;}

  /** owner is a private admitted preview-generation/part token, never a public ID. */
  acquire(owner: object, vertices: Uint8Array, boneCount: number, palette: Uint8Array): SelectedSkinLease {
    if(this.asyncCandidate)throw Error('SELECTED_SKIN_ASYNC_BATCH_PENDING');
    if (this.disposed) throw Error('SELECTED_SKIN_POOL_DISPOSED');
    if (!Number.isInteger(boneCount) || boneCount < 1 || boneCount > 16384
      || palette.byteLength !== boneCount * 64) throw Error('Animation palette size mismatch');
    // Validate before lookup, including every matrix on a would-be hit.
    const view = new DataView(palette.buffer, palette.byteOffset, palette.byteLength);
    for (let offset = 0; offset < palette.byteLength; offset += 4) {
      const value = view.getFloat32(offset, true);
      if (!Number.isFinite(value)) throw Error('Nonfinite animation palette');
      const slot = (offset / 4) % 16;
      if ((slot === 3 || slot === 7 || slot === 11) && value !== 0
        || slot === 15 && Math.abs(value - 1) > 1e-5) throw Error('Animation palette must be affine');
    }
    const key = selectedPaletteByteKey(palette);
    let input = this.inputs.get(owner);
    if (input?.morph) throw Error('SELECTED_SKIN_INPUT_OWNER_CHANGED');
    if (input && (input.bones !== boneCount || input.bytes.byteLength !== vertices.byteLength))
      throw Error('SELECTED_SKIN_INPUT_OWNER_CHANGED');
    const previous = input ? this.rows.get(input)?.get(key) : undefined;
    if (previous) { this.reusedOutputs++; return this.lease(previous); }
    const count = vertices.byteLength / 128;
    const rowBytes = count * 64;
    const kernelBytes = count * 192 + boneCount * 64;
    const payload = rowBytes + (input ? 0 : kernelBytes);
    if (!Number.isInteger(count) || count < 1 || count > 1_000_000
      || this.rowCount >= 256 || this.payloadBytes + payload > 256 * 1024 * 1024
      || !input && this.inputBytes + this.instancingBytes + vertices.byteLength * 2 > 64 * 1024 * 1024)
      throw Error('SELECTED_SKIN_OUTPUT_BUDGET_EXCEEDED');
    const createdInput = !input;
    let createdKernel: WebGlSkinner | undefined;
    let buffer: WebGLBuffer | undefined;
    try {
      if (!input) {
        const bytes = vertices.slice();
        createdKernel = new WebGlSkinner(this.gl, bytes, boneCount); this.allocations++;
        input = { owner, bytes, bones: boneCount, rows: 0, kernel: createdKernel };
      }
      buffer = input.kernel.createOutputBuffer(); this.outputBufferAllocations++;
      input.kernel.updateOutput(palette, buffer); this.deformations++;
      const output = input.kernel.readOutput(buffer); this.readbacks++;
      const min: [number, number, number] = [Infinity, Infinity, Infinity];
      const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < output.length; i += 16) {
        if (output[i + 7] !== 1) throw Error('动画变形产生退化切线框架。');
        for (let axis = 0; axis < 3; axis++) {
          const value = output[i + axis];
          if (!Number.isFinite(value)) throw Error('动画变形坐标无效。');
          min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value);
        }
      }
      const bounds = Object.freeze({ min: Object.freeze(min), max: Object.freeze(max) });
      const row: Row = { input, key, buffer, bytes: rowBytes, bounds, leases: 0 };
      if (createdInput) {
        this.inputs.set(owner, input); this.inputBytes += input.bytes.byteLength * 2;
        this.payloadBytes += input.kernel.gpuPayloadBytes;
      }
      const rows = this.rows.get(input) ?? new Map<string, Row>();
      this.rows.set(input, rows); rows.set(key, row);
      input.rows++; this.rowCount++; this.payloadBytes += rowBytes;
      return this.lease(row);
    } catch (error) { if (buffer) this.gl.deleteBuffer(buffer); createdKernel?.dispose(); throw error; }
  }

  private lease(row: Row): SelectedSkinLease {
    let released = false;
    const lease = Object.freeze({ buffer: row.buffer,byteOffset:row.offset??0,byteLength:row.bytes,influenceBuffer: row.input.kernel.influenceBuffer,
      bounds: row.bounds, release: () => {
        if (released) return;
        released = true;
        // Pool teardown already disposed the GPU row and reset accounting.
        if (this.disposed) return;
        if (--row.leases !== 0) return;
        this.rowCount--;if(!row.arena)this.payloadBytes-=row.bytes;
        else if(--row.arena.rows===0){this.arenas.delete(row.arena);this.payloadBytes-=row.arena.storage.bytes;this.keepSpareArena(row.arena);}
        const rows = this.rows.get(row.input)!; rows.delete(row.key);
        if (!rows.size) this.rows.delete(row.input);
        if (--row.input.rows === 0) {
          if(!row.arena)this.gl.deleteBuffer(row.buffer);
          this.releaseUnusedInput(row.input);
        }else if(!row.arena)this.keepSpare(row.input,row.buffer,row.bytes);
      } });
    row.leases++;
    return lease;
  }

  dispose() {
    if (this.disposed) return;
    this.asyncCandidate?.cancel();
    this.disposed = true;
    for (const rows of this.rows.values()) for (const row of rows.values()) if(!row.arena)this.gl.deleteBuffer(row.buffer);
    for(const arena of this.arenas)this.gl.deleteBuffer(arena.storage.buffer);this.arenas.clear();
    for (const input of this.inputs.values()) input.kernel.dispose();
    this.clearSpares();
    this.releaseStaging();
    this.rows.clear(); this.inputs.clear(); this.rowCount = 0; this.payloadBytes = 0; this.inputBytes = 0;this.instancingBytes=0;
  }
}
