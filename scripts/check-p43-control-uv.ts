import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { controlBustFixture } from './fixtures/control-bust.ts';
import { validateControlUv, type ControlUv } from '../studio/model/control-mesh-uv.ts';
import { subdivideControlSurface } from '../studio/model/control-mesh-subdivision.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { controlUvIslands, packControlUv } from '../studio/model/control-uv-islands.ts';
import { defaultLoft, buildLoftSurface } from '../studio/model/model-loft.ts';
import { queryControlSelection } from '../studio/model/control-mesh-query.ts';
const recipe = controlBustFixture(),
  g = recipe.parts[0].geometry;
assert(g.kind === 'controlMesh');
const uv: ControlUv = g.mesh.faces.map((f, i) => ({
  faceId: f.id,
  corners: f.vertices.map((vertexId, j) => ({
    vertexId,
    uv: [(i % 2) * 2 + j / f.vertices.length, j % 2],
  })),
}));
g.uv = uv;
assert(new Ajv2020({ strict: false }).compile(schema)(recipe));
validateControlUv(g.mesh, uv);
const queryIsland = queryControlSelection(recipe, {
  partId: recipe.parts[0].id,
  kind: 'uv-island',
  id: g.mesh.faces[0].id,
});
assert(queryIsland.faces);
assert.deepEqual(
  queryIsland.faces.ids,
  controlUvIslands(g.mesh, uv).find((group) =>
    group.faceIds.includes(g.mesh.faces[0].id),
  )!.faceIds,
);
queryIsland.faces.ids.length = 0;
assert(
  queryControlSelection(recipe, {
    partId: recipe.parts[0].id,
    kind: 'uv-island',
    id: g.mesh.faces[0].id,
  }).faces!.ids.length > 0,
);
assert.throws(() =>
  queryControlSelection(recipe, {
    partId: recipe.parts[0].id,
    kind: 'uv-island',
    id: 'face:missing',
  }),
);
const projectedQuery = JSON.parse(
  applyModelOperations(JSON.stringify(recipe), [
    {
      kind: 'mesh.uv.project',
      partId: recipe.parts[0].id,
      projectionAxes: 'xy',
      uvScale: [1, 1],
      uvOffset: [0, 0],
    },
  ]),
);
const largeIsland = queryControlSelection(projectedQuery, {
  partId: recipe.parts[0].id,
  kind: 'uv-island',
  id: g.mesh.faces[0].id,
});
assert.equal(largeIsland.faces!.total, g.mesh.faces.length);
assert.equal(largeIsland.faces!.ids.length, 100);
assert.equal(largeIsland.faces!.truncated, true);
for (const settings of [
  { caps: true },
  { caps: false },
  { caps: false, thickness: 0.01 },
])
  for (const steps of [1, 8]) {
    const mapped = buildLoftSurface({
      ...defaultLoft(),
      ...settings,
      steps,
      uvMapping: { seamPointId: 'point:right', scale: [1, 1], offset: [0, 0] },
    });
    validateControlUv(mapped.mesh, mapped.uv);
    assert(mapped.uv!.some((f) => f.corners.some((c) => c.uv[0] === 1)));
  }
const packed = packControlUv(g.mesh, uv, 0.002),
  islands = controlUvIslands(g.mesh, packed);
assert(
  packed.every((f) =>
    f.corners.every((c) => c.uv.every((n) => n >= 0 && n <= 1)),
  ),
);
assert.deepEqual(packControlUv(g.mesh, uv, 0.002), packed);
const reorder = packControlUv(
  { ...g.mesh, faces: [...g.mesh.faces].reverse() },
  [...uv].reverse(),
  0.002,
);
assert.deepEqual(
  [...reorder].sort((a, b) => a.faceId.localeCompare(b.faceId)),
  [...packed].sort((a, b) => a.faceId.localeCompare(b.faceId)),
);
for (let i = 0; i < islands.length; i++)
  for (let j = i + 1; j < islands.length; j++) {
    const a = islands[i],
      b = islands[j];
    assert(
      a.max[0] <= b.min[0] ||
        b.max[0] <= a.min[0] ||
        a.max[1] <= b.min[1] ||
        b.max[1] <= a.min[1],
      'Packed island bounds overlap',
    );
  }
assert.throws(() => packControlUv(g.mesh, uv, 0.5));
for (const levels of [0, 1, 2, 3]) {
  const surface = subdivideControlSurface(g.mesh, levels, () => {}, [], uv);
  validateControlUv(surface.mesh, surface.uv);
  assert(
    surface.uv!.some((f) => f.corners.some((c) => c.uv[0] > 2)),
    'Face-varying seams must not be welded',
  );
  const authored = JSON.stringify({
    ...recipe,
    parts: [{ ...recipe.parts[0], geometry: { ...g, subdivision: levels } }],
  });
  const built = buildModelArtifact(authored);
  assert(built.geometry.meshes[0].uvs.some((n) => n > 2));
  assert.equal(
    built.geometry.meshes[0].uvs.length,
    (built.geometry.meshes[0].positions.length / 3) * 2,
  );
  const reordered = JSON.parse(authored);
  reordered.parts[0].geometry.uv.reverse();
  for (const face of reordered.parts[0].geometry.uv) face.corners.reverse();
  assert.deepEqual(
    buildModelArtifact(JSON.stringify(reordered)).geometry,
    built.geometry,
    'Stable IDs, not UV storage order',
  );
}
const source = JSON.stringify(recipe),
  copy = structuredClone(uv);
copy[0].corners[0].uv = [0.25, 0.75];
const uvTransform = {
  kind: 'mesh.uv.transform',
  partId: recipe.parts[0].id,
  faceIds: [uv[0].faceId],
  uvPivot: [0.5, 0.5],
  uvScale: [2, 0.5],
  uvOffset: [0.1, 0.2],
  uvRotationDegrees: 90,
};
const transformedUv = JSON.parse(applyModelOperations(source, [uvTransform]))
  .parts[0].geometry.uv as ControlUv;
assert.deepEqual(transformedUv.slice(1), uv.slice(1));
for (let i = 0; i < uv[0].corners.length; i++) {
  const [x, y] = uv[0].corners[i].uv,
    [u, v] = transformedUv[0].corners[i].uv;
  assert(
    Math.abs(u - (-0.5 * (y - 0.5) + 0.6)) < 1e-10 &&
      Math.abs(v - (2 * (x - 0.5) + 0.7)) < 1e-10,
  );
}
for (const bad of [
  { ...uvTransform, faceIds: ['face:missing'] },
  { ...uvTransform, faceIds: [uv[0].faceId, uv[0].faceId] },
  { ...uvTransform, uvScale: [0, 1] },
  { ...uvTransform, uvRotationDegrees: NaN },
])
  assert.throws(() => applyModelOperations(source, [bad]));
const edge = g.mesh.edges[0],
  splitOp = {
    kind: 'mesh.edge.split',
    partId: recipe.parts[0].id,
    edgeId: edge.id,
    vertexId: 'vertex:uv-split',
    firstEdgeId: 'edge:uv-first',
    secondEdgeId: 'edge:uv-second',
    fraction: 0.3,
  };
const splitGeometry = JSON.parse(applyModelOperations(source, [splitOp]))
  .parts[0].geometry;
validateControlUv(splitGeometry.mesh, splitGeometry.uv);
for (const face of g.mesh.faces.filter((f) => f.edges.includes(edge.id))) {
  const before = uv.find((f) => f.faceId === face.id)!,
    a = before.corners.find((c) => c.vertexId === edge.vertices[0])!.uv,
    b = before.corners.find((c) => c.vertexId === edge.vertices[1])!.uv;
  const after = splitGeometry.uv
    .find((f: ControlUv[number]) => f.faceId === face.id)
    .corners.find(
      (c: ControlUv[number]['corners'][number]) =>
        c.vertexId === 'vertex:uv-split',
    ).uv;
  assert.deepEqual(
    after,
    a.map((n, i) => n + (b[i] - n) * 0.3),
  );
}
const face = g.mesh.faces[0],
  extrudeOp = {
    kind: 'mesh.face.extrude',
    partId: recipe.parts[0].id,
    faceId: face.id,
    offset: [0, 0, 0.1],
    corners: face.vertices.map((sourceVertexId, i) => ({
      sourceVertexId,
      vertexId: `vertex:uv-cap-${i}`,
      verticalEdgeId: `edge:uv-wall-${i}`,
      topEdgeId: `edge:uv-cap-${i}`,
      sideFaceId: `face:uv-wall-${i}`,
    })),
  };
const extrudedGeometry = JSON.parse(applyModelOperations(source, [extrudeOp]))
  .parts[0].geometry;
validateControlUv(extrudedGeometry.mesh, extrudedGeometry.uv);
assert.deepEqual(
  extrudedGeometry.uv
    .find((f: ControlUv[number]) => f.faceId === face.id)
    .corners.map((c: ControlUv[number]['corners'][number]) => c.uv),
  uv[0].corners.map((c) => c.uv),
);
assert.equal(extrudedGeometry.uv.length, uv.length + face.vertices.length);
for (const projectionAxes of ['xy', 'xz', 'yz']) {
  const projected = JSON.parse(
    applyModelOperations(source, [
      {
        kind: 'mesh.uv.project',
        partId: recipe.parts[0].id,
        projectionAxes,
        uvScale: [0.5, 0.5],
        uvOffset: [0.5, 0.5],
      },
    ]),
  );
  validateControlUv(g.mesh, projected.parts[0].geometry.uv);
  assert.deepEqual(projected.parts[0].geometry.mesh, g.mesh);
}
assert.throws(() =>
  applyModelOperations(source, [
    {
      kind: 'mesh.uv.project',
      partId: recipe.parts[0].id,
      projectionAxes: 'xy',
      uvScale: [0, 1],
      uvOffset: [0, 0],
    },
  ]),
);
const edited = applyModelOperations(source, [
  {
    kind: 'part.update',
    partId: recipe.parts[0].id,
    patch: { geometry: { ...g, uv: copy } },
  },
]);
assert.notEqual(
  buildModelArtifact(edited).artifactHash,
  buildModelArtifact(source).artifactHash,
);
assert.deepEqual(
  JSON.parse(
    applyModelOperations(edited, [
      {
        kind: 'part.update',
        partId: recipe.parts[0].id,
        patch: { geometry: g },
      },
    ]),
  ),
  JSON.parse(source),
);
for (const bad of [
  uv.slice(1),
  [...uv.slice(1), uv[1]],
  uv.map((f, i) => (i ? f : { ...f, corners: f.corners.slice(1) })),
])
  assert.throws(() => validateControlUv(g.mesh, bad));
const textured = structuredClone(recipe);
textured.materials[0].baseColorTexture = { resourceId: 'image:checker' };
assert(
  buildModelArtifact(JSON.stringify(textured)).geometry.meshes[0].uvs.some(
    (n) => n !== 0,
  ),
);
const glb = exportModelGlb(source).bytes;
const jsonLength = glb.readUInt32LE(12),
  json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
assert(Number.isInteger(json.meshes[0].primitives[0].attributes.TEXCOORD_0));
console.log(
  JSON.stringify({
    gate: 'P43 face-corner UV foundation',
    result: 'passed',
    levels: [0, 1, 2, 3],
    stableIds: true,
    seamsPreserved: true,
    glbUv: true,
    visualAcceptance: false,
  }),
);
if (process.argv.includes('--integration')) {
  const evidence = evidenceRun('p43-uv');
  mkdirSync(join(evidence, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(evidence, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: join(evidence, 'projects'),
    directoryName: 'uv',
    name: 'UV checker',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const player = resolve('target/debug/ai-game-player.exe'),
    kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: player,
  });
  try {
    const bytes = modelPng(64, 255, 64, [0, 0, 0], (x, y) =>
      (Math.floor(x / 8) + Math.floor(y / 8)) % 2
        ? [240, 25, 25]
        : [25, 240, 25],
    );
    const manifestPath = join(root, 'assets/asset-manifest.json'),
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeFileSync(join(root, 'assets/checker.png'), bytes);
    manifest.assets.push({
      id: 'image:checker',
      path: 'assets/checker.png',
      kind: 'image',
      status: 'ready',
      mime: 'image/png',
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const sample = controlBustFixture();
    sample.materials[0].baseColor = [1, 1, 1, 1];
    sample.materials[0].baseColorTexture = { resourceId: 'image:checker' };
    const vertices = ['vertex:a', 'vertex:b', 'vertex:c', 'vertex:d'];
    sample.parts[0].geometry = {
      kind: 'controlMesh',
      subdivision: 2,
      shading: 'smooth',
      mesh: {
        schemaVersion: '1.0.0',
        vertices: vertices.map((id, i) => ({
          id,
          position: (
            [
              [-1, -1, 0],
              [1, -1, 0],
              [1, 1, 0],
              [-1, 1, 0],
            ] as [number, number, number][]
          )[i],
        })),
        edges: vertices.map((id, i) => ({
          id: `edge:quad-${i}`,
          vertices: [id, vertices[(i + 1) % 4]],
        })),
        faces: [
          {
            id: 'face:quad',
            vertices,
            edges: vertices.map((_, i) => `edge:quad-${i}`),
          },
        ],
      },
      uv: [
        {
          faceId: 'face:quad',
          corners: vertices.map((vertexId, i) => ({
            vertexId,
            uv: (
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ] as [number, number][]
            )[i],
          })),
        },
      ],
    };
    const path = 'models/checker.model.json';
    registry.execute('model.create', {
      path,
      expectedSourceHash: null,
      recipe: sample,
    });
    const saved = readFileSync(join(root, path), 'utf8');
    for (const bundled of [false, true]) {
      const selection = {
        partId: sample.parts[0].id,
        kind: 'uv-island',
        id: 'face:quad',
      };
      const island = callImportMcp<{
        sourceHash: string;
        faces: { ids: string[]; total: number; truncated: boolean };
      }>(root, 'model.query', { path, selection }, { bundled });
      assert.equal(island.sourceHash, modelSourceHash(saved));
      assert.deepEqual(island.faces, {
        ids: ['face:quad'],
        total: 1,
        truncated: false,
      });
      const islandOps = [
        {
          kind: 'mesh.uv.transform',
          partId: selection.partId,
          faceIds: island.faces.ids,
          uvOffset: [0.1, 0],
          uvScale: [1, 1],
          uvRotationDegrees: 0,
          uvPivot: [0.5, 0.5],
        },
      ];
      const preview = callImportMcp<{
        files: { after: { content: string }[] };
      }>(
        root,
        'model.preview',
        {
          command: 'model.edit',
          input: {
            path,
            expectedSourceHash: island.sourceHash,
            operations: islandOps,
          },
        },
        { bundled },
      );
      assert.equal(
        preview.files.after[0].content,
        applyModelOperations(saved, islandOps),
      );
      callImportMcp(
        root,
        'model.query',
        { path, selection: { ...selection, id: 'face:missing' } },
        { bundled, expectError: true },
      );
      assert.equal(readFileSync(join(root, path), 'utf8'), saved);
    }
    const observe = async (prefix: string) => {
      const current = readFileSync(join(root, path), 'utf8');
      const response = await registry.executeAsync('model.observe', {
        path,
        expectedSourceHash: modelSourceHash(current),
      });
      const images = (response.data as { images: Array<{ data: string }> })
        .images;
      for (let i = 0; i < images.length; i++)
        writeFileSync(
          join(evidence, `${prefix}-${i}.png`),
          Buffer.from(images[i].data, 'base64'),
        );
      const capture = readRgbaCapture(join(evidence, `${prefix}-0.png`));
      let red = 0,
        green = 0;
      for (let i = 0; i < capture.pixels.length; i += 4) {
        const [r, g, b] = capture.pixels.subarray(i, i + 3);
        if (r > g * 2 && r > b * 2 && r > 60) red++;
        if (g > r * 2 && g > b * 2 && g > 60) green++;
      }
      assert(red > 500 && green > 500, JSON.stringify({ red, green }));
      return images.map((i) => i.data);
    };
    const before = await observe('before');
    const changed = structuredClone(sample.parts[0].geometry);
    assert(changed.kind === 'controlMesh');
    for (const face of changed.uv!)
      for (const corner of face.corners) corner.uv[0] = corner.uv[0] * 0.5;
    const operations: unknown[] = [
      {
        kind: 'mesh.uv.project',
        partId: sample.parts[0].id,
        projectionAxes: 'xy',
        uvScale: [0.25, 0.5],
        uvOffset: [0.25, 0.5],
      },
    ];
    assert.deepEqual(
      JSON.parse(applyModelOperations(saved, operations)).parts[0].geometry,
      changed,
    );
    operations.push({
      ...splitOp,
      edgeId: 'edge:quad-0',
      partId: sample.parts[0].id,
    });
    const intermediate = JSON.parse(applyModelOperations(saved, operations))
      .parts[0].geometry;
    operations.push({
      ...extrudeOp,
      partId: sample.parts[0].id,
      faceId: 'face:quad',
      offset: [0, 0, 0.35],
      corners: intermediate.mesh.faces[0].vertices.map(
        (sourceVertexId: string, i: number) => ({
          sourceVertexId,
          vertexId: `vertex:uv-cap-${i}`,
          verticalEdgeId: `edge:uv-wall-${i}`,
          topEdgeId: `edge:uv-cap-${i}`,
          sideFaceId: `face:uv-wall-${i}`,
        }),
      ),
    });
    operations.push({
      ...uvTransform,
      partId: sample.parts[0].id,
      faceIds: ['face:quad'],
      uvScale: [1, 1],
      uvRotationDegrees: 30,
      uvOffset: [0, 0],
    });
    operations.push({
      kind: 'mesh.uv.pack',
      partId: sample.parts[0].id,
      uvPadding: 0.015,
    });
    const input = {
      path,
      expectedSourceHash: modelSourceHash(saved),
      operations,
    };
    for (const bundled of [false, true]) {
      const preview = callImportMcp<{
        files: { after: Array<{ content: string }> };
      }>(root, 'model.preview', { command: 'model.edit', input }, { bundled });
      assert.equal(
        preview.files.after[0].content,
        applyModelOperations(saved, operations),
      );
    }
    const changes = new StudioChangeSetService({
      projectRoot: root,
      kernelCliPath,
      registry,
    });
    const proposal = await changes.propose({
      summary: 'Change checker UV scale',
      operations: [{ command: 'model.edit', input }],
    });
    assert.throws(() => changes.apply(proposal.id));
    changes.approve(proposal.id);
    changes.apply(proposal.id);
    const after = await observe('after');
    assert.notEqual(before[0], after[0]);
    changes.rollback(proposal.id);
    assert.equal(readFileSync(join(root, path), 'utf8'), saved);
    const loft = {
      ...defaultLoft(),
      caps: false,
      thickness: 0.01,
      uvMapping: {
        seamPointId: 'point:front',
        scale: [1, 1] as [number, number],
        offset: [0, 0] as [number, number],
      },
    };
    const loftProposal = await changes.propose({
      summary: 'Observe textured loft shell',
      operations: [
        {
          command: 'model.edit',
          input: {
            path,
            expectedSourceHash: modelSourceHash(saved),
            operations: [
              {
                kind: 'part.update',
                partId: sample.parts[0].id,
                patch: { geometry: loft },
              },
            ],
          },
        },
      ],
    });
    changes.approve(loftProposal.id);
    changes.apply(loftProposal.id);
    await observe('loft');
    changes.rollback(loftProposal.id);
    assert.equal(readFileSync(join(root, path), 'utf8'), saved);
    console.log(
      JSON.stringify({
        gate: 'P43 checker native observation',
        result: 'passed',
        evidence,
        mcp: true,
        sourceAndBundledUvIslandQuery: true,
        approvalRollback: true,
        copilotAuthored: false,
      }),
    );
  } finally {
    registry.dispose();
    manager.closeProject();
  }
}
