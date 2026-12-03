import {MESH_VARIANTS_DESCRIPTOR,WATER_INTERACTION_DESCRIPTOR} from '../contracts/native-scene-interaction.ts';
import {NATIVE_PARTICLE_MEDIUM_DESCRIPTOR} from '../contracts/native-particle-medium.ts';
import { builtinComponentDefinitions, type ComponentField } from '../contracts/component-definitions.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../contracts/native-camera3d-descriptor.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../contracts/native-material-descriptor.ts';
import { NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR } from '../contracts/native-directional-light-descriptor.ts';
import {NATIVE_ENVIRONMENT_DESCRIPTOR} from '../contracts/native-environment.ts';
import { NATIVE_BURST3D_DESCRIPTOR } from '../contracts/native-burst3d.ts';
import {NATIVE_CAMERA_IMAGING_DESCRIPTOR} from '../contracts/native-camera-imaging.ts';
import { NATIVE_POINT_LIGHT_DESCRIPTOR } from '../contracts/native-point-light-descriptor.ts';
import { nativeControllerComponentDefinitions } from '../resource-validation/native-controller-component-definitions.ts';
import {nativeAnimationSelection} from '../compiler/native-animation.ts';
import {resolveWorkspacePath} from '../compiler/project-path.ts';
import {assertWorkspaceFilePaths} from '../compiler/resource-path.ts';
import {ProjectError} from '../contracts/project.ts';
import { attachGameCapabilityContracts } from './native-capability-contracts.ts';
import { componentRuntimeSupport, inspectGameRuntimeSelection, type ComponentRuntimeSupport } from './runtime-support.ts';
import { validateCapabilityDescriptor } from './capability-schema-validator.ts';
import { admitCapability, type CapabilityAdmission, type CapabilityContract, type CapabilityReferences } from './capability-admission.ts';

export type ComponentDescriptor = {
  type: string;
  label: string;
  capability: 'core' | '2d' | '3d' | 'ui';
  fields: ComponentField[];
  inspectorEditor?: string;
  runtimeSupport?: ComponentRuntimeSupport;
};

export type CapabilityDescriptor = {
  contract?: CapabilityContract;
  admission?: CapabilityAdmission;
  id: 'core' | '2d' | '3d' | 'ui';
  label: string;
  components: ComponentDescriptor[];
  editors: string[];
  runtimeAdapter: string;
  rendererAdapter: string;
  mcpNamespace: string;
  skill: string;
  tests: string[];
  migrationVersion: string;
  buildMetadata: Record<string, unknown>;
  schemaId: string;
  picking: { mode: 'bounds-2d' | 'ray-3d' | 'hierarchy'; stableId: true };
  gizmos: Array<'move' | 'rotate' | 'scale'>;
  semanticCommands: string[];
};

const definitions: CapabilityDescriptor[] = [
  {
    id: 'core',
    label: 'Core authoring',
    components: builtinComponentDefinitions.core,
    editors: ['scene', 'prefab', 'code', 'diff'],
    runtimeAdapter: 'core-runtime',
    rendererAdapter: 'none',
    mcpNamespace: 'core',
    skill: '.agents/skills/author-gameplay-feature/SKILL.md',
    tests: [
      'check:p17:authoring',
      'check:r10:hierarchy-write-parity',
      'check:r10:prefab-write-parity',
      'check:r10:animation-authoring',
    ],
    migrationVersion: '2.0.0-alpha.1',
    buildMetadata: { required: true },
    schemaId: 'aigame://schemas/core-capability/2.0.0-alpha.1',
    picking: { mode: 'hierarchy', stableId: true },
    gizmos: [],
    semanticCommands: [
      'scene.object.create',
      'scene.object.update',
      'scene.object.set_parent',
      'scene.object.set_visibility',
      'scene.object.trash',
      'scene.component.add',
      'scene.component.update',
      'prefab.create',
      'prefab.instantiate',
      'prefab.apply',
      'prefab.revert',
    ],
  },
  {
    id: '2d',
    label: '2D',
    components: builtinComponentDefinitions['2d'],
    editors: ['scene-2d', 'game'],
    runtimeAdapter: 'runtime-2d',
    rendererAdapter: 'renderer-2d-wgpu',
    mcpNamespace: 'capability.2d',
    skill: '.agents/skills/author-2d-scene/SKILL.md',
    tests: ['check:p19:capabilities'],
    migrationVersion: '2.0.0-alpha.1',
    buildMetadata: { shaders: ['shape2d.wgsl', 'sprite2d.wgsl'] },
    schemaId: 'aigame://schemas/capability-2d/2.0.0-alpha.1',
    picking: { mode: 'bounds-2d', stableId: true },
    gizmos: ['move', 'rotate', 'scale'],
    semanticCommands: [
      'scene.object.pick',
      'scene.transform.move',
      'scene.transform.rotate',
      'scene.transform.scale',
      'scene.component.add',
      'scene.component.update',
    ],
  },
  {
    id: '3d',
    label: '3D',
    components: builtinComponentDefinitions['3d'],
    editors: ['scene-3d', 'game', 'material'],
    runtimeAdapter: 'runtime-3d',
    rendererAdapter: 'renderer-3d-wgpu',
    mcpNamespace: 'capability.3d',
    skill: '.agents/skills/author-3d-scene/SKILL.md',
    tests: ['check:p19:capabilities', 'check:r10:3d-write-parity'],
    migrationVersion: '2.0.0-alpha.1',
    buildMetadata: { shaders: ['primitive3d.wgsl'] },
    schemaId: 'aigame://schemas/capability-3d/2.0.0-alpha.1',
    picking: { mode: 'ray-3d', stableId: true },
    gizmos: ['move', 'rotate', 'scale'],
    semanticCommands: [
      'scene.object.pick',
      'scene.transform.move',
      'scene.transform.rotate',
      'scene.transform.scale',
      'scene.component.add',
      'scene.component.update',
    ],
  },
  {
    id: 'ui',
    label: 'UI',
    components: builtinComponentDefinitions.ui,
    editors: ['ui'],
    runtimeAdapter: 'runtime-ui',
    rendererAdapter: 'renderer-ui-wgpu',
    mcpNamespace: 'capability.ui',
    skill: '.agents/skills/author-ui/SKILL.md',
    tests: ['check:p19:capabilities', 'check:r10:ui-write-parity'],
    migrationVersion: '2.0.0-alpha.1',
    buildMetadata: {},
    schemaId: 'aigame://schemas/capability-ui/2.0.0-alpha.1',
    picking: { mode: 'bounds-2d', stableId: true },
    gizmos: ['move', 'scale'],
    semanticCommands: [
      'scene.object.pick',
      'scene.transform.move',
      'scene.transform.scale',
      'scene.component.add',
      'scene.component.update',
    ],
  },
];

export function capabilitiesFor(
  enabled: string[],
  resources?: CapabilityReferences,
): CapabilityDescriptor[] {
  const wanted = new Set([
    'core',
    ...enabled.filter((id) => ['2d', '3d', 'ui'].includes(id)),
  ]);
  return definitions
    .filter((definition) => wanted.has(definition.id))
    .map((definition) => {
      const clone = structuredClone(definition);
      clone.admission = admitCapability(definition, resources);
      clone.components = clone.components.map((component) => ({
        ...component,
        inspectorEditor:
          component.inspectorEditor ?? `builtin:${component.type}`,
      }));
      validateCapabilityDescriptor(clone);
      return clone;
    });
}

export function componentFor(
  enabled: string[],
  type: string,
): ComponentDescriptor | null {
  return (
    capabilitiesFor(enabled)
      .flatMap((capability) => capability.components)
      .find((component) => component.type === type) ?? null
  );
}

export function parseProjectComponents(source: string): ComponentDescriptor[] {
  const document = JSON.parse(source) as {
    schemaVersion?: unknown;
    components?: unknown;
  };
  if (
    document.schemaVersion !== '2.0.0-alpha.1' ||
    !Array.isArray(document.components)
  )
    throw new Error('capabilities/components.json 格式无效。');
  const components = document.components.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('项目 Component 描述必须是对象。');
    const component = value as Partial<ComponentDescriptor>;
    if (
      typeof component.type !== 'string' ||
      !component.type.includes(':') ||
      typeof component.label !== 'string' ||
      !Array.isArray(component.fields)
    )
      throw new Error('项目 Component 缺少 type、label 或 fields。');
    const fields = component.fields.map((field) => {
      if (!field || typeof field !== 'object' || Array.isArray(field))
        throw new Error(`${component.type} 字段描述无效。`);
      const item = field as Partial<ComponentField>;
      if (
        typeof item.name !== 'string' ||
        ![
          'number',
          'string',
          'boolean',
          'vec2',
          'vec3',
          'color',
          'resource',
        ].includes(String(item.type)) ||
        item.default === undefined
      )
        throw new Error(`${component.type} 字段缺少 name、type 或 default。`);
      return structuredClone(item as ComponentField);
    });
    if (new Set(fields.map((field) => field.name)).size !== fields.length)
      throw new Error(`${component.type} 包含重复字段。`);
    return {
      type: component.type,
      label: component.label,
      capability: 'core' as const,
      fields,
      inspectorEditor:
        typeof component.inspectorEditor === 'string'
          ? component.inspectorEditor
          : 'generated:fields',
    };
  });
  if (
    new Set(components.map((component) => component.type)).size !==
    components.length
  )
    throw new Error('项目 Component type 不能重复。');
  return components;
}

const defaultComponentRegistry = 'capabilities/components.json';

export function projectComponents(
  projectRoot: string,
  registry = defaultComponentRegistry,
  version?: string,
): ComponentDescriptor[] {
  assertWorkspaceFilePaths(projectRoot, [registry]);
  const path = resolveWorkspacePath(projectRoot, registry);
  if (!existsSync(path)) return [];
  const info = statSync(path);
  if (!info.isFile() || info.size > 8 * 1024 * 1024)
    throw new ProjectError('COMPONENT_REGISTRY_INVALID', `组件注册表无法读取：${registry}`, {path: registry});
  return studioRegistryComponents(readFileSync(path, 'utf8'), registry, version);
}

export function studioRegistryComponents(source: string, registry: string, version?: string) {
  if (Buffer.byteLength(source, 'utf8') > 8 * 1024 * 1024)
    throw new ProjectError('COMPONENT_REGISTRY_INVALID', `组件注册表超过大小上限：${registry}`, {path: registry});
  const entries = parseProjectComponents(source);
  // Some /2 manifests keep explicit engine-shaped runtime declarations in a
  // separate file. Studio already supplies those built-in editing controls.
  if (version === 'game-project/2' && registry !== defaultComponentRegistry) {
    const builtin = new Set(definitions.flatMap(capability => capability.components.map(c => c.type)));
    return entries.filter(c => !builtin.has(c.type));
  }
  return entries;
}

export function capabilitiesForProject(
  projectRoot: string,
  enabled: string[],
  resources?: CapabilityReferences,
  options: {components?: readonly ComponentDescriptor[]; selection?: ReturnType<typeof inspectGameRuntimeSelection>} = {},
): CapabilityDescriptor[] {
  const capabilities = capabilitiesFor(enabled, resources);
  const selection = options.selection ?? inspectGameRuntimeSelection(projectRoot);
  // The ordinary editor and AI mutations must use the same selected fields as
  // compiler admission. Earlier manifests retain their own smaller contracts.
  if (!selection.problem && ['game-project/9', 'game-project/10'].includes(selection.version ?? '')) {
    if(selection.version==='game-project/10')for(const d of [MESH_VARIANTS_DESCRIPTOR,WATER_INTERACTION_DESCRIPTOR])capabilities.find(c=>c.id==='3d')?.components.push({...structuredClone(d),capability:'3d',fields:structuredClone(d.fields) as ComponentField[],inspectorEditor:'generated:fields'});
    if(selection.version==='game-project/10')capabilities.find(c=>c.id==='3d')?.components.push({...structuredClone(NATIVE_PARTICLE_MEDIUM_DESCRIPTOR),capability:'3d',fields:structuredClone(NATIVE_PARTICLE_MEDIUM_DESCRIPTOR.fields) as ComponentField[],inspectorEditor:'generated:fields'});
    if(selection.version==='game-project/10')capabilities.find(c=>c.id==='3d')?.components.push({...structuredClone(NATIVE_ENVIRONMENT_DESCRIPTOR),capability:'3d',fields:structuredClone(NATIVE_ENVIRONMENT_DESCRIPTOR.fields) as ComponentField[],inspectorEditor:'generated:fields'});
    if(selection.version==='game-project/10')capabilities.find(c=>c.id==='3d')?.components.push({...structuredClone(NATIVE_CAMERA_IMAGING_DESCRIPTOR),capability:'3d',fields:structuredClone(NATIVE_CAMERA_IMAGING_DESCRIPTOR.fields) as ComponentField[],inspectorEditor:'generated:fields'});
    capabilities.find(capability => capability.id === '3d')?.components.push({
      ...structuredClone(NATIVE_BURST3D_DESCRIPTOR), capability:'3d',
      fields:structuredClone(NATIVE_BURST3D_DESCRIPTOR.fields) as ComponentField[], inspectorEditor:'generated:fields',
    });
    // Registration exposes the compiler-owned fields; runtime selection and
    // admission still decide whether this component can execute.
    capabilities.find(capability => capability.id === '3d')?.components.push({
      ...structuredClone(NATIVE_POINT_LIGHT_DESCRIPTOR),
      capability: '3d',
      fields: structuredClone(NATIVE_POINT_LIGHT_DESCRIPTOR.fields) as ComponentField[],
      inspectorEditor: 'generated:fields',
    });
    for (const selected of [NATIVE_CAMERA3D_DESCRIPTOR, NATIVE_MATERIAL_DESCRIPTOR, NATIVE_DIRECTIONAL_LIGHT_DESCRIPTOR]) {
      const component = capabilities.flatMap(capability => capability.components).find(candidate => candidate.type === selected.type);
      if (component) component.fields = structuredClone(selected.fields) as ComponentField[];
    }
  }
  const core = capabilities.find((capability) => capability.id === 'core');
  // Cold authoring discovery uses engine fields and declared parameter aliases.
  // Source pins are validated at execution admission, allowing a coherent
  // resource+pin transaction to pass through intermediate authoring states.
  // Registration alone grants no
  // runtime/host/performance qualification.
  if (core && selection.animation === 'native-scene-animation/3') {
    const bounded=(path:string,limit:number)=>{
      const root=realpathSync(projectRoot),target=realpathSync(join(root,path)),within=relative(root,target);
      if(isAbsolute(within)||within==='..'||within.startsWith('..\\')||within.startsWith('../')||!statSync(target).isFile()||statSync(target).size>limit)throw new Error('Controller authoring source escapes project or exceeds budget.');
      const bytes=readFileSync(target);if(bytes.length>limit)throw new Error('Controller authoring byte budget.');return JSON.parse(bytes.toString('utf8'));
    };
    const manifest=bounded('scripts/runtime.json',1024*1024),selection=nativeAnimationSelection(manifest.animation,manifest.version);
    if(!selection||!('controllers' in selection)||typeof selection.controllers!=='string')throw new Error('Controller selection changed during discovery.');
    const document=bounded(selection.controllers,4*1024*1024);
    if(!['native-animation-controller/1','native-animation-controller/2'].includes(document.version))throw new Error('Unsupported controller authoring document.');
    for(const component of nativeControllerComponentDefinitions(document.runtimeSource))
      core.components.push({type:component.type,label:component.label,capability:'core',fields:structuredClone(component.fields) as ComponentField[],inspectorEditor:'generated:fields'});
  }
  const custom = options.components ?? projectComponents(projectRoot, selection.registry, selection.version ?? undefined);
  const builtIn = new Set(
    capabilities.flatMap((capability) =>
      capability.components.map((component) => component.type),
    ),
  );
  const collision = custom.find((component) => builtIn.has(component.type));
  if (collision)
    throw new Error(`项目 Component 与内置 type 冲突：${collision.type}`);
  if (core) core.components.push(...custom);
  const support = componentRuntimeSupport(projectRoot);
  for (const capability of capabilities)
    for (const component of capability.components)
      component.runtimeSupport = support(
        component.type,
        builtIn.has(component.type),
      );
  attachGameCapabilityContracts(projectRoot, capabilities, resources);
  return capabilities;
}

export function componentForProject(
  projectRoot: string,
  enabled: string[],
  type: string,
  components?: readonly ComponentDescriptor[],
): ComponentDescriptor | null {
  return (
    capabilitiesForProject(projectRoot, enabled, undefined, {components})
      .flatMap((capability) => capability.components)
      .find((component) => component.type === type) ?? null
  );
}
import { existsSync, readFileSync,realpathSync,statSync } from 'node:fs';
import { join,relative,isAbsolute } from 'node:path';
