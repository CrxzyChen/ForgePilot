import assert from 'node:assert/strict';
import { readJson } from './r10/architecture-inventory.ts';
import { validateDeclarations, validateDependency, validateDomainGraph } from './r10/architecture-boundaries.ts';
import { runArchitectureGate } from './r10/evidence.ts';

const file = 'docs/design/R10-ARCHITECTURE-BOUNDARIES.json';
const spec = readJson(file);
const plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
runArchitectureGate(
  'P64-02',
  [
    {
      id: 'P64-02-C1',
      run() {
        assert.deepEqual(
          spec.domains,
          plan.ownership.map(
            (domain: { id: string; mayDependOn: string[] }) => ({
              id: domain.id,
              mayDependOn: domain.mayDependOn,
            }),
          ),
        );
        validateDomainGraph(spec.domains);
        validateDependency('guest', 'world', spec.domains);
        assert.throws(
          () => validateDependency('world', 'guest', spec.domains),
          /Forbidden dependency/u,
        );
        return {
          positiveGraph: 'acyclic',
          forbidden: 'world -> guest',
          rejected: true,
        };
      },
    },
    {
      id: 'P64-02-C2',
      run() {
        validateDeclarations(
          spec.sharedSymbols,
          spec.internalPorts,
          spec.domains,
        );
        assert.throws(
          () => validateDependency('compiler', 'control', spec.domains),
          /Forbidden dependency/u,
        );
        return {
          symbols: spec.sharedSymbols.length,
          ports: spec.internalPorts.length,
          forbidden: 'compiler -> editor/control',
          rejected: true,
        };
      },
    },
    {
      id: 'P64-02-C3',
      run() {
        const ports = structuredClone(spec.internalPorts);
        assert(
          ports.some(
            (port: { availability: string }) =>
              port.availability === 'NOT_IMPLEMENTED',
          ),
        );
        ports.find(
          (port: { availability: string }) =>
            port.availability === 'NOT_IMPLEMENTED',
        ).publicAvailable = true;
        assert.throws(
          () => validateDeclarations(spec.sharedSymbols, ports, spec.domains),
          /cannot claim public capability/u,
        );
        assert.equal(plan.scopePolicy.mode, 'FRAMEWORK_ONLY');
        return {
          unavailableExtensionCannotAdvertiseSuccess: true,
          actualProductionDependencyEnforcement: 'P68-01_NOT_IMPLEMENTED',
        };
      },
    },
  ],
  [
    file,
    'docs/design/R10-ARCHITECTURE-PLAN.json',
    'scripts/check-r10-architecture-boundaries.ts',
    'scripts/r10/architecture-boundaries.ts',
    'scripts/r10/evidence.ts',
    ...new Set(
      spec.sharedSymbols.map((symbol: { source: string }) => symbol.source),
    ),
  ] as string[],
  {
    before: 'Target dependency matrix and port/type owners not machine-frozen',
    after:
      'Explicit target graph, shared symbol/port owners and unavailable extension admission checks',
    runtimeEffect: 'NONE',
    enforcementScope:
      'TARGET_CONTRACT_ONLY; actual source enforcement belongs to P68-01',
  },
);
