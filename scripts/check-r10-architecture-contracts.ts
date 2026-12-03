import { currentEvolutionInputs } from './r10/current-contract-evolution.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  assertRuntimeSequence,
  isRuntimeSemanticId,
  isRuntimeSessionId,
  RUNTIME_PROTOCOL_VERSION,
} from '../studio/contracts/runtime-session-protocol.ts';
import {
  declarationTexts,
  validateContractSource,
} from './r10/architecture-contracts.ts';
import { digest, readJson, walk } from './r10/architecture-inventory.ts';
import { runArchitectureGate } from './r10/evidence.ts';
import { existingRegression } from './r10/architecture-regression.ts';
import {
  preservedSchemaSource,
  preservedTypedContractSource,
} from './r10/contract-evolution.ts';
import evolution from '../docs/design/ENGINE-CONTRACT-EVOLUTION.json' with { type: 'json' };

const baseline = readJson('docs/design/R10-CONTRACT-MOVES.json');
const files = walk('studio/contracts').filter((path) => path.endsWith('.ts'));
runArchitectureGate(
  'P65-02',
  [
    {
      id: 'P65-02-C1',
      run() {
        const program = ts.createProgram(files, {
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          allowImportingTsExtensions: true,
          types: [],
          resolveJsonModule: true,
          esModuleInterop: true,
          lib: ['lib.es2022.d.ts'],
        });
        const diagnostics = ts.getPreEmitDiagnostics(program);
        assert.equal(
          diagnostics.length,
          0,
          diagnostics
            .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
            .join('\n'),
        );
        for (const move of baseline.moves) {
          assert.equal(digest(readFileSync(move.baseline)), move.sha256);
          assert.deepEqual(
            declarationTexts(move.current, move.names),
            declarationTexts(move.baseline, move.names),
            move.current,
          );
        }
        const typedEvolutions = files
          .map((path) => ({ path, ...preservedTypedContractSource(path) }))
          .filter((entry) => entry.evolved)
          .map(({ path, contract, exactCurrentSha256 }) => ({
            path,
            contract,
            exactCurrentSha256,
          }));
        return {
          contracts: files.length,
          isolatedTypeDiagnostics: 0,
          preservedDeclarationsAndProtocolFunctions:
            baseline.moves.length - typedEvolutions.length,
          exactAuthorizedTypedEvolutions: typedEvolutions,
        };
      },
    },
    {
      id: 'P65-02-C2',
      run() {
        const imports = files.reduce(
          (total, path) => total + validateContractSource(path),
          0,
        );
        assert.throws(
          () =>
            validateContractSource(
              'studio/contracts/injected.ts',
              "import type { SceneDocument } from '../workspace/scene-authoring-service.ts';",
            ),
          /Editor dependency in contract/u,
        );
        assert.throws(
          () =>
            validateContractSource(
              'studio/contracts/injected.ts',
              "type Leaked = import('../electron/renderer/runtime-game-projection.ts').Game;",
            ),
          /Editor dependency in contract/u,
        );
        return {
          checkedImportsAndTypeQueries: imports,
          editorImportRejected: true,
          editorTypeQueryRejected: true,
        };
      },
    },
    {
      id: 'P65-02-C3',
      run() {
        const initial = readJson(
          'artifacts/r10-architecture/inventory/run-MCpN6f/ownership.json',
        ).ownership;
        const schemas = initial.filter((entry: { path: string }) =>
          entry.path.startsWith('schemas/'),
        );
        const schemaEvolutions = [];
        for (const schema of schemas) {
          const preserved = preservedSchemaSource(schema.path, schema.sha256);
          if (preserved.evolved)
            schemaEvolutions.push({ path: schema.path, ...preserved });
          assert.equal(
            digest(readFileSync(preserved.source)),
            schema.sha256,
            schema.path,
          );
        }
        assert.equal(RUNTIME_PROTOCOL_VERSION, '3.0.0-preview.1');
        assert(isRuntimeSessionId('session:preview_1'));
        assert(!isRuntimeSessionId('session/preview'));
        assert(isRuntimeSemanticId('scene:arena'));
        assert(!isRuntimeSemanticId('arena'));
        const previous = {
          sessionId: 'session:preview_1' as const,
          generation: 1,
          sequence: 4,
        };
        assert.doesNotThrow(() =>
          assertRuntimeSequence(previous, { ...previous, sequence: 5 }),
        );
        for (const next of [
          { ...previous, sequence: 4 },
          { ...previous, generation: 2, sequence: 5 },
          { ...previous, sessionId: 'session:other' as const, sequence: 5 },
        ])
          assert.throws(
            () => assertRuntimeSequence(previous, next),
            /RUNTIME_PROTOCOL_SEQUENCE_INVALID/u,
          );
        const reviewedWater = existingRegression('scripts/check-review-water-registration.ts');
        return {
          unchangedSchemas: schemas.length - schemaEvolutions.length,
          exactAuthorizedSchemaEvolutions: schemaEvolutions,
          invalidIdsRejected: 2,
          invalidSequencesRejected: 3,
          protocolVersionUnchanged: true,
          reviewedWater,
        };
      },
    },
  ],
  [
    'scripts/check-r10-architecture-contracts.ts',
    'scripts/check-review-water-registration.ts',
    'scripts/r10/architecture-regression.ts',
    'scripts/r10/architecture-inventory.ts',
    'scripts/engine-product/layered/rendering-api.ts',
    'docs/design/R10-ARCHITECTURE-OWNERSHIP.json',
    'docs/development/contracts/N11-RENDERING-PUBLIC-API.json',
    ...walk('crates/servers/rendering/src').filter(path => path.endsWith('.rs')),
    'scripts/r10/architecture-contracts.ts',
    'scripts/r10/evidence.ts',
    'docs/design/R10-CONTRACT-MOVES.json',
    ...files,
    ...baseline.moves.map((move: { baseline: string }) => move.baseline),
    ...walk('schemas'),
    'docs/design/ENGINE-CONTRACT-EVOLUTION.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'scripts/r10/contract-evolution.ts',
    ...currentEvolutionInputs,
    'artifacts/engine-functional/r14-content-schema-before.json',
    ...evolution.entries.flatMap((entry) => [
      entry.contract,
      entry.beforeSnapshot,
    ]),
  ],
  {
    before:
      'Shared runtime and authoring DTOs depended on editor-owned declarations',
    after:
      'Standalone contracts; historical predecessors preserved and exact R15 point wire delta verified; editor reverse imports rejected',
    rustCore: 'P67-01_NOT_IMPLEMENTED',
    newPublicFeatures: 'R15_POINT_WIRE_ONLY_CONTENT_CAPABILITY_UNAVAILABLE',
  },
);
