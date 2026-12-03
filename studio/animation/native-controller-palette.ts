import type {AnimationSkin} from '../contracts/animation-source.ts';
import {isOwnedPresentationControllerMatrix} from '../resource-validation/native-controller-render.ts';
import type {AnimationMatrix} from '../contracts/animation-bindings.ts';
import type {NativeAnimationPoseSnapshot} from '../contracts/native-animation-pose.ts';
import {invertAnimationMatrix,assertAnimationMatrixInverse,multiplyAnimationMatricesInto} from '../engine-math/animation-math.ts';

export type NativeControllerPalettePins={poseSourceHash:string;constraintHash:string;morphHash:string;baseHash:string;targetIds:readonly [string,string]};
export type NativeControllerPaletteFrame={readonly tick:number;report():{actors:number;palettes:number;jointMatrices:number;bytes:number;poseSamples:number;sourceReads:number;resourceParses:number};
  packedPalette(instance:string,skinId:string):Uint8Array;morphWeights(instance:string):[number,number];matchesPins(pins:NativeControllerPalettePins):boolean;
  matchesBoneIds(skinId:string,ids:readonly string[]):boolean};
const frames=new WeakSet<NativeControllerPaletteFrame>();
export const isOwnedNativeControllerPaletteFrame=(frame:NativeControllerPaletteFrame)=>frames.has(frame);
const frameSkinGroups=new WeakMap<NativeControllerPaletteFrame,ReadonlyMap<string,string>>();
/** Private compatibility identity; no palette storage or array index escapes. */
export function nativeControllerPaletteGroup(frame:NativeControllerPaletteFrame,skinId:string):string{
  const group=frameSkinGroups.get(frame)?.get(skinId);if(group===undefined)fail();return group;
}
type Group={boneIds:string[];inverseMesh:AnimationMatrix;bind:AnimationMatrix|null;inverseBinds:AnimationMatrix[]};
type FrameActor={palettes:Uint8Array[];weights:[number,number]};
function fail():never {throw Error('NATIVE_CONTROLLER_PALETTE_INVALID');}
const semantic=(v:unknown,prefix:string):v is string=>typeof v==='string'&&v.length<=160&&v.startsWith(prefix)&&/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
function matrix(value:unknown,validateInverseOnly=false):AnimationMatrix{
  if(validateInverseOnly&&isOwnedPresentationControllerMatrix(value)){
    // Finite/affine lanes belong to the detached, fully admitted private wire.
    // Keep the mutable copy and full inverse/conditioning/overflow validation.
    const copy=[...value] as AnimationMatrix;assertAnimationMatrixInverse(copy,'/matrix');return copy;
  }
  if(!Array.isArray(value)||value.length!==16||value.some(v=>typeof v!=='number'||!Number.isFinite(v)))fail();
  const copy=[...value] as AnimationMatrix;
  if(validateInverseOnly)assertAnimationMatrixInverse(copy,'/matrix');else invertAnimationMatrix(copy);
  return copy;
}

/** Cold private packing only; caller owns actual animation/resource byte verification. */
export class NativeControllerPalettePlan {
  readonly #groups:Group[]=[];
  readonly #skinGroups=new Map<string,number>();
  readonly #actors:Set<string>;
  readonly #pins:NativeControllerPalettePins;
  constructor(skins:readonly AnimationSkin[],actorIds:readonly string[],pins:NativeControllerPalettePins,partCount:1|4=4){
    if(![1,4].includes(partCount)||!Array.isArray(skins)||skins.length!==partCount||!Array.isArray(actorIds)||!actorIds.length||actorIds.length>32
      ||new Set(actorIds).size!==actorIds.length||actorIds.some(id=>!semantic(id,'animation-instance:'))
      ||![pins.poseSourceHash,pins.constraintHash,pins.morphHash,pins.baseHash].every(hash)
      ||!Array.isArray(pins.targetIds)||pins.targetIds.length!==2||pins.targetIds[0]===pins.targetIds[1]||pins.targetIds.some(id=>!semantic(id,'morph:')))fail();
    this.#actors=new Set(actorIds);this.#pins={...pins,targetIds:[...pins.targetIds] as [string,string]};
    const signatures=new Map<string,number>();let receiverIds:string[]|undefined;
    for(const skin of skins as readonly AnimationSkin[]){
      if(!semantic(skin.id,'skin:')||this.#skinGroups.has(skin.id)||!Array.isArray(skin.bindings)||skin.bindings.length!==16
        ||(skin.bindingMode!==undefined&&!['rest-pose','mesh-to-joint'].includes(skin.bindingMode)))fail();
      const bindings=skin.bindings.map((b:AnimationSkin['bindings'][number])=>({boneId:b.boneId,inverseBindMatrix:matrix(b.inverseBindMatrix)})).sort((a,b)=>a.boneId<b.boneId?-1:a.boneId>b.boneId?1:0);
      const boneIds=bindings.map(b=>b.boneId);
      if(new Set(boneIds).size!==16||boneIds.some(id=>!semantic(id,'bone:'))||receiverIds&&boneIds.some((id,i)=>id!==receiverIds![i]))fail();receiverIds=boneIds;
      const bind=matrix(skin.bindMatrix),inverseMesh=invertAnimationMatrix(bind),finalBind=skin.bindingMode==='mesh-to-joint'?null:bind;
      const signature=JSON.stringify([inverseMesh,finalBind,bindings]);let group=signatures.get(signature);
      if(group===undefined){group=this.#groups.length;signatures.set(signature,group);this.#groups.push({boneIds,inverseMesh,bind:finalBind,inverseBinds:bindings.map(b=>b.inverseBindMatrix)});}
      this.#skinGroups.set(skin.id,group);
    }
  }
  report(){return{skinParts:this.#skinGroups.size,compatibleGroups:this.#groups.length,actors:this.#actors.size,coldMatrices:this.#groups.length*18};}
  boneIds(skinId:string):readonly string[]{const group=this.#skinGroups.get(skinId);if(group===undefined)fail();return [...this.#groups[group]!.boneIds];}
  /** A whole frame is detached. No partial publication, pose sampling or resource work. */
  prepare(poses:readonly NativeAnimationPoseSnapshot[],expectedTick:number):NativeControllerPaletteFrame{
    if(!Array.isArray(poses)||poses.length>32||!Number.isSafeInteger(expectedTick)||expectedTick<0)fail();
    const actors=new Map<string,FrameActor>();let jointMatrices=0;
    const first=new Float64Array(16),second=new Float64Array(16);
    // Invocation-local: validation still runs for every supplied world.
    // Fixed sixteen bone slots are populated before a cache hit.
    // eslint-disable-next-line unicorn/no-new-array
    const priorWorlds=this.#groups.map(()=>new Array<AnimationMatrix|undefined>(16));
    // eslint-disable-next-line unicorn/no-new-array
    const priorPalettes=this.#groups.map(()=>new Array<Float32Array|undefined>(16));
    for(const pose of poses){
      const d=pose.deformation;
      if(pose.version!=='native-animation-pose-snapshot/2'||!this.#actors.has(pose.instance)||actors.has(pose.instance)
        ||pose.committedTick!==expectedTick||pose.sourceHash!==this.#pins.poseSourceHash||!d
        ||d.constraintHash!==this.#pins.constraintHash||d.morphHash!==this.#pins.morphHash||d.morphBaseHash!==this.#pins.baseHash
        ||!d.morphWeights||Object.keys(d.morphWeights).length!==2||this.#pins.targetIds.some(id=>!Object.hasOwn(d.morphWeights,id))
        ||!pose.boneWorlds||Object.keys(pose.boneWorlds).length!==16)fail();
      const weights=this.#pins.targetIds.map(id=>d.morphWeights[id]!) as [number,number];
      if(weights.some(w=>typeof w!=='number'||!Number.isFinite(w)||w < -1||w > 1))fail();
      const worlds=new Map(this.#groups[0]!.boneIds.map(id=>[id,matrix(pose.boneWorlds[id],true)]));
      const palettes=this.#groups.map((group,groupIndex)=>{
        const values=new Float32Array(256);
        for(let i=0;i<16;i++){
          const world=worlds.get(group.boneIds[i]!)!,prior=priorWorlds[groupIndex]![i];
          if(prior&&world.every((value,lane)=>Object.is(value,prior[lane]))){
            const packed=priorPalettes[groupIndex]![i]!;
            for(let lane=0;lane<16;lane++)values[i*16+lane]=packed[i*16+lane]!;
            jointMatrices++;continue;
          }
          multiplyAnimationMatricesInto(group.inverseMesh,world,first);
          let m=multiplyAnimationMatricesInto(first,group.inverseBinds[i]!,second);
          if(group.bind)m=multiplyAnimationMatricesInto(second,group.bind,first);
          for(let lane=0;lane<16;lane++)if(!Number.isFinite(Math.fround(m[lane])))fail();values.set(m,i*16);jointMatrices++;
          priorWorlds[groupIndex]![i]=world;priorPalettes[groupIndex]![i]=values;
        }
        return new Uint8Array(values.buffer);
      });
      actors.set(pose.instance,{palettes,weights});
    }
    const skinGroups=new Map(this.#skinGroups),groups=this.#groups.length,pins=this.#pins,boneIds=this.#groups.map(g=>g.boneIds);
    // Returned functions capture only the owned current frame, never caller DTOs.
    const frame=Object.freeze({tick:expectedTick,report:()=>({actors:actors.size,palettes:actors.size*groups,jointMatrices,bytes:actors.size*groups*1024,
      poseSamples:0,sourceReads:0,resourceParses:0}),
      matchesPins(value:NativeControllerPalettePins){return value.poseSourceHash===pins.poseSourceHash&&value.constraintHash===pins.constraintHash
        &&value.morphHash===pins.morphHash&&value.baseHash===pins.baseHash&&value.targetIds.length===2&&value.targetIds.every((id,i)=>id===pins.targetIds[i]);},
      matchesBoneIds(skinId:string,ids:readonly string[]){const group=skinGroups.get(skinId);return group!==undefined&&ids.length===16&&ids.every((id,i)=>id===boneIds[group]![i]);},
      packedPalette(instance:string,skinId:string):Uint8Array{const actor=actors.get(instance),group=skinGroups.get(skinId);if(!actor||group===undefined)fail();return actor.palettes[group]!.slice();},
      morphWeights(instance:string):[number,number]{const actor=actors.get(instance);if(!actor)fail();return [...actor.weights];}});
    const canonical=new Map<number,string>(),identities=new Map<string,string>();
    for(const[id,group]of skinGroups){if(!canonical.has(group))canonical.set(group,id);identities.set(id,canonical.get(group)!);}
    frameSkinGroups.set(frame,identities);frames.add(frame);return frame;
  }
}
