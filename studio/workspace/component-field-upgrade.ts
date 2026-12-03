import { satisfiesComponentFieldConstraints } from '../resource-validation/component-field-constraints.ts';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { capabilitiesForProject, parseProjectComponents, studioRegistryComponents, type ComponentDescriptor } from '../capabilities/capability-registry.ts';
import type { ComponentField } from '../contracts/component-definitions.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS } from '../contracts/scene-resource-context.ts';
import { assertWorkspaceFilePaths } from '../compiler/resource-path.ts';
import { parseProjectManifest } from '../project/project-schema.ts';
import { formatAuthoringJson } from './authoring-json.ts';
import {
  validateComponentData,
  type AuthoringFileState,
} from './scene-authoring-service.ts';
import { SceneRuntimeSources } from './scene-runtime-sources.ts';
import { WORKSPACE_FINGERPRINT_EXCLUDED } from './workspace-fingerprint.ts';

type AddedFields = Map<string, ComponentField[]>;
const standardRegistry = 'capabilities/components.json';

/** Validate the value that is about to be written into existing project source.
 * The native registry still admits the descriptor and its selected contract. */
function assertFieldDefault(type: string, field: ComponentField): void {
  validateComponentData(
    { type, label: type, capability: 'core', fields: [field] },
    { [field.name]: field.default },
    true,
  );
  if (!satisfiesComponentFieldConstraints(field, field.default)) {
    throw new ProjectError(
      'COMPONENT_FIELD_INVALID',
      `${type}.${field.name} 的默认值不满足字段约束。`,
      { componentType: type, field: field.name },
    );
  }
}

function previousRegistry(before: string): ComponentDescriptor[] | undefined {
  // Skip normal scene and script edits before resolving manifest ownership.
  // Empty registries and escaped JSON keys also participate in validation.
  if (!before.trimStart().startsWith('{')) return;
  if (
    !before.includes('\\u') &&
    ((!before.includes('"fields"') && !/"components"\s*:\s*\[\s*\]/u.test(before)) ||
      !before.includes('"schemaVersion"') ||
      !before.includes('"components"'))
  )
    return;
  // Ordinary source saves can also repair invalid JSON or replace a non-registry
  // document. Only an edit to an existing project registry has a migration base.
  try {
    return parseProjectComponents(before);
  } catch {
    return;
  }
}

function registryAdditions(previous: ComponentDescriptor[], next: ComponentDescriptor[]): AddedFields | undefined {
  const priorFields = new Map(
    previous.map((c) => [c.type, new Set(c.fields.map((f) => f.name))]),
  );
  const additions: AddedFields = new Map();
  for (const descriptor of next) {
    const old = priorFields.get(descriptor.type);
    if (!old) continue;
    const added = descriptor.fields.filter((f) => !old.has(f.name));
    if (added.length) additions.set(descriptor.type, added);
  }
  return additions.size ? additions : undefined;
}

function authoredPaths(root: string, scenesDirectory: string): string[] {
  const paths: string[] = [];
  const visit = (parent: string) => {
    for (const file of readdirSync(join(root, parent), {
      withFileTypes: true,
    })) {
      const path = posix.join(parent, file.name);
      if (file.isDirectory()) {
        if (!WORKSPACE_FINGERPRINT_EXCLUDED.has(file.name)) visit(path);
      } else if (
        file.isFile() &&
        (/\.(game|scene|prefab)\.json$/iu.test(path) ||
          (path.endsWith('.json') &&
            (path.startsWith(scenesDirectory + '/') ||
              path.startsWith('prefabs/'))))
      ) {
        paths.push(path);
      }
    }
  };
  visit('');
  return paths;
}

/** Extend the same source transaction reviewed by the AI and used for human save/undo.
 * Game manifests select the registry for their scene and all prefab/template instances.
 * Unbound Studio Scene/Prefab documents use the editor's project component registry.
 */
export function planComponentFieldDefaults(
  root: string,
  before: AuthoringFileState[],
  after: AuthoringFileState[],
): void {
  const prior = new Map(before.map((f) => [f.path, f.content]));
  const edits = new Map(after.map((f) => [f.path, f]));
  const selections: Array<{ path: string; source: string; previous: ComponentDescriptor[] }> = [];
  const selectedBy = new Set<string>();
  for (const edit of after) {
    const base = prior.get(edit.path);
    if (edit.content === null || base === edit.content) continue;
    if (edit.content.includes('"registry"') || edit.content.includes('\\u')) {
      // Retargeting a run manifest to an existing malformed file must also
      // fail before publication. Other JSON resources may use the same keys.
      try {
        const manifest = JSON.parse(edit.content);
        if (typeof manifest?.registry === 'string' && typeof manifest.scene === 'string' &&
            (base == null || manifest.registry !== JSON.parse(base)?.registry))
          selectedBy.add(edit.path);
      } catch { /* File-specific source validation handles malformed syntax. */ }
    }
    if (base == null) {
      // New files can satisfy a previously missing manifest selection.
      selections.push({path: edit.path, source: edit.content, previous: []});
      continue;
    }
    const previous = previousRegistry(base);
    if (previous) selections.push({path: edit.path, source: edit.content, previous});
  }
  if (!selections.length && !selectedBy.size) return;

  const canonical = (path: string) => {
    assertWorkspaceFilePaths(root, [path]);
    const absolute = resolveWorkspacePath(root, path);
    return existsSync(absolute) ? realpathSync.native(absolute) : absolute;
  };
  const candidates = new Map(
    after.map((f) => [
      f.path,
      f.content === null ? null : Buffer.from(f.content),
    ]),
  );
  const runtime = new SceneRuntimeSources(root, candidates, SCENE_RESOURCE_CONTEXT_LIMITS.metadataBytes);
  const selectedRegistries = new Map<string, Set<string | undefined>>();
  for (const [manifestPath, {value}] of runtime.manifests) {
    if (typeof value.registry !== 'string') continue;
    const key = canonical(value.registry);
    const versions = selectedRegistries.get(key) ?? new Set<string | undefined>();
    versions.add(typeof value.version === 'string' ? value.version : undefined);
    selectedRegistries.set(key, versions);
    if (selectedBy.has(manifestPath) && !selections.some(s => canonical(s.path) === key)) {
      const source = edits.get(value.registry)?.content;
      if (source !== null && (source !== undefined || existsSync(key))) {
        if (source === undefined && statSync(key).size > 8 * 1024 * 1024)
          throw new ProjectError('COMPONENT_REGISTRY_INVALID', `组件注册表超过大小上限：${value.registry}`, {path: value.registry});
        selections.push({path: value.registry, source: source ?? readFileSync(key, 'utf8'), previous: []});
      }
    }
  }
  const standard = canonical(standardRegistry);
  const upgrades = new Map<string, AddedFields>();
  const owned = selections.filter(s => {
    const key = canonical(s.path);
    return key === standard || selectedRegistries.has(key);
  });
  if (!owned.length) return;
  const projectPath = 'project.aigame.json';
  const project = parseProjectManifest(
    edits.get(projectPath)?.content ??
      readFileSync(resolveWorkspacePath(root, projectPath), 'utf8'),
  );
  for (const { path, source, previous } of owned) {
    const key = canonical(path);
    if (key !== standard) {
      for (const version of selectedRegistries.get(key)!) {
        try {
          const components = studioRegistryComponents(source, path, version);
          capabilitiesForProject(root, project.capabilities, undefined, {components});
        } catch (error) {
          throw new ProjectError('COMPONENT_REGISTRY_INVALID', `组件注册表无效：${path}。 ${String(error)}`, {path});
        }
      }
    }
    const additions = registryAdditions(previous, parseProjectComponents(source));
    if (!additions) continue;
    for (const [type, fields] of additions)
      for (const field of fields) assertFieldDefault(type, field);
    upgrades.set(key, additions);
  }
  if (!upgrades.size) return;

  const sources = new Map<string, { path: string; owners: Set<string> }>();
  const own = (path: string, owner?: string) => {
    const key = canonical(path);
    const source = sources.get(key) ?? { path, owners: new Set<string>() };
    if (owner) source.owners.add(owner);
    sources.set(key, source);
  };
  for (const manifest of runtime.manifests.values()) {
    const value = manifest.value;
    if (typeof value.registry !== 'string') continue;
    const owner = canonical(value.registry);
    if (typeof value.scene === 'string') own(value.scene, owner);
    if (Array.isArray(value.prefabs))
      for (const prefab of value.prefabs)
        if (typeof prefab === 'string') own(prefab, owner);
  }
  if (upgrades.has(standard)) {
    own(project.entry.scene);
    for (const path of authoredPaths(root, project.paths.scenes)) own(path);
  }
  const physicalEdits = new Map(
    after.map((edit) => [canonical(edit.path), edit]),
  );
  for (const [key, source] of sources) {
    const { path, owners } = source;
    const activeOwners = owners.size ? [...owners] : [standard];
    const fields = activeOwners.flatMap((owner) => upgrades.get(owner) ?? []);
    if (!fields.length) continue;
    const edit = physicalEdits.get(key);
    if (edit?.content === null) continue;
    let base: string;
    let document;
    try {
      base =
        edit?.content ?? readFileSync(resolveWorkspacePath(root, path), 'utf8');
      document = JSON.parse(base);
      if (
        document?.schemaVersion !== '2.0.0-alpha.1' ||
        typeof document.id !== 'string' ||
        typeof document.name !== 'string' ||
        !(
          ['2d', '3d', 'mixed', 'ui'].includes(document.space) ||
          Array.isArray(document.rootObjectIds)
        ) ||
        !Array.isArray(document.objects) ||
        !document.objects.every(
          (o: SceneObjectDocument) =>
            Array.isArray(o?.components) &&
            o.components.every(
              (c) =>
                typeof c?.type === 'string' &&
                c.data &&
                typeof c.data === 'object' &&
                !Array.isArray(c.data),
            ),
        )
      )
        throw Error('无效的场景或 Prefab');
    } catch (cause) {
      if (!owners.size) continue;
      throw new ProjectError(
        'COMPONENT_FIELD_MIGRATION_SOURCE_INVALID',
        `无法迁移选定的场景或 Prefab：${path}。`,
        { path, reason: String(cause) },
      );
    }
    let changed = false;
    for (const object of document.objects as SceneObjectDocument[]) {
      for (const component of object.components) {
        const missing = fields
          .flatMap((added) => added.get(component.type) ?? [])
          .filter((f) => !Object.hasOwn(component.data, f.name));
        if (!missing.length) continue;
        if (activeOwners.length > 1) {
          throw new ProjectError(
            'COMPONENT_FIELD_MIGRATION_AMBIGUOUS',
            '共享场景或 Prefab 选用了不同的组件声明。请显式迁移此文件。',
            {
              path,
              objectId: object.id,
              componentId: component.id,
              componentType: component.type,
              fields: missing.map((f) => f.name),
            },
          );
        }
        const defaults = Object.fromEntries(
          missing.map((f) => [f.name, f.default]),
        );
        component.data = { ...component.data, ...defaults };
        changed = true;
      }
    }
    if (!changed) continue;
    const content = formatAuthoringJson(document, base);
    if (edit) edit.content = content;
    else {
      before.push({ path, content: base });
      after.push({ path, content });
    }
  }
}
