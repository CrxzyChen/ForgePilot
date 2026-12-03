import type {ViewportWorkerResources,ViewportWorkerFrame,ViewportWorkerIdentity} from './viewport-worker-content.ts';
import type {ViewportWorkerImages} from './viewport-worker-images.ts';
import type {WebGl3DInput,webGlSelectedAnimationWork,webGlVisibilityLastFrameWork} from './webgl3d-renderer.ts';
import type {ViewportWorkerPicture} from './viewport-worker-presenter.ts';

export type ViewportWorkerView = Pick<WebGl3DInput,'width'|'height'|'pixelRatio'|'showBounds'|'weightBoneId'|'collectHitRegions'|'editorNavigation'|'inputPresentationRevision'> & {selected2d:boolean};
export type ViewportWorkerSubmission = {submission:number;frame?:ViewportWorkerFrame;view:ViewportWorkerView};
export type ViewportWorkerCommand = {version:'viewport-worker-channel/1';epoch:number} & (
  {kind:'init';identity:ViewportWorkerIdentity;resources:ViewportWorkerResources;images:ViewportWorkerImages;preparation?:'before-host-ack/1'|'draw-before-host-ack/1'}|
  {kind:'prepare-next';serial:number;value:ViewportWorkerSubmission}|
  {kind:'submit';value:ViewportWorkerSubmission}|{kind:'ack';serial:number;next?:ViewportWorkerSubmission}|{kind:'close'}
);
export type ViewportWorkerReply = {version:'viewport-worker-channel/1';epoch:number} & (
  {kind:'ready'}|
  {kind:'picture';picture:Omit<ViewportWorkerPicture,'snapshot'> & {sessionId:string;generation:number;sequence:number;tick:number};
    context:{attributes:WebGLContextAttributes|null;lost:boolean;width:number;height:number};
    work:ReturnType<typeof webGlSelectedAnimationWork>;visibility:ReturnType<typeof webGlVisibilityLastFrameWork>}|
  {kind:'closed';frames:number;submissions:number;pictures:number;resources:{models:number;animations:number;bitmaps:number;bytes:number};images:{images:number;bitmaps:number;bytes:number}}|
  {kind:'failed';message:string}
);
