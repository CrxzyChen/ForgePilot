import { ProjectError } from '../contracts/project.ts';
import { PlayerSaveStore } from './player-save-store.ts';

export type NativePhysicsTransfer = {
  version: 'native-physics-transfer/1'; base64: string;
} | {
  version: 'native-physics-transfer/2'; base64: string;
  regions: {id:string;base64:string}[];
};

type Envelope = {
  version: 'native-physics-persistent-save/1';
  projectRevision: string;
  scene: string;
  checkpoint: NativePhysicsTransfer;
};
function transfer(value: unknown): NativePhysicsTransfer {
  const fail = (): never => {throw new ProjectError('NATIVE_PHYSICS_SAVE_FORMAT','Invalid physical checkpoint transfer.');};
  const record = (v:unknown):Record<string,unknown> => v && typeof v==='object' && !Array.isArray(v) ? v as Record<string,unknown> : fail();
  const item=record(value);
  const parts=item.version==='native-physics-transfer/1' ? [] : item.version==='native-physics-transfer/2' && Array.isArray(item.regions)
    && item.regions.length>0 && item.regions.length<=256 ? item.regions : fail();
  if(Object.keys(item).sort().join(',')!==(item.version==='native-physics-transfer/1'?'base64,version':'base64,regions,version'))fail();
  let total=0;const ids=new Set<string>();
  const base64=(v:unknown)=>{
    if(typeof v!=='string'||v.length===0)fail();
    const s=v as string;total+=s.length;
    if(total>128*1024*1024||Buffer.from(s,'base64').toString('base64')!==s)fail();
  };
  base64(item.base64);
  for(const part of parts){const p=record(part);
    if(Object.keys(p).sort().join(',')!=='base64,id'||typeof p.id!=='string'||p.id.length>256
      ||!/^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(p.id)||ids.has(p.id))fail();
    ids.add(p.id as string);base64(p.base64);
  }
  return value as NativePhysicsTransfer;
}

export function createNativePhysicsSave(
  checkpoint: unknown,
  revision: string,
  scene: string,
): Envelope {
  return {
    version: 'native-physics-persistent-save/1',
    projectRevision: revision,
    scene,
    checkpoint: transfer(checkpoint),
  };
}
export function readNativePhysicsSave(
  data: unknown,
  revision: string,
  scene: string,
): NativePhysicsTransfer {
  const value = data as Partial<Envelope> | null;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !==
      'checkpoint,projectRevision,scene,version' ||
    value.version !== 'native-physics-persistent-save/1'
  )
    throw new ProjectError(
      'NATIVE_PHYSICS_SAVE_FORMAT',
      'Unsupported physical save envelope.',
    );
  if (value.projectRevision !== revision || value.scene !== scene)
    throw new ProjectError(
      'NATIVE_SAVE_REVISION_CONFLICT',
      'Physical save source or scene differs.',
    );
  return transfer(value.checkpoint);
}
/** Host-only composition. Paths never enter guest SDK or process commands.
 * Reading is not engine admission: pass the returned transfer to restore_physics.
 */
export class NativePhysicsSaveStore {
  readonly #store: PlayerSaveStore;
  readonly #revision: string;
  readonly #scene: string;
  constructor(root: string, gameId: string, revision: string, scene: string) {
    if (!/^[a-f0-9]{64}$/.test(revision) || !scene || scene.length > 256)
      throw new ProjectError(
        'NATIVE_PHYSICS_SAVE_IDENTITY',
        'Expected a project revision and scene identity.',
      );
    this.#store = new PlayerSaveStore(root, gameId);
    this.#revision = revision;
    this.#scene = scene;
  }
  write(slot: string, checkpoint: NativePhysicsTransfer): { sha256: string } {
    return this.#store.write(
      slot,
      1,
      createNativePhysicsSave(checkpoint, this.#revision, this.#scene),
    );
  }
  read(slot: string): NativePhysicsTransfer | null {
    const result = this.#store.read(slot);
    if (result.status === 'missing') return null;
    if (result.dataVersion !== 1)
      throw new ProjectError(
        'NATIVE_PHYSICS_SAVE_FORMAT',
        'Unsupported physical save version.',
      );
    return readNativePhysicsSave(result.data, this.#revision, this.#scene);
  }
}
