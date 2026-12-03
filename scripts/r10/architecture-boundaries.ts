import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export type Domain = { id: string; mayDependOn: string[] };
export function validateDomainGraph(domains: Domain[]) {
  const byId = new Map(domains.map((domain) => [domain.id, domain]));
  assert.equal(byId.size, domains.length, 'Duplicate domain');
  const visited = new Set<string>(),
    pending = new Set<string>();
  function visit(id: string) {
    assert(!pending.has(id), `Cyclic target dependency: ${id}`);
    if (visited.has(id)) return;
    const domain = byId.get(id);
    assert(domain, `Unknown domain: ${id}`);
    pending.add(id);
    for (const dependency of domain.mayDependOn) visit(dependency);
    pending.delete(id);
    visited.add(id);
  }
  for (const domain of domains) visit(domain.id);
}
export function validateDependency(
  from: string,
  to: string,
  domains: Domain[],
) {
  const domain = domains.find((entry) => entry.id === from);
  assert(domain, `Unknown dependency owner: ${from}`);
  assert(
    domain.mayDependOn.includes(to),
    `Forbidden dependency: ${from} -> ${to}`,
  );
}
export type SharedSymbol = {
  id: string;
  source: string;
  name: string;
  owner: string;
};
export type InternalPort = {
  id: string;
  owner: string;
  availability: 'EXISTING_RELOCATE' | 'NOT_IMPLEMENTED';
  publicAvailable: boolean;
};
export function validateDeclarations(
  symbols: SharedSymbol[],
  ports: InternalPort[],
  domains: Domain[],
) {
  for (const entries of [symbols, ports])
    assert.equal(
      new Set(entries.map((entry) => entry.id)).size,
      entries.length,
      'Duplicate shared ownership',
    );
  for (const symbol of symbols) {
    assert(
      domains.some((domain) => domain.id === symbol.owner),
      `Unknown shared symbol owner: ${symbol.id}`,
    );
    assert(
      new RegExp(
        `\\b(?:type|interface|struct|enum|trait)\\s+${symbol.name}\\b`,
        'u',
      ).test(readFileSync(symbol.source, 'utf8')),
      `Missing actual declaration: ${symbol.id}`,
    );
  }
  for (const port of ports) {
    assert(
      domains.some((domain) => domain.id === port.owner),
      `Unknown port owner: ${port.id}`,
    );
    assert(
      !port.publicAvailable,
      `Internal port cannot claim public capability: ${port.id}`,
    );
    assert(
      ['EXISTING_RELOCATE', 'NOT_IMPLEMENTED'].includes(port.availability),
      `Invalid availability: ${port.id}`,
    );
  }
}
