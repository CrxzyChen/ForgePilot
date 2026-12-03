import type {
  ProjectReference,
  ProjectReferenceIndex,
  ProjectSymbol,
  ProjectSymbolKind,
} from './studio-language-service.ts';

/** Derived address: equal local IDs in a Scene and its Prefab are different declarations. */
export function projectSymbolKey(
  kind: ProjectSymbolKind,
  id: string,
  path: string,
): string {
  return kind === 'scene' || kind === 'object' || kind === 'component'
    ? `${kind}:${JSON.stringify([path, id])}`
    : `${kind}:${id}`;
}

/** Ownership edges only run outward. Shared types/scripts never pull in other instances. */
const reverseRelations = new Set<ProjectReference['relation']>([
  'declares-source',
  'uses-module',
  'queries-component',
  'uses-message',
  'validates-with',
]);

export function createProjectReferenceGraph(index: ProjectReferenceIndex) {
  const symbols = new Map(index.symbols.map((symbol) => [symbol.key, symbol]));
  const byId = new Map<string, ProjectSymbol[]>(),
    byPath = new Map<string, ProjectSymbol[]>();
  const neighbors = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    if (!symbols.has(from) || !symbols.has(to)) return;
    const values = neighbors.get(from) ?? new Set<string>();
    values.add(to);
    neighbors.set(from, values);
  };
  for (const symbol of index.symbols) {
    const ids = byId.get(symbol.id) ?? [];
    ids.push(symbol);
    byId.set(symbol.id, ids);
    const paths = byPath.get(symbol.path) ?? [];
    paths.push(symbol);
    byPath.set(symbol.path, paths);
  }
  for (const reference of index.references) {
    add(reference.from, reference.to);
    if (reverseRelations.has(reference.relation))
      add(reference.to, reference.from);
  }
  const reach = (seeds: Iterable<string>) => {
    const selected = new Set<string>(),
      pending = [...seeds];
    for (let i = 0; i < pending.length; i++) {
      const key = pending[i]!;
      if (selected.has(key) || !symbols.has(key)) continue;
      selected.add(key);
      for (const next of neighbors.get(key) ?? [])
        if (!selected.has(next)) pending.push(next);
    }
    return selected;
  };
  return {
    select(filter: { id?: string; path?: string }): ProjectReferenceIndex {
      const candidates =
        filter.id !== undefined
          ? (byId.get(filter.id) ?? [])
          : filter.path !== undefined
            ? (byPath.get(filter.path) ?? [])
            : index.symbols;
      const selected = reach(
        candidates
          .filter((s) => filter.path === undefined || s.path === filter.path)
          .map((s) => s.key),
      );
      return {
        symbols: index.symbols.filter((s) => selected.has(s.key)),
        references: index.references.filter(
          (r) => selected.has(r.from) && selected.has(r.to),
        ),
      };
    },
    objectLinks(path: string, id: string): ProjectSymbol[] {
      const own = projectSymbolKey('object', id, path),
        selected = reach([own]);
      selected.delete(own);
      // Visit only the object's dependency closure; unrelated scene size does not drive this selection.
      return [...selected]
        .map((key) => symbols.get(key)!)
        .sort(
          (a, b) =>
            a.kind.localeCompare(b.kind) ||
            a.id.localeCompare(b.id) ||
            a.path.localeCompare(b.path),
        );
    },
  };
}
