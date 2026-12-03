import type { ProjectionWorld } from '../contracts/session-projection-ports.ts';
import type { NativeUiStateChange, NativeUiStateFields } from '../contracts/session-data.ts';
import type { NativeUiStateDocument } from '../contracts/compiled-project.ts';
import type { NativeWorldChanges } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';

type Key = { object: string; component: string };
const address = (key: Key) => `${key.object}\0${key.component}`;
const same = (a: NativeUiStateFields | undefined, b: NativeUiStateFields) =>
  a?.text === b.text && a.visible === b.visible && a.enabled === b.enabled;

/** Committed projection only. Indexed invalidation and a coalesced bounded journal;
 * no source parse, layout, or scan of unchanged UI nodes during a Tick. */
export class NativeUiStateProjection {
  readonly #source: NativeUiStateDocument[];
  readonly #bindings = new Map<
    string,
    {
      key: Key;
      targets: Array<{ document: string; node: string; limit: number }>;
    }
  >();
  readonly #objects = new Map<string, Set<string>>();
  readonly #rows = new Map<string, Map<string, NativeUiStateFields>>();
  readonly #pending = new Map<string, NativeUiStateChange>();
  #replace = true;
  #converted = 0;
  #changed = 0;

  constructor(world: ProjectionWorld, source: NativeUiStateDocument[]) {
    this.#source = structuredClone(source);
    for (const document of this.#source) {
      this.#rows.set(document.id, new Map());
      for (const binding of document.bindings) {
        const id = address(binding.key);
        const entry = this.#bindings.get(id) ?? {
          key: binding.key,
          targets: [],
        };
        entry.targets.push({
          document: document.id,
          node: binding.node,
          limit: binding.maxTextBytes,
        });
        this.#bindings.set(id, entry);
        const members = this.#objects.get(binding.key.object) ?? new Set();
        members.add(id);
        this.#objects.set(binding.key.object, members);
      }
    }
    for (const id of this.#bindings.keys()) this.#update(world, id);
  }
  recreate(world: ProjectionWorld) {
    return new NativeUiStateProjection(world, this.#source);
  }
  get work() {
    return {
      convertedStates: this.#converted,
      changedNodes: this.#changed,
      pendingNodes: this.#pending.size,
    };
  }
  /** Full projection is cold/requested only, e.g. mounting a document. */
  snapshot(
    document: string,
  ): ReadonlyArray<Readonly<{ node: string; fields: NativeUiStateFields }>> {
    const rows = this.#rows.get(document);
    if (!rows) throw new ProjectError('NATIVE_UI_DOCUMENT_UNKNOWN', document);
    return Object.freeze(
      [...rows].map(([node, fields]) => Object.freeze({ node, fields })),
    );
  }
  /** One consumer drains committed changes; repeated idle drains allocate no rows. */
  drain() {
    if (!this.#replace && !this.#pending.size) return undefined;
    const result = Object.freeze({
      replace: this.#replace,
      changes: Object.freeze([...this.#pending.values()]),
    });
    this.#replace = false;
    this.#pending.clear();
    return result;
  }
  update(world: ProjectionWorld, changes: NativeWorldChanges) {
    const dirty = new Set<string>();
    for (const { key } of changes.components) {
      const id = address(key);
      if (this.#bindings.has(id)) dirty.add(id);
    }
    for (const object of [...changes.objects, ...(changes.objectStates ?? [])])
      for (const id of this.#objects.get(object) ?? []) dirty.add(id);
    for (const id of dirty) this.#update(world, id);
  }
  #update(world: ProjectionWorld, id: string) {
    const binding = this.#bindings.get(id)!;
    this.#converted++;
    const component = world.observe([binding.key]).components[0]!.component;
    const state = component?.value as Record<string, unknown> | undefined;
    if (
      component &&
      (component.component_type !== 'ui:state' ||
        !state ||
        state.schemaVersion !== 'native-ui-state/1' ||
        typeof state.text !== 'string' ||
        typeof state.visible !== 'boolean' ||
        typeof state.enabled !== 'boolean')
    )
      throw new ProjectError(
        'NATIVE_UI_STATE_PROJECTION_INVALID',
        'Invalid bound UI component.',
      );
    const effective = world.objectPresentation(binding.key.object)?.metadata
      .effective;
    const active =
      !!component &&
      component.enabled !== false &&
      (effective?.enabled ?? !world.hasObjectState);
    const fields = Object.freeze({
      text: (state?.text ?? '') as string,
      visible:
        active &&
        (effective?.visible ?? !world.hasObjectState) &&
        state?.visible === true,
      enabled: active && state?.enabled === true,
    });
    const bytes = Buffer.byteLength(fields.text);
    if (binding.targets.some((target) => bytes > target.limit))
      throw new ProjectError(
        'NATIVE_UI_STATE_PROJECTION_INVALID',
        'UI text exceeds source reservation.',
      );
    for (const target of binding.targets) {
      const rows = this.#rows.get(target.document)!;
      if (same(rows.get(target.node), fields)) continue;
      rows.set(target.node, fields);
      this.#changed++;
      this.#pending.set(
        `${target.document}\0${target.node}`,
        Object.freeze({ document: target.document, node: target.node, fields }),
      );
    }
  }
}
