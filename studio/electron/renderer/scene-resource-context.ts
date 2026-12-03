import { validateReflectionProbeSelection } from '../../resource-validation/native-reflection-probes.ts';
import { validateCameraExposureSelection } from '../../resource-validation/native-camera-exposure.ts';
import { readNativeResourceCatalog } from '../../compiler/native-resource-catalog.ts';
import { parseNativeRenderSelection } from '../../resource-validation/native-render-policy.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS as LIMITS, sceneResourceRenderSelection, type SceneResourceContext } from '../../contracts/scene-resource-context.ts';
import { validateLightProbeSelection } from '../../resource-validation/native-light-probes.ts';

const pathValid=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=1024&&!/[\\:\p{Cc}]/u.test(v)&&!v.startsWith('.aigame/')&&v.split('/').every(p=>p!==''&&p!=='.'&&p!=='..');
const hashValid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const fail=()=>Error('SCENE_RESOURCE_CONTEXT_PROTOCOL: 场景资源上下文不匹配，请刷新预览。');
/** Bind detached metadata to the saved authored scene; drag transforms reuse this context. */
export async function verifySceneResourceContext(value:unknown,path:string,sceneText:string,current:()=>boolean):Promise<SceneResourceContext|null> {
  if(!current())return null;
  const data=structuredClone(value) as SceneResourceContext;
  if(!data||new TextEncoder().encode(JSON.stringify(data)).length>LIMITS.returnedBytes||data.format!=='scene-resource-context/1'||!data.source||data.source.path!==path||!hashValid(data.source.rawSha256)||!hashValid(data.source.jsonSha256)||!/^game-project\/(?:[2-9]|10)$/u.test(data.version)||!['BOUND','UNBOUND'].includes(data.state)||!Array.isArray(data.resources)||!Array.isArray(data.dependencies)||data.dependencies.length>LIMITS.manifests+3)throw fail();
  if(data.state==='BOUND'?!pathValid(data.manifest):data.manifest!==null||data.resources.length!==0||data.rendering!==null)throw fail();
  if(data.rendering===undefined)throw fail();
  if(data.rendering!==null)parseNativeRenderSelection(sceneResourceRenderSelection(data),data.version);
  const bytes=new TextEncoder().encode(sceneText);if(bytes.length>LIMITS.sceneBytes)throw fail();
  const scene=JSON.parse(sceneText);
  if(scene.id!==data.source.sceneId||scene.schemaVersion!=='2.0.0-alpha.1')throw fail();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!current())return null;if(digest!==data.source.jsonSha256)throw Error('SCENE_RESOURCE_CONTEXT_STALE: 场景文件已变化，请刷新预览。');
  if(data.resources.length)readNativeResourceCatalog('declared-catalog',data.version,()=>JSON.stringify({version:sceneResourceRenderSelection(data)?.localReflections?'native-resource-catalog/5':sceneResourceRenderSelection(data)?.lightProbes?'native-resource-catalog/4':'native-resource-catalog/3',resources:data.resources}));
  validateLightProbeSelection(scene,data.resources,sceneResourceRenderSelection(data));
  validateReflectionProbeSelection(scene,data.resources,sceneResourceRenderSelection(data));
  validateCameraExposureSelection(scene,sceneResourceRenderSelection(data));
  const paths=new Set<string>();let total=0;
  for(const d of data.dependencies){if(!d||!pathValid(d.path)||paths.has(d.path)||!hashValid(d.sha256)||!Number.isSafeInteger(d.bytes)||d.bytes<0||d.bytes>(d.path===path?LIMITS.sceneBytes:LIMITS.metadataFileBytes))throw fail();paths.add(d.path);total+=d.bytes;}
  if(total>LIMITS.metadataBytes||!data.dependencies.some(d=>d.path===path&&d.sha256===data.source.rawSha256)||!paths.has('scripts/runtime.json')||(data.manifest!==null&&!paths.has(data.manifest)))throw fail();
  return current()?data:null;
}
