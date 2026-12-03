import type { NativeControllerRenderPort, NativeRenderSelection } from '../contracts/native-render-project.ts';
import type { NativeControllerResourceCatalog } from '../contracts/native-controller-resources.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';
import type { NativeAnimationPoseObservation } from '../contracts/native-animation-pose.ts';
import type { ProjectionWorld } from '../contracts/session-projection-ports.ts';
import type { RuntimeAssetReference, RuntimeSessionId } from '../contracts/runtime-session-protocol.ts';
import type { NativeWorldChanges } from '../contracts/session-data.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import { ProjectError } from '../contracts/project.ts';
import { copyNativeAnimationPoseRequests, isOwnedNativeAnimationPoseObservation } from '../resource-validation/native-animation-pose.ts';
import { NativeRenderProjection } from './native-render-projection.ts';
import type {NativeControllerAttachments} from '../contracts/native-controller-attachments.ts';
import type {AnimationMatrix} from '../contracts/animation-bindings.ts';
import {copyNativeControllerAttachments,attachmentMatrix,attachmentError} from '../resource-validation/native-controller-attachments.ts';
import {multiplyAnimationMatrices} from '../engine-math/animation-math.ts';
import {ownNativeControllerResourceCatalog,composeNativeControllerRender,isOwnedNativeControllerRender} from '../resource-validation/native-controller-render.ts';

function immutable<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

/** Carries committed engine poses; never evaluates clips, graphs, constraints or vertices. */
export class NativeControllerRenderProjection implements NativeControllerRenderPort {
  readonly controllerVersion = 'native-controller-render/1' as const;
  readonly poseRequestsBeforeUpdate = true;
  readonly advanceControllerVersion = 'native-advance-controller/1' as const;
  readonly committedPoseSelection: readonly import('../contracts/native-animation-pose.ts').NativeAnimationPoseSelection[];
  readonly #base: NativeRenderProjection;
  readonly #catalog: NativeControllerResourceCatalog;
  readonly #bindings: NativeAnimationSource['bindings'];
  readonly #scene: SceneDocument;
  readonly #resources: RuntimeAssetReference[];
  readonly #rendering: NativeRenderSelection;
  #observation: NativeAnimationPoseObservation | undefined;
  #controllerPacket: NonNullable<import('../contracts/runtime-session-protocol.ts').RuntimeRenderSnapshot['payload']['controller']> | undefined;
  readonly #attachments:NativeControllerAttachments|undefined;
  #attachmentMatrices=new Map<string,AnimationMatrix>();
  constructor(scene: SceneDocument, world: ProjectionWorld, resources: RuntimeAssetReference[],
    rendering: NativeRenderSelection, catalog: NativeControllerResourceCatalog,
    bindings: NativeAnimationSource['bindings'], base?: NativeRenderProjection, attachments?:NativeControllerAttachments) {
    this.#base = base ?? new NativeRenderProjection(scene, world, resources, rendering);
    this.#scene = scene;
    this.#resources = resources;
    this.#rendering = rendering;
    this.#catalog = ownNativeControllerResourceCatalog(catalog);
    this.#bindings = immutable(structuredClone(bindings));
    this.committedPoseSelection = immutable(bindings.map(binding => ({instance: binding.id, sourceHash: this.#catalog.poseSourceHash})));
    this.#attachments=attachments?immutable(copyNativeControllerAttachments(attachments)):undefined;
    if (bindings.length > 32 || new Set(bindings.map(b => b.id)).size !== bindings.length)
      throw new ProjectError('NATIVE_CONTROLLER_RENDER_INVALID', 'Invalid controller actor catalog.');
    this.poseRequests(world);
  }
  get work() { return this.#base.work; }
  get committedPoseCatalog() { return this.#catalog; }
  get error() { return this.#base.error; }
  recreate(world: ProjectionWorld): NativeControllerRenderPort {
    return new NativeControllerRenderProjection(this.#scene, world, this.#resources, this.#rendering,
      this.#catalog, this.#bindings, this.#base.recreate(world),this.#attachments);
  }
  update(world: ProjectionWorld, changes: NativeWorldChanges) {
    this.#observation = undefined;
    this.#controllerPacket = undefined;
    this.#attachmentMatrices.clear();
    this.#base.update(world, changes);
  }
  poseRequests(world: ProjectionWorld) {
    return copyNativeAnimationPoseRequests(this.#bindings.map(binding => {
      const m = world.objectPresentation(binding.key.object)?.matrix3d;
      if (!m) throw new ProjectError('NATIVE_CONTROLLER_RENDER_INVALID', 'Controller actor world is unavailable.');
      return {instance:binding.id,sourceHash:this.#catalog.poseSourceHash,
        actorWorld:[m[0],m[1],m[2],0,m[3],m[4],m[5],0,m[6],m[7],m[8],0,m[9],m[10],m[11],1]};
    }));
  }
  acceptPoses(observation: NativeAnimationPoseObservation) {
    this.#accept(observation);
  }
  acceptControllerPacket(packet: NonNullable<import('../contracts/runtime-session-protocol.ts').RuntimeRenderSnapshot['payload']['controller']>) {
    if (!isOwnedNativeControllerRender(packet) || packet.catalog !== this.#catalog)
      throw new ProjectError('NATIVE_CONTROLLER_RENDER_INVALID', 'Unadmitted controller transport.');
    this.#accept(packet.observation, packet);
  }
  #accept(observation: NativeAnimationPoseObservation, packet?: NonNullable<import('../contracts/runtime-session-protocol.ts').RuntimeRenderSnapshot['payload']['controller']>) {
    if (observation.actors.length !== this.#bindings.length || observation.actors.some((p,i) =>
      p.version !== 'native-animation-pose-snapshot/2' || p.instance !== this.#bindings[i]!.id
      || p.sourceHash !== this.#catalog.poseSourceHash || p.committedTick !== observation.tick
      || p.deformation?.constraintHash !== this.#catalog.constraintHash
      || p.deformation.morphHash !== this.#catalog.morphHash || p.deformation.morphBaseHash !== this.#catalog.baseHash))
      throw new ProjectError('NATIVE_CONTROLLER_RENDER_INVALID', 'Committed controller pins do not match admitted resources.');
    const matrices=new Map<string,AnimationMatrix>(),actors=new Map(observation.actors.map(p=>[p.instance,p]));
    for(const b of this.#attachments?.bindings??[]){const p=actors.get(b.instance);if(!p||p.socketId!==b.socketId)attachmentError(b.instance+'/'+b.object+': committed socket unavailable.');
      matrices.set(b.object,immutable(attachmentMatrix(multiplyAnimationMatrices(p.socketWorld,b.localMatrix))));}
    this.#observation = packet || isOwnedNativeAnimationPoseObservation(observation)
      ? observation : immutable(structuredClone(observation));
    this.#controllerPacket = packet;
    this.#attachmentMatrices=matrices;
  }
  snapshot(sessionId: RuntimeSessionId, generation: number, sequence: number, tick: number) {
    const observation = this.#observation;
    if (!observation || observation.session !== sessionId || observation.tick !== tick) return undefined;
    const frame = this.#base.snapshot(sessionId,generation,sequence,tick);
    if (!frame) return undefined;
    const seen=new Set<string>();
    const drawables=this.#attachmentMatrices.size?frame.payload.drawables.map(d=>{const m=this.#attachmentMatrices.get(d.objectId);if(!m)return d;
      if(seen.has(d.objectId)||d.space!=='3d'||d.primitive!=='mesh3d')attachmentError(d.objectId+': ambiguous attachment drawable.');seen.add(d.objectId);
      return Object.freeze({...d,worldMatrix:m,transform3d:Object.freeze({position:[m[12],m[13],m[14]] as const,rotation:[0,0,0,1] as const,scale:[1,1,1] as const})});}):frame.payload.drawables;
    if(seen.size!==this.#attachmentMatrices.size)attachmentError('Missing committed attachment drawables.');
    return Object.freeze({...frame,payload:Object.freeze({...frame.payload,drawables,
      controller:this.#controllerPacket ?? composeNativeControllerRender(this.#catalog,observation)})});
  }
}
