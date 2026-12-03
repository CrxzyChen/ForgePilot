import {readPlayerAnimationUploadResource} from '../workspace/player-animation-upload-source.ts';
import type {AnimationUploadSourceVerification} from '../contracts/native-player-animation-upload-source.ts';
import {readPlayerFrameImageResource} from '../workspace/player-frame-image-source.ts';
import type {FrameImageSourceVerification} from '../contracts/native-player-frame-image-source.ts';
import { readPlayerControllerUploadResource } from '../workspace/player-controller-upload-source.ts';
import type { ControllerUploadSourceVerification } from '../contracts/native-player-controller-upload-source.ts';
import type { MeshUploadResourceTarget } from '../contracts/native-player-mesh-upload-source.ts';
import { readPlayerMeshUploadResource } from '../workspace/player-mesh-upload-source.ts';
import { ProjectError } from '../contracts/project.ts';
import type { StaticUploadSourceTarget } from '../contracts/native-player-static-upload-source.ts';
import { readPlayerStaticUploadSource } from '../workspace/player-static-upload-source.ts';
import { inspectModelImageAsync } from '../model/model-image-inspection.ts';

export type StaticUploadResource = {
  format: 'static-upload-resource/1'; target: StaticUploadSourceTarget;
  contentSha256: string; bytes: number; assetKind: 'image' | 'mesh'; data: Uint8Array;
  image: { mime: 'image/png' | 'image/jpeg'; width: number; height: number } | null;
};
export type MeshUploadResource = Omit<StaticUploadResource, 'format' | 'target'> & { format: 'mesh-upload-resource/1'; target: MeshUploadResourceTarget };
export type ControllerUploadResource = Omit<ControllerUploadSourceVerification,'format'|'sessionId'> & {format:'controller-upload-resource/1';data:Uint8Array};
export type AnimationUploadResource=Omit<AnimationUploadSourceVerification,'format'|'sessionId'> & {format:'animation-upload-resource/1';data:Uint8Array};
export type FrameImageUploadResource=Omit<FrameImageSourceVerification,'format'|'sessionId'> & {format:'frame-image-upload-resource/1';data:Uint8Array;image:{mime:'image/png'|'image/jpeg';width:number;height:number}};
/** No queue: one bounded binary read/inspection, tied to the active workspace. */
export class StaticUploadResourceReader {
  #busy = false;
  async readAnimation(root:string,target:unknown,current:()=>boolean):Promise<AnimationUploadResource>{
    if(this.#busy)throw new ProjectError('STATIC_UPLOAD_RESOURCE_BUSY','已有资源正在读取。');
    const assertCurrent=()=>{if(!current())throw new ProjectError('WORKSPACE_CHANGED','资源所属项目或诊断会话已切换。');};
    this.#busy=true;
    try{assertCurrent();const resource=await readPlayerAnimationUploadResource(root,target,assertCurrent);assertCurrent();return{format:'animation-upload-resource/1',...resource};}
    finally{this.#busy=false;}
  }
  async read(root: string, target: unknown, current: () => boolean, inspector: string): Promise<StaticUploadResource> {
    if (this.#busy) throw new ProjectError('STATIC_UPLOAD_RESOURCE_BUSY', '已有资源正在读取。');
    const assertCurrent = () => { if (!current()) throw new ProjectError('WORKSPACE_CHANGED', '资源所属项目已切换。'); };
    this.#busy = true;
    try {
      assertCurrent();
      const resource = await readPlayerStaticUploadSource(root, target, assertCurrent);
      assertCurrent();
      let image: StaticUploadResource['image'] = null;
      if (resource.assetKind === 'image') {
        const mime = /\.png$/iu.test(resource.target.resource.path) ? 'image/png' as const : 'image/jpeg' as const;
        const inspected = await inspectModelImageAsync(resource.data, mime, inspector);
        assertCurrent();
        image = { mime, width: inspected.width, height: inspected.height };
      }
      return { format: 'static-upload-resource/1', ...resource, image };
    } finally { this.#busy = false; }
  }
  async readMesh(root: string, target: unknown, current: () => boolean, inspector: string): Promise<MeshUploadResource> {
    if (this.#busy) throw new ProjectError('STATIC_UPLOAD_RESOURCE_BUSY', '已有资源正在读取。');
    const assertCurrent = () => { if (!current()) throw new ProjectError('WORKSPACE_CHANGED', '资源所属项目已切换。'); };
    this.#busy = true;
    try {
      assertCurrent();
      const resource = await readPlayerMeshUploadResource(root, target, assertCurrent);
      let image: MeshUploadResource['image'] = null;
      if (resource.assetKind === 'image') {
        const mime = /\.png$/iu.test(resource.target.resource.path) ? 'image/png' as const : 'image/jpeg' as const;
        const inspected = await inspectModelImageAsync(resource.data, mime, inspector);
        assertCurrent(); image = { mime, width: inspected.width, height: inspected.height };
      }
      assertCurrent();
      return { format: 'mesh-upload-resource/1', target: resource.target, contentSha256: resource.contentSha256, bytes: resource.bytes, assetKind: resource.assetKind, data: resource.data, image };
    } finally { this.#busy = false; }
  }

  async readFrameImage(root:string,target:unknown,current:()=>boolean,inspector:string):Promise<FrameImageUploadResource>{
    if(this.#busy)throw new ProjectError('STATIC_UPLOAD_RESOURCE_BUSY','已有资源正在读取。');
    const assertCurrent=()=>{if(!current())throw new ProjectError('WORKSPACE_CHANGED','资源所属项目已切换。');};
    this.#busy=true;
    try{
      assertCurrent();const resource=await readPlayerFrameImageResource(root,target,assertCurrent);assertCurrent();
      const mime=/\.png$/iu.test(resource.resolved.path)?'image/png' as const:'image/jpeg' as const;
      const inspected=await inspectModelImageAsync(resource.data,mime,inspector);assertCurrent();
      return{format:'frame-image-upload-resource/1',...resource,image:{mime,width:inspected.width,height:inspected.height}};
    }finally{this.#busy=false;}
  }
  async readController(root:string,target:unknown,current:()=>boolean):Promise<ControllerUploadResource>{
    if(this.#busy)throw new ProjectError('STATIC_UPLOAD_RESOURCE_BUSY','已有资源正在读取。');
    const assertCurrent=()=>{if(!current())throw new ProjectError('WORKSPACE_CHANGED','资源所属项目已切换。');};
    this.#busy=true;
    try{assertCurrent();const resource=await readPlayerControllerUploadResource(root,target,assertCurrent);assertCurrent();return {format:'controller-upload-resource/1',...resource};}
    finally{this.#busy=false;}
  }

}
