const matches = (path, pattern) =>
  pattern.endsWith('/') ? path.startsWith(pattern) : path === pattern;
const any = (path, patterns = []) =>
  patterns.some((pattern) => matches(path, pattern));
export function dependencyViolations(paths, graph, policy) {
  const violations = [];
  const add = (rule, edge, reason) =>
    violations.push({ rule, ...edge, reason });
  const owns = (path, rule) =>
    any(path, rule.sources) && !any(path, rule.excludeSources);
  const owned = (path) =>
    policy.rules.some((rule) => rule.ownsSources !== false && owns(path, rule));
  for (const edge of graph.edges) {
    if (policy.retired.includes(edge.to))
      add('retired-entry', edge, 'Retired import');
    for (const rule of policy.rules) {
      if (!owns(edge.from, rule)) continue;
      if (rule.allow && !any(edge.to, rule.allow))
        add(rule.id, edge, 'Outside allowed dependencies');
      if (any(edge.to, rule.deny)) add(rule.id, edge, 'Forbidden dependency');
    }
  }
  const outgoing = new Map(
    paths.map((path) => [
      path,
      graph.edges.filter((e) => !e.typeOnly && e.from === path),
    ]),
  );
  for (const rule of policy.rules.filter((rule) => rule.transitiveDeny)) {
    for (const origin of paths.filter((path) => owns(path, rule))) {
      const visited = new Set([origin]),
        queue = [{ file: origin, chain: [] }];
      while (queue.length) {
        const { file, chain } = queue.shift();
        for (const edge of outgoing.get(file) ?? []) {
          const next = [...chain, edge];
          if (any(edge.to, rule.transitiveDeny))
            add(
              rule.id,
              { from: origin, to: edge.to, chain: next },
              'Forbidden runtime dependency through import chain',
            );
          if (!visited.has(edge.to)) {
            visited.add(edge.to);
            queue.push({ file: edge.to, chain: next });
          }
        }
      }
    }
  }
  for (const site of graph.unresolved)
    if (owned(site.file))
      add('unresolved-target', site, 'Cannot resolve target dependency');
  for (const site of graph.dynamicSites)
    if (owned(site.file))
      add(
        'computed-import',
        site,
        'Target modules require statically addressable imports',
      );
  for (const path of paths)
    if (policy.retired.includes(path))
      add('retired-entry', { file: path }, 'Retired implementation restored');
  return violations;
}
