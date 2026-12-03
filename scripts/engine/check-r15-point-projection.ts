import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runEngineGate } from './evidence.ts';
import {
  preservedSchemaSource,
  preservedTypedContractSource,
} from '../r10/contract-evolution.ts';
import contract from '../../docs/design/R15-POINT-LIGHT-PROJECTION-CONTRACT.json' with { type: 'json' };
import type { RuntimePointLightProjection } from '../../studio/contracts/runtime-session-protocol.ts';
import { parseNativePointProjectionCatalog } from '../../studio/resource-validation/native-render-policy.ts';
const require = createRequire(import.meta.url);
const Ajv = require('ajv/dist/2020.js').default;
const schema = JSON.parse(
  readFileSync('schemas/runtime-projection.schema.json', 'utf8'),
);
const validator = new Ajv({ strict: false, allErrors: true });
validator.addSchema(schema);
const validate = validator.compile({ $ref: schema.$id + '#/$defs/Light' });
const point: RuntimePointLightProjection = {
  id: 'light:point',
  objectId: 'object:point',
  kind: 'point',
  position: [12, 8, -8],
  radius: 20,
  color: [1, 0.5, 0.25, 1],
  intensity: 4,
  ambientIntensity: 0,
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'point-projection',
  'INTERNAL_WIRE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'exact-schema-and-typed-directional-predecessors-preserved',
      run() {
        assert.equal(contract.frozen, true);
        const typed = preservedTypedContractSource(contract.before[0]!.path);
        const wire = preservedSchemaSource(
          contract.before[1]!.path,
          contract.before[1]!.sha256,
        );
        assert(typed.evolved && wire.evolved);
        assert.deepEqual(
          schema.$defs.DirectionalLight,
          JSON.parse(readFileSync(contract.before[1]!.snapshot, 'utf8')).$defs
            .Light,
        );
        assert.equal(contract.selection.status, 'NOT_IMPLEMENTED_UNAVAILABLE');
        return {
          typed: typed.contract,
          wire,
          scope:
            'Exact point branch only; all other functions/types/schema unchanged',
        };
      },
    },
    {
      id: 'actual-point-wire-and-legacy-directional-validation-and-gpu-values',
      run() {
        assert(validate(point), JSON.stringify(validate.errors));
        const legacy = {
          id: 'light:directional',
          objectId: 'object:directional',
          kind: 'directional',
          color: [1, 1, 1, 1],
          intensity: 1,
          direction: [0, -1, 0],
        };
        assert(validate(legacy), JSON.stringify(validate.errors));
        assert.equal(
          parseNativePointProjectionCatalog([legacy, point]).length,
          1,
        );
        assert.equal(parseNativePointProjectionCatalog([point])[0]!.radius, 20);
        return {
          wireKinds: ['directional', 'point'],
          publicHandles: 'NONE',
          sourceAdmission: 'NOT_EXERCISED_BY_WIRE_GATE',
        };
      },
    },
    {
      id: 'wire-errors-and-additional-gpu-admission-safety-reject',
      run() {
        const negatives = [
          { ...point, id: '0x1234' },
          { ...point, objectId: 1 },
          { ...point, position: [0, 0] },
          { ...point, color: [1, 1, 1, 0] },
          { ...point, color: [] },
          { ...point, radius: 0 },
          { ...point, radius: 101 },
          { ...point, intensity: 17 },
          { ...point, ambientIntensity: 0.1 },
          { ...point, shadow: null },
          { ...point, direction: [0, -1, 0] },
          { ...point, gpuHandle: 1 },
          { ...point, kind: 'unsupported' },
        ];
        for (const bad of negatives)
          assert.equal(validate(bad), false, JSON.stringify(bad));
        for (const radius of [1e-40, Number.MIN_VALUE])
          assert.throws(() =>
            parseNativePointProjectionCatalog([{ ...point, radius }]),
          );
        assert.throws(() =>
          parseNativePointProjectionCatalog([
            { ...point, position: [1e300, 0, 0] },
          ]),
        );
        return {
          wireNegatives: negatives.length,
          gpuConversionNegatives: 3,
          scope:
            'Schema acceptance never bypasses finite GPU conversion/budgets',
        };
      },
    },
    {
      id: 'controlled-evolution-rejects-unregistered-source-and-constant-or-directional-changes',
      run() {
        const path = contract.before[0]!.path;
        const content = readFileSync(path, 'utf8');
        for (const changed of [
          content.replace("'3.0.0-preview.1'", "'3.1.0-preview.1'"),
          content.replace("kind: 'directional'", "kind: 'point'"),
          content + '\nexport type GPUHandle = number;\n',
        ])
          assert.throws(() => preservedTypedContractSource(path, changed));
        return {
          tamperedSourceNegatives: 3,
          wildcardWaivers: 'NONE',
          currentSdk: 'game-sdk/2',
          qualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r15-point-projection.ts',
    'scripts/r10/contract-evolution.ts',
    'studio/contracts/runtime-session-protocol.ts',
    'schemas/runtime-projection.schema.json',
    'studio/resource-validation/native-render-policy.ts',
    'docs/design/ENGINE-CONTRACT-EVOLUTION.json',
    'docs/design/R15-POINT-LIGHT-PROJECTION-CONTRACT.json',
    ...contract.before.map((source) => source.snapshot),
    'package-lock.json',
  ],
);
