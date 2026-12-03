import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { NATIVE_RESOURCE_LIMITS } from '../compiler/native-resource-catalog.ts';
import { scratchDirectory } from './workspace-storage.mjs';
import { bindRootCover, bindInstancedDetail, bindStaticMeshDetail, cookStaticMeshLod, type MeshLodRule } from './static-mesh-lod-cook.ts';

const format = 'static-mesh-lod-cook/3-meshopt1.3.0';
const hash = (data: Buffer | string) =>
  createHash('sha256').update(data).digest('hex');
type Detail = {path:string; sha256:string; sourceHash:string};
type GeneratedRule = MeshLodRule & { resources?: string[]; resourcePatterns?: string[]; detailMesh?:Detail; levels?:never };
type AuthoredRule = { levels:'authored' | 'authored-instances' | 'authored-instance-variants' | 'authored-cover'; resources:string[]; resourcePatterns?:never; detailMesh:Detail };
type Rule = GeneratedRule | AuthoredRule;
type Handoff = { object: string; resources: [string, string] };
type Entry = {
  inputHash: string;
  hash: string;
  delta: Buffer;
  inputBytes: number;
  outputBytes: number;
};

export function stageMeshLodDelivery(gameRoot:string, outputs:ReadonlyMap<string,Entry>) {
  if(!outputs.size) return;
  const directory=join(gameRoot,'render-lod');
  mkdirSync(directory,{recursive:true});
  for(const entry of outputs.values())
    writeFileSync(join(directory,entry.hash+'.indices'),entry.delta,{flag:'wx'});
}
type Native = {
  resources?: RuntimeAssetReference[];
  scene_catalog?: Record<string, { native: Native; scene: Scene }>;
};
type Scene = {
  objects?: { id?: string; components: { type: string; data: Record<string, unknown> }[] }[];
};
function readPolicy(root: string) {
  const location = join(root, 'build', 'static-mesh-lod.json');
  const file = lstatSync(location, { throwIfNoEntry: false });
  if (!file) return '';
  if (!file.isFile() || file.isSymbolicLink() || file.size > 65536)
    throw Error('AUTO_LOD_INVALID_POLICY_FILE');
  return readFileSync(location, 'utf8');
}

function parsePolicy(raw: string): { rules: Rule[]; handoffs: Handoff[] } {
  if (!raw) return { rules: [], handoffs: [] };
  const data = JSON.parse(raw);
  const paired = data?.version === 'static-mesh-lod-policy/7';
  if (
    !data ||
    (!paired && !['static-mesh-lod-policy/1','static-mesh-lod-policy/2','static-mesh-lod-policy/3','static-mesh-lod-policy/4','static-mesh-lod-policy/5','static-mesh-lod-policy/6'].includes(data.version)) ||
    !Array.isArray(data.rules) ||
    Object.keys(data).some((k) => !['version', 'rules'].includes(k) && !(paired && k === 'handoffs'))
  )
    throw Error('AUTO_LOD_INVALID_POLICY');
  if (paired && (!Array.isArray(data.handoffs) || data.handoffs.length < 1 || data.handoffs.length > 512))
    throw Error('AUTO_LOD_INVALID_HANDOFF');
  for (const pair of data.handoffs ?? []) {
    if (!pair || Object.keys(pair).some(k => k !== 'object' && k !== 'resources') ||
        typeof pair.object !== 'string' || !pair.object.length || Buffer.byteLength(pair.object) > 256 ||
        !Array.isArray(pair.resources) || pair.resources.length !== 2 || pair.resources[0] === pair.resources[1] ||
        !pair.resources.every((id: unknown) => typeof id === 'string' && id.length > 0))
      throw Error('AUTO_LOD_INVALID_HANDOFF');
  }
  const ids = new Set<string>();
  for (const rule of data.rules) {
    const revision = Number(data.version.slice('static-mesh-lod-policy/'.length));
    const authored = (revision >= 3 && rule?.levels === 'authored') ||
      (revision >= 4 && rule?.levels === 'authored-instances') ||
      (revision >= 5 && rule?.levels === 'authored-cover') ||
      (revision >= 6 && rule?.levels === 'authored-instance-variants');
    if (
      !rule ||
      Object.keys(rule).some(
        (k) =>
          !(authored ? ['resources', 'levels', 'detailMesh'] : [
            'resources',
            'resourcePatterns',
            'transitionMeters',
            'maxRelativeError',
            'farTriangleRatio',
            'minSilhouetteOverlap',
            ...(data.version!=='static-mesh-lod-policy/1'?['detailMesh']:[]),
          ]).includes(k),
      ) ||
      (authored && !rule.detailMesh) ||
      (rule.detailMesh!==undefined && (!rule.detailMesh || rule.resources?.length!==1 ||
        Object.keys(rule.detailMesh).some(k=>!['path','sha256','sourceHash'].includes(k)) ||
        typeof rule.detailMesh.path!=='string' || !/^assets\/imported\/[A-Za-z0-9_.-]+\.glb$/.test(rule.detailMesh.path) ||
        ![rule.detailMesh.sha256,rule.detailMesh.sourceHash].every(h=>typeof h==='string' && /^[a-f0-9]{64}$/.test(h)))) ||
      (rule.minSilhouetteOverlap !== undefined &&
        (!Number.isFinite(rule.minSilhouetteOverlap) ||
          rule.minSilhouetteOverlap <= 0 ||
          rule.minSilhouetteOverlap > 1)) ||
      (rule.resources === undefined) ===
        (rule.resourcePatterns === undefined) ||
      (rule.resources !== undefined &&
        (!Array.isArray(rule.resources) || !rule.resources.length)) ||
      (rule.resourcePatterns !== undefined &&
        (!Array.isArray(rule.resourcePatterns) ||
          !rule.resourcePatterns.length ||
          !rule.resourcePatterns.every(
            (p: unknown) =>
              typeof p === 'string' &&
              p.length <= 160 &&
              /^mesh:[a-zA-Z0-9_*.-]+$/.test(p),
          ))) ||
      (!authored && (!Array.isArray(rule.transitionMeters) ||
      rule.transitionMeters.length !== 2 ||
      !rule.transitionMeters.every(Number.isFinite) ||
      rule.transitionMeters[0] <= 0 ||
      rule.transitionMeters[1] <= rule.transitionMeters[0] ||
      rule.transitionMeters[1] > 100000 ||
      !Number.isFinite(rule.farTriangleRatio) ||
      rule.farTriangleRatio <= 0 ||
      rule.farTriangleRatio >= 1 ||
      !Number.isFinite(rule.maxRelativeError) ||
      rule.maxRelativeError <= 0 ||
      rule.maxRelativeError > 1))
    )
      throw Error('AUTO_LOD_INVALID_RULE');
    for (const id of rule.resources ?? []) {
      if (typeof id !== 'string' || !id || ids.has(id))
        throw Error('AUTO_LOD_AMBIGUOUS_RESOURCE');
      ids.add(id);
    }
  }
  return { rules: data.rules, handoffs: data.handoffs ?? [] };
}

export function parseMeshLodPolicy(raw: string): Rule[] {
  return parsePolicy(raw).rules;
}

// Bind only declared objects and exact admitted versions. A script remains
// free to select its active mesh from bounds, season, or gameplay state.
function bindHandoffs(pairs: Handoff[], scenes: { scene: Scene; native?: Native; runtime?: { native: Native } }[], protectedPaths: ReadonlySet<string>) {
  if (!pairs.length) return [];
  const catalogs = scenes.map(({scene, native, runtime}) => ({
    objects: new Map((scene.objects ?? []).map(obj => [obj.id, obj])),
    resources: new Map((native ?? runtime?.native)?.resources?.map(r => [String(r.id), r])),
  }));
  const claimed = new Map<string, Set<string>>();
  return pairs.map(({ object, resources }) => {
    let sourceHashes: string[] | undefined;
    for (const catalog of catalogs) {
      const obj = catalog.objects.get(object);
      if (!obj) continue;
      if (obj.components.filter(c => c.type === 'render:mesh3d').length !== 1 ||
          obj.components.some(c => c.type === 'render:mesh-lod' || c.type === 'render:animation' || c.type.startsWith('animation:')))
        throw Error('AUTO_LOD_HANDOFF_OBJECT: ' + object);
      const hashes = resources.map(id => {
        const mesh = catalog.resources.get(id);
        if (mesh?.kind !== 'mesh' || !mesh.projectPath.toLowerCase().endsWith('.glb') || protectedPaths.has(mesh.projectPath))
          throw Error('AUTO_LOD_HANDOFF_RESOURCE: ' + id);
        return mesh.derivedHash ?? mesh.sourceHash;
      });
      if (sourceHashes && hashes.some((hash, i) => hash !== sourceHashes![i]))
        throw Error('AUTO_LOD_HANDOFF_AMBIGUOUS: ' + object);
      sourceHashes = hashes;
    }
    if (!sourceHashes) throw Error('AUTO_LOD_HANDOFF_OBJECT: ' + object);
    const seen = claimed.get(object) ?? new Set<string>();
    for (const hash of sourceHashes) {
      if (seen.has(hash)) throw Error('AUTO_LOD_HANDOFF_AMBIGUOUS: ' + object);
      seen.add(hash);
    }
    claimed.set(object, seen);
    return { object, sourceHashes };
  });
}

// Resource IDs are case-sensitive. Host filesystem glob semantics differ on Windows.
function matchesResource(id: string, pattern: string) {
  const [prefix, ...parts] = pattern.split('*');
  if (!parts.length) return id === prefix;
  const suffix = parts.pop()!;
  if (!id.startsWith(prefix!) || !id.endsWith(suffix)) return false;
  let offset = prefix!.length;
  for (const part of parts) {
    const next = id.indexOf(part, offset);
    if (next < 0) return false;
    offset = next + part.length;
  }
  return offset <= id.length - suffix.length;
}

function resolveRules(rules: Rule[], resources: RuntimeAssetReference[]) {
  const meshes = resources
    .filter((r) => r.kind === 'mesh' && r.projectPath.endsWith('.glb'))
    .map((r) => String(r.id))
    .sort();
  const claimed = new Set<string>();
  return rules.map((rule) => {
    // A seasonal or newly imported member follows its family's policy on the next build.
    // The admitted IDs are case-sensitive on every build host, including Windows.
    const ids =
      rule.resources ??
      meshes.filter((id) =>
        rule.resourcePatterns!.some((pattern) => matchesResource(id, pattern)),
      );
    for (const id of ids) {
      if (claimed.has(id)) throw Error('AUTO_LOD_AMBIGUOUS_RESOURCE: ' + id);
      claimed.add(id);
    }
    return { ...rule, resources: ids };
  });
}

async function derive(bytes: Buffer, inputHash: string, rule: MeshLodRule) {
  const key = hash(
    JSON.stringify([
      format,
      inputHash,
      rule.farTriangleRatio,
      rule.maxRelativeError,
      rule.transitionMeters,
      rule.minSilhouetteOverlap,
    ]),
  );
  const entry = join(scratchDirectory('mesh-lod'), key + '.json');
  if (existsSync(entry)) {
    try {
      const cached = JSON.parse(readFileSync(entry, 'utf8'));
      const output = Buffer.from(cached.data, 'base64');
      if (
        cached.key === key &&
        hash(output) === cached.hash &&
        [
          cached.nearTriangles,
          cached.farTriangles,
          cached.worstRelativeError,
        ].every(Number.isFinite)
      )
        return {
          status: 'generated' as const,
          bytes: output,
          nearTriangles: Number(cached.nearTriangles),
          farTriangles: Number(cached.farTriangles),
          worstRelativeError: Number(cached.worstRelativeError),
        };
    } catch {
      /* Incomplete disposable entries are reproducible from the admitted source. */
    }
  }
  const result = await cookStaticMeshLod(bytes, rule);
  if (result.status === 'generated') {
    const temporary = entry + '.' + randomUUID();
    try {
      writeFileSync(
        temporary,
        JSON.stringify({
          key,
          hash: hash(result.bytes),
          data: result.bytes.toString('base64'),
          nearTriangles: result.nearTriangles,
          farTriangles: result.farTriangles,
          worstRelativeError: result.worstRelativeError,
        }),
        { flag: 'wx' },
      );
      renameSync(temporary, entry);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  return result;
}

/** Operates on admitted delivery references. Game IR, simulation revisions and source GLBs stay authoritative. */
export async function prepareBuildMeshLod(
  root: string,
  resources: RuntimeAssetReference[],
  payload: Record<string, unknown>,
  protectedPaths: ReadonlySet<string>,
) {
  const raw = readPolicy(root),
    { rules, handoffs } = parsePolicy(raw),
    outputs = new Map<string, Entry>();
  const records: Record<string, unknown>[] = [];
  const details:Detail[]=[];
  function readDetail(detail:Detail) {
    const file=join(root,detail.path);
    const manifest=JSON.parse(readFileSync(join(root,'assets','asset-manifest.json'),'utf8'));
    if(!manifest.assets.some((a:{path:string;sha256:string;status:string})=>a.status==='ready' &&
      a.path===detail.path && a.sha256===detail.sha256)) throw Error('AUTO_LOD_DETAIL_UNREGISTERED');
    if ([join(root,'assets'),join(root,'assets','imported'),file].some(p=>lstatSync(p).isSymbolicLink()))
      throw Error('AUTO_LOD_DETAIL_LINK');
    const stat=statSync(file);
    if(!stat.isFile() || stat.size<28 || stat.size>NATIVE_RESOURCE_LIMITS.fileBytes) throw Error('AUTO_LOD_DETAIL_SIZE');
    const bytes=readFileSync(file);
    if(hash(bytes)!==detail.sha256) throw Error('AUTO_LOD_DETAIL_HASH');
    return bytes;
  }
  const checkPolicy = () => {
    if (readPolicy(root) !== raw) throw Error('AUTO_LOD_POLICY_CHANGED');
    for(const detail of details) readDetail(detail);
  };
  if (!rules.length && !handoffs.length) return { outputs, records, checkPolicy };
  const game = payload as {
    scene: Scene;
    runtime: {
      native: Native;
      resourceBudget?: { limits: { catalogSourceBytes?: number } };
    };
  };
  const scenes = [
    game,
    ...Object.values(game.runtime.native.scene_catalog ?? {}),
  ];
  const pairs = bindHandoffs(handoffs, scenes, protectedPaths);
  const protectedIds = new Set<string>();
  for (const { scene } of scenes)
    for (const obj of scene.objects ?? []) {
      if (!obj.components.some((c) => c.type === 'render:mesh-lod')) continue;
      for (const c of obj.components) {
        if (c.type === 'render:mesh3d') protectedIds.add(String(c.data.mesh));
        if (c.type === 'render:mesh-lod')
          protectedIds.add(String(c.data.farMesh));
      }
    }
  const byId = new Map(resources.map((r) => [String(r.id), r]));
  const pathCounts = new Map<string, number>();
  const hashCounts = new Map<string, number>();
  for (const r of resources) {
    pathCounts.set(r.projectPath, 1 + (pathCounts.get(r.projectPath) ?? 0));
    const identity = r.derivedHash ?? r.sourceHash;
    hashCounts.set(identity, 1 + (hashCounts.get(identity) ?? 0));
  }
  const catalogLimit =
    game.runtime.resourceBudget?.limits.catalogSourceBytes ??
    NATIVE_RESOURCE_LIMITS.totalBytes;
  let remaining =
    catalogLimit -
    [...pathCounts.keys()].reduce(
      (sum, path) => sum + statSync(join(root, path)).size,
      0,
    );
  for (const rule of resolveRules(rules, resources))
    for (const id of rule.resources) {
      const r = byId.get(id);
      if (!r || r.kind !== 'mesh' || !r.projectPath.endsWith('.glb'))
        throw Error('AUTO_LOD_UNKNOWN_STATIC_MESH: ' + id);
      if (outputs.size >= 1024) {
        if(rule.detailMesh) throw Error('AUTO_LOD_DETAIL_CAPACITY');
        records.push({ id, status: 'skipped', reason: 'delivery-model-count' });
        continue;
      }
      if (
        protectedIds.has(id) ||
        protectedPaths.has(r.projectPath) ||
        (pathCounts.get(r.projectPath) ?? 0) > 1 ||
        (hashCounts.get(r.derivedHash ?? r.sourceHash) ?? 0) > 1
      ) {
        if(rule.detailMesh) throw Error('AUTO_LOD_DETAIL_PROTECTED: '+id);
        records.push({
          id,
          status: 'skipped',
          reason: 'explicit-lod-animation-or-shared-source',
        });
        continue;
      }
      const input = readFileSync(join(root, r.projectPath)),
        inputHash = r.derivedHash ?? r.sourceHash;
      if (hash(input) !== inputHash)
        throw Error('AUTO_LOD_SOURCE_CHANGED: ' + id);
      let near:Buffer=input;
      if(rule.detailMesh) {
        if(rule.detailMesh.sourceHash!==inputHash) throw Error('AUTO_LOD_DETAIL_STALE_SOURCE');
        const bytes=readDetail(rule.detailMesh);
        near=rule.levels==='authored-cover' ? bindRootCover(input,bytes) :
          rule.levels==='authored-instances' || rule.levels==='authored-instance-variants'
          ? bindInstancedDetail(input,bytes,rule.levels==='authored-instance-variants')
          : bindStaticMeshDetail(input,bytes,rule.levels==='authored');
        details.push(rule.detailMesh);
      }
      const result = rule.levels !== undefined
        ? { status:'authored' as const, bytes:near }
        : await derive(near, rule.detailMesh ? hash(near) : inputHash, rule);
      if (result.status === 'skipped') {
        if(rule.detailMesh) throw Error('AUTO_LOD_DETAIL_REJECTED: '+result.reason);
        records.push({ id, ...result });
        continue;
      }
      const sourceBin = input.subarray(28 + input.readUInt32LE(12));
      const headerEnd = 28 + result.bytes.readUInt32LE(12);
      if (
        !sourceBin.equals(
          result.bytes.subarray(headerEnd, headerEnd + sourceBin.length),
        )
      )
        throw Error('AUTO_LOD_SOURCE_STREAM_CHANGED');
      const delta = Buffer.concat([
        result.bytes.subarray(0, headerEnd),
        result.bytes.subarray(headerEnd + sourceBin.length),
      ]);
      const growth = delta.length;
      if (
        growth > remaining ||
        result.bytes.length > NATIVE_RESOURCE_LIMITS.fileBytes
      ) {
        if(rule.detailMesh) throw Error('AUTO_LOD_DETAIL_CAPACITY');
        records.push({
          id,
          status: 'skipped',
          reason: 'project-catalog-capacity',
        });
        continue;
      }
      remaining -= growth;
      const digest = hash(result.bytes);
      outputs.set(r.projectPath, {
        inputHash,
        hash: digest,
        delta,
        inputBytes: input.length,
        outputBytes: result.bytes.length,
      });
      records.push({
        id,
        status: result.status,
        ...(rule.detailMesh?{detailMesh:rule.detailMesh}:{}),
        inputHash,
        sha256: digest,
        ...(result.status==='generated' && rule.levels===undefined ? {
          nearTriangles: result.nearTriangles, farTriangles: result.farTriangles,
          worstRelativeError: result.worstRelativeError, transitionMeters: rule.transitionMeters,
        } : {}),
      });
    }
  if (outputs.size || pairs.length)
    payload.meshLodPreparation = {
      version: pairs.length ? 'static-mesh-lod-delivery/2' : 'static-mesh-lod-delivery/1',
      ...(pairs.length ? { handoffs: pairs } : {}),
      models: [...outputs.values()].map((e) => ({
        sourceHash: e.inputHash,
        sourceBytes: e.inputBytes,
        outputHash: e.hash,
        outputBytes: e.outputBytes,
        deltaBytes: e.delta.length,
      })),
    };
  return { outputs, records, checkPolicy };
}
