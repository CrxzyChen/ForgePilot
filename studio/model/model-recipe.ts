import { validateGraphSurface } from '../resource-validation/material-graph.ts';
import {
  MODEL_GENERATOR_VERSION,
  MODEL_RECIPE_VERSION,
  type ModelRecipe,
  type Scalar,
} from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateLoft } from './model-loft.ts';
import { validateControlFrames } from './control-mesh-frames.ts';
import { validateSweep } from './model-sweep.ts';
import { validateMaterialAlpha } from './material-alpha.ts';
import { validateMaterialOutline } from './material-outline.ts';
import { validateMaterialEmissive } from './material-emissive.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS as MATERIAL_TEXTURE_CHANNELS } from './material-textures.ts';
import { validateControlUv } from './control-mesh-uv.ts';
import { validateMaterialSampler } from './material-sampler.ts';

export const MODEL_LIMITS = Object.freeze({
  sourceBytes: 16_000_000,
  parts: 250,
  materials: 16,
  parameters: 256,
  expressionDepth: 16,
  expressionNodes: 16_384,
  magnitude: 1_000_000,
  outlinePoints: 256,
});
/** Versioned authoring envelope, independent of project/device residency. */
export const MODEL_SOURCE_SAFETY_BYTES = 128 * 1024 * 1024;
export function modelSourceByteLimit(version: unknown): number {
  return version === '1.2.0' ? MODEL_SOURCE_SAFETY_BYTES : MODEL_LIMITS.sourceBytes;
}
const idPattern = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}
function object(
  value: unknown,
  path: string,
  required: string[],
  optional: string[] = [],
) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('MODEL_SHAPE', path, 'Expected an object.');
  const record = value as Record<string, unknown>;
  for (const key of required)
    if (!Object.hasOwn(record, key))
      fail('MODEL_REQUIRED', `${path}/${key}`, 'Missing field.');
  for (const key of Object.keys(record))
    if (![...required, ...optional].includes(key))
      fail('MODEL_UNKNOWN_FIELD', `${path}/${key}`, 'Unknown field.');
  return record;
}
function list(
  value: unknown,
  path: string,
  min: number,
  max: number,
): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    fail('MODEL_BUDGET', path, `Expected ${min}–${max} entries.`);
  return value;
}
function number(
  value: unknown,
  path: string,
  min = -MODEL_LIMITS.magnitude,
  max: number = MODEL_LIMITS.magnitude,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    fail(
      'MODEL_NUMBER',
      path,
      'Number is non-finite or outside the allowed range.',
    );
  return value;
}
function text(value: unknown, path: string, id = false): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 160 ||
    (id && !idPattern.test(value))
  )
    fail('MODEL_STRING', path, 'Invalid name or semantic ID.');
  return value;
}
function tuple(
  value: unknown,
  path: string,
  length: number,
  item: (v: unknown, p: string) => void,
) {
  list(value, path, length, length).forEach((v, i) => item(v, `${path}/${i}`));
}

/** Pure, bounded validation: no filesystem, scripts, clock or renderer state. */
export function parseModelRecipe(source: string): ModelRecipe {
  if (source.length > MODEL_SOURCE_SAFETY_BYTES)
    fail('MODEL_SOURCE_BUDGET', '', 'Model source is too large.');
  const sourceBytes = new TextEncoder().encode(source).length;
  if (sourceBytes > MODEL_SOURCE_SAFETY_BYTES)
    fail('MODEL_SOURCE_BUDGET', '', 'Model source is too large.');
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    // Until a valid version exists, retain the legacy rejection priority.
    if (sourceBytes > MODEL_LIMITS.sourceBytes)
      fail('MODEL_SOURCE_BUDGET', '', 'Model source is too large.');
    fail('MODEL_JSON', '', 'Invalid JSON.');
  }
  const root = object(
    value,
    '',
    [
      'schemaVersion',
      'generatorVersion',
      'modelId',
      'name',
      'units',
      'coordinateSystem',
      'parameters',
      'parts',
      'materials',
    ],
    ['origin'],
  );
  if (
    root.schemaVersion !== MODEL_RECIPE_VERSION &&
    !['1.1.0', '1.2.0'].includes(String(root.schemaVersion))
  )
    fail(
      'MODEL_VERSION_UNSUPPORTED',
      '/schemaVersion',
      'No implicit migration from an unknown model version.',
    );
  if (
    root.generatorVersion !==
    (root.schemaVersion === '1.2.0' ? 'forgepilot-static-3' : root.schemaVersion === '1.1.0'
      ? 'forgepilot-static-2'
      : MODEL_GENERATOR_VERSION)
  )
    fail(
      'MODEL_GENERATOR_UNSUPPORTED',
      '/generatorVersion',
      'Unsupported generator compatibility tuple.',
    );
  if (sourceBytes > modelSourceByteLimit(root.schemaVersion))
    fail('MODEL_SOURCE_BUDGET', '', 'Model source exceeds its versioned safety envelope.');
  if (root.units !== 'meters' || root.coordinateSystem !== 'right-handed-y-up')
    fail(
      'MODEL_COORDINATES',
      '/units',
      'Explicit conversion to meters and right-handed Y-up is required.',
    );
  text(root.modelId, '/modelId', true);
  text(root.name, '/name');
  if (root.origin !== undefined) {
    const origin = object(root.origin, '/origin', [
      'kind',
      'modelId',
      'path',
      'sourceHash',
    ]);
    if (origin.kind !== 'independent-copy')
      fail('MODEL_ORIGIN', '/origin/kind', 'Unsupported origin kind.');
    text(origin.modelId, '/origin/modelId', true);
    if (origin.modelId === root.modelId)
      fail(
        'MODEL_ORIGIN',
        '/origin/modelId',
        'Independent copy must have a distinct identity.',
      );
    if (
      typeof origin.path !== 'string' ||
      origin.path.length > 512 ||
      !origin.path.endsWith('.model.json') ||
      /[\\:]/u.test(origin.path) ||
      Array.from(origin.path).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) ||
      origin.path
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    )
      fail(
        'MODEL_ORIGIN',
        '/origin/path',
        'Expected a safe project-relative model path.',
      );
    if (
      typeof origin.sourceHash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(origin.sourceHash)
    )
      fail(
        'MODEL_ORIGIN',
        '/origin/sourceHash',
        'Expected a SHA256 source hash.',
      );
  }
  let nodes = 0;
  const scalar = (v: unknown, p: string, depth = 0): void => {
    if (
      ++nodes > MODEL_LIMITS.expressionNodes ||
      depth > MODEL_LIMITS.expressionDepth
    )
      fail('MODEL_EXPRESSION_BUDGET', p, 'Expression budget exceeded.');
    if (typeof v === 'number') {
      number(v, p);
      return;
    }
    if (v && typeof v === 'object' && Object.hasOwn(v, 'parameter')) {
      const ref = object(v, p, ['parameter']);
      text(ref.parameter, `${p}/parameter`, true);
      return;
    }
    const expr = object(v, p, ['op', 'left', 'right']);
    if (!['add', 'subtract', 'multiply', 'divide'].includes(String(expr.op)))
      fail('MODEL_OPERATOR', `${p}/op`, 'Unsupported expression operator.');
    scalar(expr.left, `${p}/left`, depth + 1);
    scalar(expr.right, `${p}/right`, depth + 1);
  };
  const parameters = list(
    root.parameters,
    '/parameters',
    0,
    MODEL_LIMITS.parameters,
  );
  const parameterIds = new Set<string>();
  parameters.forEach((v, i) => {
    const p = `/parameters/${i}`;
    const r = object(v, p, ['id', 'value']);
    const id = text(r.id, `${p}/id`, true);
    if (parameterIds.has(id)) fail('MODEL_DUPLICATE_ID', `${p}/id`, id);
    parameterIds.add(id);
    scalar(r.value, `${p}/value`);
  });
  const materials = new Set<string>();
  list(root.materials, '/materials', 1, MODEL_LIMITS.materials).forEach(
    (v, i) => {
      const p = `/materials/${i}`;
      const r = object(
        v,
        p,
        ['id', 'name', 'baseColor'],
        [
          ...MATERIAL_TEXTURE_CHANNELS,
          'sourceMaterialId',
          'doubleSided',
          'alphaMode',
          'alphaCutoff',
          'toon',
          'pbr',
          'water',
          'graph',
          'outline',
          'emissiveFactor',
        ],
      );
      if (r.graph !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion))) fail('MODEL_VERSION_UNSUPPORTED', p, 'Graph requires recipe 1.1.');
        validateGraphSurface(r as unknown as ModelRecipe['materials'][number]);
      }
      if (r.water !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail('MODEL_VERSION_UNSUPPORTED', p, 'Water requires recipe 1.1.');
        validateWaterSurface(r as unknown as ModelRecipe['materials'][number]);
      }
      if (r.pbr !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail('MODEL_VERSION_UNSUPPORTED', p, 'PBR requires recipe 1.1.');
        validateMaterialPbr(r.pbr, `${p}/pbr`);
        if (r.toon !== undefined)
          fail(
            'MATERIAL_PBR_INVALID',
            p,
            'PBR and Toon are mutually exclusive.',
          );
      }
      if (r.emissiveTexture !== undefined && !['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          p,
          'Emissive texture requires recipe 1.1.',
        );
      if (r.normalTexture !== undefined && !['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          p,
          'Normal texture requires recipe 1.1.',
        );
      if (r.occlusionTexture !== undefined && !['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          p,
          'Occlusion texture requires recipe 1.1.',
        );
      if (
        r.metallicRoughnessTexture !== undefined &&
        (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)) || !r.pbr)
      )
        fail(
          'MATERIAL_PBR_INVALID',
          p,
          'Metallic/roughness texture requires recipe 1.1 and PBR mode.',
        );
      if (r.emissiveFactor !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail('MODEL_VERSION_UNSUPPORTED', p, 'Emission requires recipe 1.1.');
        validateMaterialEmissive(r.emissiveFactor);
      }
      if (r.outline !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail('MODEL_VERSION_UNSUPPORTED', p, 'Outline requires recipe 1.1.');
        validateMaterialOutline(r.outline);
      }
      if (r.toon !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail('MODEL_VERSION_UNSUPPORTED', p, 'Toon requires recipe 1.1.');
        validateMaterialToon(r.toon, `${p}/toon`);
      }
      if (r.alphaMode !== undefined || r.alphaCutoff !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail(
            'MODEL_VERSION_UNSUPPORTED',
            p,
            'Alpha mode requires recipe 1.1.',
          );
        validateMaterialAlpha(r, p);
      }
      if (
        r.doubleSided !== undefined &&
        (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)) || typeof r.doubleSided !== 'boolean')
      )
        fail(
          'MODEL_MATERIAL_INVALID',
          p,
          'doubleSided requires recipe 1.1 and a boolean.',
        );
      if (r.sourceMaterialId !== undefined) {
        if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
          fail(
            'MODEL_VERSION_UNSUPPORTED',
            p,
            'Shared material bindings require recipe 1.1.0.',
          );
        text(r.sourceMaterialId, `${p}/sourceMaterialId`, true);
      }
      const id = text(r.id, `${p}/id`, true);
      text(r.name, `${p}/name`);
      if (materials.has(id)) fail('MODEL_DUPLICATE_ID', `${p}/id`, id);
      materials.add(id);
      tuple(r.baseColor, `${p}/baseColor`, 4, (n, path) =>
        number(n, path, 0, 1),
      );
      for (const channel of MATERIAL_TEXTURE_CHANNELS)
        if (r[channel] !== undefined) {
          const texture = object(
            r[channel],
            `${p}/${channel}`,
            ['resourceId'],
            [...(channel === 'normalTexture' ? ['scale'] : channel === 'occlusionTexture' ? ['strength'] : []),
              ...(root.schemaVersion === '1.2.0' ? ['sampler'] : [])],
          );
          text(texture.resourceId, `${p}/${channel}/resourceId`, true);
          if (texture.sampler !== undefined) validateMaterialSampler(texture.sampler, `${p}/${channel}/sampler`);
          if (channel === 'normalTexture' && texture.scale !== undefined)
            number(texture.scale, `${p}/${channel}/scale`, 0, 4);
          if (channel === 'occlusionTexture' && texture.strength !== undefined)
            number(texture.strength, `${p}/${channel}/strength`, 0, 1);
        }
    },
  );
  const parts = list(root.parts, '/parts', 0, MODEL_LIMITS.parts);
  const ids = new Set<string>();
  const parents = new Map<string, string | null>();
  parts.forEach((v, i) => {
    const p = `/parts/${i}`;
    const r = object(
      v,
      p,
      ['id', 'name', 'parentId', 'materialId', 'geometry', 'transform'],
      ['array'],
    );
    const id = text(r.id, `${p}/id`, true);
    text(r.name, `${p}/name`);
    if (ids.has(id)) fail('MODEL_DUPLICATE_ID', `${p}/id`, id);
    ids.add(id);
    const parent =
      r.parentId === null ? null : text(r.parentId, `${p}/parentId`, true);
    parents.set(id, parent);
    if (!materials.has(text(r.materialId, `${p}/materialId`, true)))
      fail('MODEL_MATERIAL_MISSING', `${p}/materialId`, 'Unknown material.');
    const t = object(r.transform, `${p}/transform`, [
      'translation',
      'rotation',
      'scale',
    ]);
    tuple(t.translation, `${p}/transform/translation`, 3, scalar);
    tuple(t.scale, `${p}/transform/scale`, 3, scalar);
    tuple(t.rotation, `${p}/transform/rotation`, 4, (n, path) =>
      number(n, path, -1, 1),
    );
    if (Math.abs(Math.hypot(...(t.rotation as number[])) - 1) > 1e-6)
      fail(
        'MODEL_QUATERNION',
        `${p}/transform/rotation`,
        'Expected a normalized quaternion.',
      );
    if (!r.geometry || typeof r.geometry !== 'object')
      fail('MODEL_GEOMETRY', `${p}/geometry`, 'Missing geometry.');
    const kind = (r.geometry as Record<string, unknown>).kind;
    const fields: Record<string, string[]> = {
      box: ['size'],
      plane: ['size'],
      sphere: ['radius', 'segments', 'rings'],
      cylinder: ['radius', 'height', 'segments'],
      extrusion: ['outline', 'depth'],
      controlMesh: ['mesh'],
      loft: ['sections', 'interpolation', 'steps', 'caps'],
      sweep: ['path', 'profile', 'up', 'interpolation', 'steps', 'caps'],
    };
    if (typeof kind !== 'string' || !Object.hasOwn(fields, kind))
      fail('MODEL_GEOMETRY', `${p}/geometry/kind`, 'Unsupported geometry.');
    const g = object(
      r.geometry,
      `${p}/geometry`,
      ['kind', ...fields[kind]],
      kind === 'controlMesh'
        ? ['shading', 'subdivision', 'creaseEdges', 'uv', 'frames']
        : kind === 'sphere'
          ? ['shading']
          : kind === 'loft'
            ? ['thickness', 'uvMapping', 'profileSampling']
            : kind === 'sweep'
              ? ['thickness', 'uvMapping']
              : [],
    );
    if (kind === 'loft') {
      if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          `${p}/geometry`,
          'Loft requires explicit recipe 1.1.0 migration.',
        );
      validateLoft(g);
    }
    if (kind === 'sweep') {
      if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          `${p}/geometry`,
          'Sweep requires explicit recipe 1.1.0 migration.',
        );
      validateSweep(g);
    }
    if (kind === 'sphere' && Object.hasOwn(g, 'shading')) {
      if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          `${p}/geometry/shading`,
          'Sphere shading requires explicit recipe 1.1.0 migration.',
        );
      if (g.shading !== 'flat' && g.shading !== 'smooth')
        fail(
          'MODEL_SHADING',
          `${p}/geometry/shading`,
          'Expected flat or smooth shading.',
        );
    }
    if (kind === 'controlMesh') {
      if (
        Object.hasOwn(g, 'subdivision') &&
        (typeof g.subdivision !== 'number' ||
          !Number.isInteger(g.subdivision) ||
          g.subdivision < 0 ||
          g.subdivision > 3)
      )
        fail(
          'CONTROL_MESH_SUBDIVISION_LEVEL',
          `${p}/geometry/subdivision`,
          'Expected an integer from zero to three.',
        );
      if (
        Object.hasOwn(g, 'shading') &&
        g.shading !== 'flat' &&
        g.shading !== 'smooth'
      )
        fail(
          'MODEL_SHADING',
          `${p}/geometry/shading`,
          'Expected flat or smooth shading.',
        );
      if (!['1.1.0', '1.2.0'].includes(String(root.schemaVersion)))
        fail(
          'MODEL_VERSION_UNSUPPORTED',
          `${p}/geometry`,
          'Control mesh requires explicit recipe 1.1.0 migration.',
        );
      try {
        const control = validateControlMesh(g.mesh);
        if (Object.hasOwn(g, 'frames')) {
          if (g.subdivision || g.shading === 'smooth')
            fail(
              'CONTROL_MESH_FRAMES_INVALID',
              `${p}/geometry/frames`,
              'Authored frames cannot be combined with subdivision or regenerated smooth normals.',
            );
          validateControlFrames(control, g.frames);
        }
        if (Object.hasOwn(g, 'uv')) validateControlUv(control, g.uv);
        if (Object.hasOwn(g, 'creaseEdges')) {
          const creases = g.creaseEdges;
          const edgeIds = new Set(control.edges.map((edge) => edge.id));
          if (
            !Array.isArray(creases) ||
            creases.length > edgeIds.size ||
            new Set(creases).size !== creases.length ||
            creases.some((id) => typeof id !== 'string' || !edgeIds.has(id))
          )
            fail(
              'CONTROL_MESH_CREASE_REFERENCE',
              `${p}/geometry/creaseEdges`,
              'Expected unique existing edge IDs.',
            );
        }
      } catch (error) {
        if (
          error instanceof ModelDocumentError &&
          error.diagnostic.code === 'CONTROL_MESH_CREASE_REFERENCE'
        )
          throw error;
        if (error instanceof ModelDocumentError)
          fail(
            error.diagnostic.code,
            `${p}/geometry/mesh${error.diagnostic.path}`,
            error.message,
          );
        throw error;
      }
    }
    if (kind === 'box' || kind === 'plane')
      tuple(g.size, `${p}/geometry/size`, kind === 'box' ? 3 : 2, scalar);
    for (const k of ['radius', 'height', 'depth'])
      if (Object.hasOwn(g, k)) scalar(g[k], `${p}/geometry/${k}`);
    for (const k of ['segments', 'rings'])
      if (Object.hasOwn(g, k)) {
        const n = number(
          g[k],
          `${p}/geometry/${k}`,
          k === 'rings' ? 2 : 3,
          128,
        );
        if (!Number.isInteger(n))
          fail('MODEL_INTEGER', `${p}/geometry/${k}`, 'Expected an integer.');
      }
    if (kind === 'extrusion')
      list(
        g.outline,
        `${p}/geometry/outline`,
        3,
        MODEL_LIMITS.outlinePoints,
      ).forEach((v, j) => tuple(v, `${p}/geometry/outline/${j}`, 2, number));
    if (r.array !== undefined) {
      const a = object(r.array, `${p}/array`, ['instanceIds', 'step']);
      list(
        a.instanceIds,
        `${p}/array/instanceIds`,
        1,
        MODEL_LIMITS.parts,
      ).forEach((v, j) => {
        const instance = text(v, `${p}/array/instanceIds/${j}`, true);
        if (ids.has(instance))
          fail('MODEL_DUPLICATE_ID', `${p}/array/instanceIds/${j}`, instance);
        ids.add(instance);
      });
      tuple(a.step, `${p}/array/step`, 3, scalar);
    }
  });
  if (ids.size > MODEL_LIMITS.parts)
    fail('MODEL_BUDGET', '/parts', 'Expanded part budget exceeded.');
  for (const [id, parent] of parents) {
    if (parent !== null && !parents.has(parent))
      fail(
        'MODEL_PARENT_MISSING',
        `/parts/${id}/parentId`,
        'Parent must be a declared part, not an array instance.',
      );
    const seen = new Set<string>([id]);
    let next = parent;
    while (next !== null) {
      if (seen.has(next))
        fail(
          'MODEL_PARENT_CYCLE',
          `/parts/${id}/parentId`,
          'Cyclic hierarchy.',
        );
      seen.add(next);
      next = parents.get(next) ?? null;
    }
  }
  const recipe = value as ModelRecipe;
  const evaluate = createScalarResolver(recipe);
  for (const parameter of recipe.parameters)
    evaluate({ parameter: parameter.id }, `/parameters/${parameter.id}`);
  for (const part of recipe.parts) {
    const p = `/parts/${part.id}`;
    part.transform.translation.forEach((v, i) =>
      evaluate(v, `${p}/transform/translation/${i}`),
    );
    part.transform.scale.forEach((v, i) => {
      if (evaluate(v, `${p}/transform/scale/${i}`) <= 0)
        fail(
          'MODEL_POSITIVE',
          `${p}/transform/scale/${i}`,
          'Scale must be positive.',
        );
    });
    const g = part.geometry;
    const dimensions =
      g.kind === 'box' || g.kind === 'plane'
        ? g.size
        : g.kind === 'sphere'
          ? [g.radius]
          : g.kind === 'cylinder'
            ? [g.radius, g.height]
            : g.kind === 'controlMesh' ||
                g.kind === 'loft' ||
                g.kind === 'sweep'
              ? []
              : [g.depth];
    dimensions.forEach((v) => {
      if (evaluate(v, `${p}/geometry`) <= 0)
        fail('MODEL_POSITIVE', `${p}/geometry`, 'Dimensions must be positive.');
    });
    part.array?.step.forEach((v, i) => evaluate(v, `${p}/array/step/${i}`));
  }
  return recipe;
}

/** Call after parseModelRecipe: parameter memoization bounds dependency evaluation. */
export function createScalarResolver(recipe: ModelRecipe) {
  const expressions = new Map(recipe.parameters.map((p) => [p.id, p.value]));
  const values = new Map<string, number>();
  const visiting = new Set<string>();
  const evaluate = (scalar: Scalar, path: string): number => {
    if (typeof scalar === 'number') return number(scalar, path);
    if ('parameter' in scalar) {
      const id = scalar.parameter;
      if (values.has(id)) return values.get(id)!;
      if (!expressions.has(id)) fail('MODEL_PARAMETER_MISSING', path, id);
      if (visiting.has(id)) fail('MODEL_PARAMETER_CYCLE', path, id);
      visiting.add(id);
      const result = evaluate(expressions.get(id)!, `/parameters/${id}/value`);
      visiting.delete(id);
      values.set(id, result);
      return result;
    }
    const a = evaluate(scalar.left, `${path}/left`);
    const b = evaluate(scalar.right, `${path}/right`);
    if (scalar.op === 'divide' && b === 0)
      fail('MODEL_DIVISION_ZERO', path, 'Division by zero.');
    const result =
      scalar.op === 'add'
        ? a + b
        : scalar.op === 'subtract'
          ? a - b
          : scalar.op === 'multiply'
            ? a * b
            : a / b;
    return number(result, path);
  };
  return evaluate;
}
import { validateControlMesh } from './control-mesh.ts';
import { validateMaterialToon } from './material-toon.ts';
import { validateMaterialPbr } from './material-pbr.ts';
import { validateWaterSurface } from './material-water.ts';
