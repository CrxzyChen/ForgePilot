import { prepareCameraSurface } from './build-camera-surface.ts';
import { verifySourceHandoff } from './source-handoff.ts';
import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createNativePlayerPackagePreparer, fitsPlayerStaging } from './player-build-service.ts';
import { readProjectManifest } from '../project/project-schema.ts';
import { runtimeProjectRevision } from '../runtime-host/runtime-input-log.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ProjectError } from '../contracts/project.ts';
import {previewCompileDiagnostics} from './native-preview-diagnostics.ts';
import {prepareBuildMeshLod,stageMeshLodDelivery} from './build-static-mesh-lod.ts';
import {prepareShadowFocus} from './build-shadow-focus.ts';

if (!parentPort) throw Error('Player diagnostic preparation requires an owner.');
const port = parentPort;
let projectRevision:string|null=null;
async function runPreparation() {
try {
  const { root, scratch, executable, uiFontPath, purpose, scene, source } = workerData as { root: string; scratch: string; executable: string; uiFontPath?: string; purpose?: 'preview'; scene?: string; source?: unknown };
  const revision = runtimeProjectRevision(root), manifest = readProjectManifest(join(root, 'project.aigame.json'));
  projectRevision=revision;
  verifySourceHandoff(root, source);
  const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: executable, uiFontPath }, purpose === 'preview');
  if (scene !== undefined && purpose !== 'preview') throw new ProjectError('PLAYER_PREPARE_SELECTION', 'Scene selection requires the ordinary preview owner.');
  const prepared = prepare(root, { id: manifest.id, name: manifest.name, version: purpose === 'preview' ? 'development' : 'diagnostic' }, scene ?? manifest.entry.scene, manifest.engine.version);
  const files = new Map<string, string>();
  const add = (path: string, hash: string) => {
    if (files.has(path) && files.get(path) !== hash) throw new ProjectError('PLAYER_DIAGNOSTIC_RESOURCE_STALE', 'Conflicting compiled resources.');
    files.set(path, hash);
  };
  for (const resource of prepared.resources) add(resource.projectPath, resource.derivedHash ?? resource.sourceHash);
  const catalog = new Set(files.keys());
  const catalogLimit = purpose === 'preview' ? prepared.payload.runtime.resourceBudget.limits.catalogSourceBytes : undefined;
  for (const file of prepared.animationClosure.files) add(file.path, file.sha256);
  if (prepared.fontClosure) for (const file of prepared.fontClosure.files) add(file.path, file.sha256);
  if (files.size > 4096) throw new ProjectError('PLAYER_DIAGNOSTIC_RESOURCE_LIMIT', 'Too many copied resources.');
  let bytes = 0, supplementalBytes = 0;
  for (const [path, hash] of files) {
    assertModelTransactionPaths(root, [path]);
    const source = join(root, path), stat = statSync(source);
    if (!catalog.has(path)) supplementalBytes += stat.size;
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024 || !fitsPlayerStaging(bytes + stat.size, supplementalBytes, catalogLimit))
      throw new ProjectError('PLAYER_DIAGNOSTIC_RESOURCE_LIMIT', 'Diagnostic resource staging exceeds budget.');
    const data = readFileSync(source);
    if (data.length !== stat.size || createHash('sha256').update(data).digest('hex') !== hash)
      throw new ProjectError('PLAYER_DIAGNOSTIC_RESOURCE_STALE', 'Resource changed during preparation.');
    const target = join(scratch, path); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, data, { flag: 'wx' }); bytes += data.length;
  }
  if(purpose==='preview') {
    const checkCameraSurface = prepareCameraSurface(root, prepared.payload);
    const checkFocus=prepareShadowFocus(root,prepared.payload);
    const lod=await prepareBuildMeshLod(root,prepared.resources,prepared.payload,
      new Set(prepared.animationClosure.files.map(f=>f.path)));
    for(const item of lod.outputs.values()) bytes+=item.delta.length;
    if(!fitsPlayerStaging(bytes,supplementalBytes,catalogLimit) || files.size+lod.outputs.size>4096) throw new ProjectError('PLAYER_DIAGNOSTIC_RESOURCE_LIMIT','Preview geometry staging exceeds budget.');
    stageMeshLodDelivery(scratch,lod.outputs);
    lod.checkPolicy();checkFocus();
    checkCameraSurface();
  }
  const payload = JSON.stringify(prepared.payload);
  if (Buffer.byteLength(payload) > 64 * 1024 * 1024) throw new ProjectError('PLAYER_DIAGNOSTIC_PACKAGE_LIMIT', 'Diagnostic package exceeds budget.');
  if (runtimeProjectRevision(root) !== revision) throw new ProjectError('PLAYER_DIAGNOSTIC_PROJECT_STALE', 'Project changed during preparation.');
  writeFileSync(join(scratch, 'player.json'), payload, { flag: 'wx' });
  port.postMessage({ projectRevision: revision, copiedFiles: files.size, copiedBytes: bytes,
    ...(purpose === 'preview' ? { supplementalBytes, catalogSourceBytes: catalogLimit } : {}) });
} catch (error) {
  port.postMessage({ error: { code: error instanceof ProjectError ? error.code : 'PLAYER_DIAGNOSTIC_PREPARE', message: error instanceof Error ? error.message.slice(0, 1024) : 'Diagnostic preparation failed.', ...(workerData.purpose==='preview'?{diagnostics:previewCompileDiagnostics(error),projectRevision}: {}) } });
} finally { port.close(); }
}
void runPreparation();
