import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { bindRootCover, bindInstancedDetail, bindStaticMeshDetail, cookStaticMeshLod } from './static-mesh-lod-cook.ts';
import {
  parseMeshLodPolicy,
  prepareBuildMeshLod,
} from './build-static-mesh-lod.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { silhouetteReference } from './static-mesh-silhouette.ts';

const rule = {
  farTriangleRatio: 0.4,
  maxRelativeError: 0.02,
  transitionMeters: [20, 30] as [number, number],
};
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
void test('script-selected GLB pairs bind to the object and catalog versions across scenes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lod-pair-'));
  try {
    mkdirSync(join(root, 'build'));
    const refs = ['near', 'far', 'winter'].map(name => {
      const bytes = Buffer.from(name);
      const projectPath = name + '.glb';
      writeFileSync(join(root, projectPath), bytes);
      return { id: 'mesh:' + name, kind: 'mesh', projectPath, sourceHash: hash(bytes) } as RuntimeAssetReference;
    });
    const object = { id: 'fixture:stand', components: [{ type: 'render:mesh3d', data: { mesh: refs[0]!.id } }] };
    const pair = { object: object.id, resources: ['mesh:near', 'mesh:far'] };
    const config = { version: 'static-mesh-lod-policy/7', rules: [], handoffs: [pair] };
    const build = async (policy = config, entries = refs, blocked = new Set<string>(), second = entries) => {
      writeFileSync(join(root, 'build/static-mesh-lod.json'), JSON.stringify(policy));
      const scene = { objects: [object] };
      const game = { scene, runtime: { native: { resources: entries, scene_catalog: { second: { scene, native: { resources: second } } } } } };
      const payload: Record<string, unknown> = { ...game };
      const result = await prepareBuildMeshLod(root, entries, payload, blocked);
      assert.deepEqual(payload.scene, game.scene);
      assert.equal(result.outputs.size, 0);
      return payload.meshLodPreparation;
    };
    assert.deepEqual(await build(), {
      version: 'static-mesh-lod-delivery/2', models: [],
      handoffs: [{ object: object.id, sourceHashes: [refs[0]!.sourceHash, refs[1]!.sourceHash] }],
    });
    await assert.rejects(build({ ...config, version: 'static-mesh-lod-policy/6' }), /INVALID_POLICY/);
    await assert.rejects(build({ ...config, handoffs: [{...pair, object:'fixture:missing'}] }), /HANDOFF_OBJECT/);
    await assert.rejects(build(config, refs.slice(1)), /HANDOFF_RESOURCE/);
    await assert.rejects(build(config, refs, new Set(['near.glb'])), /HANDOFF_RESOURCE/);
    await assert.rejects(build(config, refs, new Set(), [refs[0]!, {...refs[1]!, derivedHash:refs[2]!.sourceHash}]), /HANDOFF_AMBIGUOUS/);
    await assert.rejects(build({...config, handoffs: [pair, {...pair, resources:['mesh:near','mesh:winter']}]}), /HANDOFF_AMBIGUOUS/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
const getDoc = (b: Buffer) =>
  JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
function fixture(modify = (_doc: Record<string, unknown>) => {}) {
  const p: number[] = [],
    n: number[] = [],
    indices: number[] = [];
  for (let y = 0; y <= 10; y++)
    for (let x = 0; x <= 10; x++) {
      p.push(x, y, 0);
      n.push(0, 0, 1);
      if (x && y) {
        const i = y * 11 + x;
        indices.push(i - 12, i - 11, i, i - 12, i, i - 1);
      }
    }
  const pos = Buffer.from(Float32Array.from(p).buffer),
    normal = Buffer.from(Float32Array.from(n).buffer);
  const faces = Buffer.from(Uint16Array.from(indices).buffer);
  const bin = Buffer.concat([pos, normal, faces]);
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [{}],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 },
        ],
      },
    ],
    accessors: [
      {
        type: 'VEC3',
        componentType: 5126,
        bufferView: 0,
        count: p.length / 3,
        min: [0, 0, 0],
        max: [10, 10, 0],
      },
      { type: 'VEC3', componentType: 5126, bufferView: 1, count: n.length / 3 },
      {
        type: 'SCALAR',
        componentType: 5123,
        bufferView: 2,
        count: indices.length,
      },
    ],
    bufferViews: [
      { buffer: 0, byteLength: pos.length },
      { buffer: 0, byteOffset: pos.length, byteLength: normal.length },
      {
        buffer: 0,
        byteOffset: pos.length + normal.length,
        byteLength: faces.length,
      },
    ],
    buffers: [{ byteLength: bin.length }],
  };
  modify(doc);
  return pack(doc, bin);
}

function pack(doc: Record<string, unknown>, bin: Buffer) {
  const json = Buffer.from(JSON.stringify(doc)),
    size = Math.ceil(json.length / 4) * 4;
  const hdr = Buffer.alloc(size + 28, 32);
  hdr.writeUInt32LE(0x46546c67);
  hdr.writeUInt32LE(2, 4);
  hdr.writeUInt32LE(hdr.length + bin.length, 8);
  hdr.writeUInt32LE(size, 12);
  hdr.writeUInt32LE(0x4e4f534a, 16);
  json.copy(hdr, 20);
  hdr.writeUInt32LE(bin.length, 20 + size);
  hdr.writeUInt32LE(0x004e4942, 24 + size);
  return Buffer.concat([hdr, bin]);
}

void test('an authored detail mesh keeps the save-bound source, envelope and delta reconstruction', async () => {
  const opaque = {pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:1}};
  const base=fixture(d=>{d.materials=[opaque];});
  const detail=fixture(d=>{d.materials=[{...opaque,name:'Waxed cloth'}];});
  const combined=bindStaticMeshDetail(base,detail);
  const cooked=await cookStaticMeshLod(combined,rule);
  assert.equal(cooked.status,'generated');
  assert.ok(getDoc(cooked.bytes).materials.some((m:{name:string})=>m.name.startsWith('Waxed cloth')));
  const originalBin=base.subarray(28+base.readUInt32LE(12));
  const headerEnd=28+cooked.bytes.readUInt32LE(12);
  assert.deepEqual(cooked.bytes.subarray(headerEnd,headerEnd+originalBin.length),originalBin);
  assert.deepEqual(Buffer.concat([cooked.bytes.subarray(0,headerEnd),originalBin,cooked.bytes.subarray(headerEnd+originalBin.length)]),cooked.bytes);
  const moved=Buffer.from(detail);moved.writeFloatLE(-1,28+detail.readUInt32LE(12));
  assert.throws(()=>bindStaticMeshDetail(base,moved),/OUTSIDE_SOURCE_BOUNDS/);
  assert.throws(()=>bindStaticMeshDetail(base,fixture(d=>{d.skins=[{}];})),/STATIC_ONLY/);
  const spec={...rule,resources:['mesh:coach'],detailMesh:{path:'assets/imported/coach.glb',sha256:hash(detail),sourceHash:hash(base)}};
  const parse=(version:string,definition:unknown)=>parseMeshLodPolicy(JSON.stringify({version,rules:[definition]}));
  assert.deepEqual(parse('static-mesh-lod-policy/2',spec),[spec]);
  assert.throws(()=>parse('static-mesh-lod-policy/1',spec),/INVALID_RULE/);
  assert.throws(()=>parse('static-mesh-lod-policy/2',{...spec,detailMesh:{...spec.detailMesh,path:'../coach.glb'}}),/INVALID_RULE/);
});

void test('one opaque input produces deterministic complementary distance bands on the original attribute stream', async () => {
  const src = fixture(),
    original = hash(src),
    cooked = await cookStaticMeshLod(src, rule);
  assert.equal(cooked.status, 'generated');
  assert.equal(hash(src), original);
  assert.equal(cooked.nearTriangles, 200);
  assert.ok(cooked.farTriangles <= 81);
  assert.ok(cooked.worstRelativeError <= rule.maxRelativeError);
  const g = getDoc(cooked.bytes),
    [near, far] = g.meshes[0].primitives;
  assert.equal(near.indices, 2);
  assert.deepEqual(near.attributes, far.attributes);
  assert.deepEqual(
    g.materials[near.material].extras.forgepilotDistanceBand.exit,
    g.materials[far.material].extras.forgepilotDistanceBand.enter,
  );
  const again = await cookStaticMeshLod(src, rule);
  assert.deepEqual(again, cooked);
  assert.equal((await cookStaticMeshLod(cooked.bytes, rule)).status, 'skipped');
});

void test('preserve authored materials, animation and valid native model budgets', async () => {
  for (const src of [
    fixture((d) => {
      d.animations = [{}];
    }),
    fixture((d) => {
      d.materials = [{ alphaMode: 'BLEND' }];
    }),
    fixture((d) => {
      d.nodes = Array.from({ length: 200 }, () => ({ mesh: 0 }));
    }),
  ])
    assert.equal((await cookStaticMeshLod(src, rule)).status, 'skipped');
  assert.throws(
    () =>
      parseMeshLodPolicy(
        JSON.stringify({
          version: 'static-mesh-lod-policy/1',
          rules: [{ ...rule, resources: ['mesh:a', 'mesh:a'] }],
        }),
      ),
    /AMBIGUOUS/,
  );
  assert.throws(
    () =>
      parseMeshLodPolicy(
        JSON.stringify({
          version: 'static-mesh-lod-policy/1',
          rules: [
            { ...rule, resources: ['mesh:a'], transitionMeters: [30, 20] },
          ],
        }),
      ),
    /INVALID_RULE/,
  );
});

void test('a missing silhouette fails the coverage check even with coplanar vertices', () => {
  const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  const all = Uint32Array.from([0, 1, 2, 0, 2, 3]);
  const compare = silhouetteReference(positions, all);
  assert.equal(compare(all, 0.975), 1);
  assert.ok(compare(all.subarray(0, 3), 0.975) < 0.55);
});

void test('build resolves new family members in stable order and rejects overlapping policies', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'family-lod-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'build'));
  const refs = ['winter-tree-oak', 'tree-oak', 'Tree-oak', 'tree-rock'].map(
    (name) => {
      const bytes = fixture((doc) => {
        doc.extras = { name };
      });
      const projectPath = name + '-' + hash(bytes).slice(0, 8) + '.glb';
      writeFileSync(join(root, projectPath), bytes);
      return {
        id: 'mesh:' + name,
        kind: 'mesh',
        projectPath,
        sourceHash: hash(bytes),
      } as RuntimeAssetReference;
    },
  );
  const base = {
    ...rule,
    resourcePatterns: ['mesh:*tree-*oak', 'mesh:tree-oak'],
  };
  const policy = (rules: unknown[]) =>
    writeFileSync(
      join(root, 'build/static-mesh-lod.json'),
      JSON.stringify({ version: 'static-mesh-lod-policy/1', rules }),
    );
  const build = () =>
    prepareBuildMeshLod(
      root,
      refs,
      { scene: {}, runtime: { native: {} } },
      new Set(),
    );
  policy([base]);
  const result = await build();
  assert.deepEqual(
    result.records.map(({ id, status }) => [id, status]),
    [
      ['mesh:tree-oak', 'generated'],
      ['mesh:winter-tree-oak', 'generated'],
    ],
  );
  refs.reverse();
  assert.deepEqual((await build()).records, result.records);
  policy([base, { ...rule, resources: ['mesh:tree-oak'] }]);
  await assert.rejects(build(), /AMBIGUOUS_RESOURCE: mesh:tree-oak/);
  for (const selection of [
    { resources: [], resourcePatterns: ['mesh:*'] },
    { resourcePatterns: ['**/oak'] },
    { resourcePatterns: [] },
  ]) {
    policy([{ ...rule, ...selection }]);
    await assert.rejects(build(), /INVALID_RULE/);
  }
});

void test('Studio binds each catalog, protects authored LOD, keeps simulation/source bytes and rejects stale policy', async () => {
  const root = mkdtempSync(join(tmpdir(), 'static-lod-'));
  mkdirSync(join(root, 'build'));
  const src = fixture(),
    id = 'mesh:grid',
    path = 'grid.glb';
  writeFileSync(join(root, path), src);
  const ref = {
    id,
    kind: 'mesh',
    sourceHash: hash(src),
    projectPath: path,
  } as RuntimeAssetReference;
  const policy = join(root, 'build/static-mesh-lod.json');
  const config = {
    version: 'static-mesh-lod-policy/1',
    rules: [{ ...rule, resources: [id] }],
  };
  writeFileSync(policy, JSON.stringify(config));
  const scene = {
    objects: [{ components: [{ type: 'render:mesh3d', data: { mesh: id } }] }],
  };
  const make = () => ({
    scene,
    runtime: {
      native: {
        resources: [ref],
        program: { project_revision: 'original' },
        scene_catalog: { other: { native: { resources: [ref] }, scene } },
      },
    },
  });
  const payload = make(),
    entries = [ref],
    before = JSON.stringify(scene);
  const built = await prepareBuildMeshLod(root, entries, payload, new Set());
  assert.equal(built.outputs.size, 1);
  assert.deepEqual(entries, payload.runtime.native.resources);
  assert.deepEqual(
    entries,
    payload.runtime.native.scene_catalog.other.native.resources,
  );
  assert.equal(entries[0]!.sourceHash, hash(src));
  assert.deepEqual(entries[0], ref);
  assert.ok('meshLodPreparation' in payload);
  const generated = built.outputs.get(path)!;
  const header = 28 + generated.delta.readUInt32LE(12);
  const assembled = Buffer.concat([
    generated.delta.subarray(0, header),
    src.subarray(28 + src.readUInt32LE(12)),
    generated.delta.subarray(header),
  ]);
  assert.equal(hash(assembled), generated.hash);
  assert.deepEqual(readFileSync(join(root, path)), src);
  assert.equal(JSON.stringify(scene), before);
  assert.equal(payload.runtime.native.program.project_revision, 'original');
  assert.equal(
    (await prepareBuildMeshLod(root, [ref], make(), new Set([path]))).outputs
      .size,
    0,
  );
  scene.objects[0]!.components.push({
    type: 'render:mesh-lod',
    data: { mesh: 'mesh:manual' },
  });
  assert.equal(
    (await prepareBuildMeshLod(root, [ref], make(), new Set())).outputs.size,
    0,
  );
  writeFileSync(policy, JSON.stringify({ ...config, rules: [] }));
  assert.throws(built.checkPolicy, /POLICY_CHANGED/);
});
void test('authored visual revision retains earlier distance bands and source-bound geometry bytes', () => {
  const surface = {pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:1}};
  const band = {...surface,extras:{forgepilotDistanceBand:{exit:[20,30]}}};
  const source = fixture(d => { d.materials = [band]; });
  const detail = fixture(d => { d.materials = [band,surface]; });
  assert.equal(bindStaticMeshDetail(source,detail,true),detail);
  assert.throws(() => bindStaticMeshDetail(source,detail),/DETAIL_STATIC_ONLY/);
  const modified = fixture(d => { d.materials = [surface]; });
  assert.throws(() => bindStaticMeshDetail(source,modified,true),/AUTHORED_SOURCE_CHANGED/);
  const different = Buffer.from(detail);
  different.writeFloatLE(.125,28+different.readUInt32LE(12));
  assert.throws(() => bindStaticMeshDetail(source,different,true),/AUTHORED_SOURCE_CHANGED/);
  const entry = {resources:['mesh:grid'],levels:'authored',detailMesh:{
    path:'assets/imported/terrain.glb',sourceHash:hash(source),sha256:hash(detail)}};
  const parse = (version:string, item:unknown) => parseMeshLodPolicy(JSON.stringify({version,rules:[item]}));
  assert.deepEqual(parse('static-mesh-lod-policy/3',entry),[entry]);
  assert.throws(() => parse('static-mesh-lod-policy/2',entry),/INVALID_RULE/);
  assert.throws(() => parse('static-mesh-lod-policy/3',{...entry,...rule}),/INVALID_RULE/);
  assert.throws(() => parse('static-mesh-lod-policy/3',{...entry,detailMesh:null}),/INVALID_RULE/);
});

void test('instanced art keeps every transform and distance band, counting triangles per instance', () => {
  type NodeSpec = {mesh:number; translation:number[]};
  const model = (count:number, edit?:(d:Record<string,unknown>)=>void) => fixture(d => {
    const nodes:NodeSpec[] = Array.from({length:count},(_,i)=>({mesh:0,translation:[i*4,0,0]}));
    d.nodes=nodes;
    d.scenes=[{nodes:nodes.map((_,i)=>i)}];
    d.materials=[{extras:{forgepilotDistanceBand:{exit:[16,36]}}}];
    edit?.(d);
  });
  const base=model(2);
  const draw=model(2,d=>{
    const mesh=(d.meshes as {primitives: {indices:number}[]}[])[0]!;
    const accessors=d.accessors as AccessorFixture[];
    mesh.primitives[0]!.indices=accessors.push({...accessors[2]!,count:3})-1;
  });
  type AccessorFixture={count:number;type:string};
  assert.equal(bindInstancedDetail(base,draw),draw);
  assert.throws(()=>bindStaticMeshDetail(base,draw,true),/STATIC_ONLY/);
  assert.throws(()=>bindInstancedDetail(base,model(2,d=>(d.nodes as NodeSpec[])[0]!.translation=[0,1,0])),/SOURCE_CHANGED/);
  assert.throws(()=>bindInstancedDetail(base,model(2,d=>d.materials=[{}])),/SOURCE_CHANGED/);
  assert.throws(()=>bindInstancedDetail(base,model(2,d=>{((d.meshes as {primitives:{material:number}[]}[])[0]!.primitives[0]!).material=1;})),/INSTANCE_BINDING/);
  assert.throws(()=>bindInstancedDetail(model(501),model(501)),/AUTHORED_TRIANGLES/);
  const spec={resources:['mesh:glen'],levels:'authored-instances',detailMesh:{
    path:'assets/imported/bough.glb',sourceHash:hash(base),sha256:hash(draw)}};
  function parse(n:number) { return parseMeshLodPolicy(JSON.stringify({version:'static-mesh-lod-policy/'+n,rules:[spec]})); }
  assert.throws(()=>parse(3),/INVALID_RULE/);
  assert.deepEqual(parse(4),[spec]);
});


void test('per-placement detail stays bound to the original prototype, transform and instance budget', () => {
  const base = fixture(d => {
    d.nodes = [{mesh:0,translation:[0,0,0]}, {mesh:0,translation:[4,0,0]}, {mesh:1}];
    d.scenes = [{nodes:[0,1,2]}];
    const meshes = d.meshes as unknown[];
    meshes.push(structuredClone(meshes[0]));
  });
  const bin = base.subarray(28+base.readUInt32LE(12));
  const revised = getDoc(base);
  revised.meshes.push(structuredClone(revised.meshes[0]));
  revised.meshes[2].primitives[0].indices = revised.accessors.push({...revised.accessors[2],count:3})-1;
  revised.nodes[1].mesh = 2;
  const candidate=pack(revised,bin);
  assert.equal(bindInstancedDetail(base,candidate,true),candidate);
  assert.throws(()=>bindInstancedDetail(base,candidate),/INSTANCE_SOURCE_CHANGED/);
  const reject = (edit:(doc:typeof revised)=>void, reason:RegExp) => {
    const bad=structuredClone(revised);
    edit(bad);
    assert.throws(()=>bindInstancedDetail(base,pack(bad,bin),true),reason);
  };
  reject(d=>{d.nodes[1].translation[0]++;},/SOURCE_CHANGED/);
  reject(d=>{d.nodes[0].mesh=1;},/VARIANT_BINDING/);
  reject(d=>{d.nodes[2].mesh=2;},/VARIANT_BINDING/);
  reject(d=>{d.meshes.push(structuredClone(d.meshes[2]));},/VARIANT_BINDING/);
  reject(d=>{d.meshes[2].primitives[0].material++;},/INSTANCE_BINDING/);
  const smallBase=getDoc(base);
  smallBase.accessors.push({...smallBase.accessors[2],count:3});
  smallBase.meshes[0].primitives[0].indices=smallBase.accessors.length-1;
  smallBase.nodes=Array.from({length:501},(_,i)=>({mesh:0,translation:[i,0,0]}));
  smallBase.scenes=[{nodes:smallBase.nodes.map((_:unknown,i:number)=>i)}];
  const largeVariant=structuredClone(smallBase);
  largeVariant.meshes.push(structuredClone(smallBase.meshes[0]));
  largeVariant.meshes[2].primitives[0].indices=2;
  for(const node of largeVariant.nodes)node.mesh=2;
  assert.throws(()=>bindInstancedDetail(pack(smallBase,bin),pack(largeVariant,bin),true),/AUTHORED_TRIANGLES/);
  const spec={resources:['mesh:copse'],levels:'authored-instance-variants',detailMesh:{
    path:'assets/imported/copse.glb',sourceHash:hash(base),sha256:hash(candidate)}};
  for (const revision of [4,5]) assert.throws(()=>parseMeshLodPolicy(JSON.stringify({
    version:'static-mesh-lod-policy/'+revision,rules:[spec]})),/INVALID_RULE/);
  assert.deepEqual(parseMeshLodPolicy(JSON.stringify({version:'static-mesh-lod-policy/6',rules:[spec]})),[spec]);
});

void test('painted grass binds only appended coverage rows and preserves the survey and all LOD materials', () => {
  const header = Buffer.from('00000004000000030806000000', 'hex');
  const ground = Buffer.alloc(3 * 17);
  const annex = Buffer.alloc(17);
  annex.writeUInt16LE(2, 5);
  annex.writeUInt16LE(2, 7);
  annex.writeFloatLE(0.5, 9);
  function chunk(name: string, data: Buffer) {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length);
    out.write(name, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  }
  function png(rows: Buffer) {
    const size = Buffer.from(header);
    size.writeUInt32BE(rows.length / 17, 4);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', size),
      chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  }
  const original = fixture();
  const doc = getDoc(original);
  let binary = original.subarray(28 + original.readUInt32LE(12));
  function append(model: typeof doc, bin: Buffer, image: Buffer) {
    const imageIndex = model.bufferViews.push({buffer: 0, byteOffset: bin.length, byteLength: image.length}) - 1;
    model.images = [{mimeType: 'image/png', bufferView: imageIndex}];
    model.buffers[0].byteLength = bin.length + image.length;
    return Buffer.concat([bin, image, Buffer.alloc((4 - image.length % 4) % 4)]);
  }
  doc.textures = [{source: 0}];
  doc.materials = [{pbrMetallicRoughness: {baseColorTexture: {index: 0}}, extras: {
    forgepilotBladeWind: {version: 2, strength: 1},
    forgepilotDistanceBand: {version: 1, enter: null, exit: [4, 6], surface: 'triangulated-grid/1'},
  }}];
  binary = append(doc, binary, png(ground));
  const base = pack(doc, binary);
  function detail(firstRows: Buffer, extra: Buffer, edit = (_model: typeof doc) => {}) {
    const revised = structuredClone(doc);
    revised.materials[0].extras.forgepilotDistanceBand.surface = 'triangulated-grid/2';
    const next = append(revised, binary, png(Buffer.concat([firstRows, extra])));
    edit(revised);
    return pack(revised, next);
  }
  const covered = detail(ground, annex);
  assert.equal(bindRootCover(base, covered), covered);
  const changedGround = Buffer.from(ground);
  changedGround[1] = 9;
  const invalid = Buffer.from(annex);
  invalid.writeFloatLE(0, 9);
  for (const foreign of [detail(changedGround, annex), detail(ground, invalid),
    detail(ground, annex, model => {model.materials[0].extras.forgepilotDistanceBand.exit[1] = 7;})]) {
    assert.throws(() => bindRootCover(base, foreign), /COVER_SOURCE_CHANGED/);
  }
});
