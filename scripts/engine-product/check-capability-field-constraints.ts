import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilitiesFor } from '../../studio/capabilities/capability-registry.ts';
import { validateCapabilityDescriptor } from '../../studio/capabilities/capability-schema-validator.ts';
import { runEngineGate } from '../engine/evidence.ts';

await runEngineGate('N08', 'engine-capability-field-constraints/1', 'capability-field-constraints',
  process.argv.includes('--baseline') ? 'BASELINE' : 'REGRESSION', [
    { id: 'all-ordinary-capability-descriptors-and-installed-lod-rules', run() {
      const values = capabilitiesFor(['core', '2d', '3d', 'ui']);
      assert.deepEqual(values.map(value => value.id), ['core', '2d', '3d', 'ui']);
      for (const value of values) validateCapabilityDescriptor(value);
      const installed = JSON.parse(readFileSync('schemas/native-mesh-lod-component.json', 'utf8'));
      assert.deepEqual(values.find(value => value.id === '3d')!.components.find(component => component.type === installed.type)!.fields, installed.fields);
      return { capabilities: 4, installedFields: installed.fields.length };
    } },
    { id: 'optional-known-rule-shapes-retain-closed-metadata', run() {
      const value = capabilitiesFor(['2d'])[0]!;
      const check = (constraints: unknown, valid: boolean) => {
        const copy = structuredClone(value);
        Object.assign(copy.components[0]!.fields[0]!, { constraints });
        if (valid) validateCapabilityDescriptor(copy);
        else assert.throws(() => validateCapabilityDescriptor(copy), { code: 'CAPABILITY_DESCRIPTOR_INVALID' });
      };
      const positives = [{ minimum: 0, maximum: 16, gpuFinite: true }, { positiveNormal: true },
        { nonzeroVector: true }, { opaqueColor: true }, { rgbaColor: true }, { enum: ['linear', 'nearest'] },
        { resourceCatalog: [] }, { resourceCatalog: ['mesh:near', 'mesh:far'] }];
      for (const rules of positives) check(rules, true);
      const negatives = [null, [], {}, { extra: true }, { minimum: '0' }, { maximum: null },
        { gpuFinite: 1 }, { positiveNormal: 'true' }, { nonzeroVector: null }, { opaqueColor: 1 },
        { rgbaColor: 'true' }, { enum: [] }, { enum: ['a', 'a'] }, { enum: [1] },
        { enum: Array.from({ length: 65 }, (_, i) => String(i)) }, { resourceCatalog: null },
        { resourceCatalog: ['not semantic'] }, { resourceCatalog: ['mesh:x', 'mesh:x'] }];
      for (const rules of negatives) check(rules, false);
      const bad = structuredClone(value); Object.assign(bad.components[0]!.fields[0]!, { unknown: true });
      assert.throws(() => validateCapabilityDescriptor(bad), { code: 'CAPABILITY_DESCRIPTOR_INVALID' });
      return { validMetadataShapes: positives.length, invalidMetadataShapes: negatives.length + 1,
        scope: 'Metadata shape only; native runtime retains semantic rule/type/default enforcement.' };
    } },
  ], [process.argv[1]!, 'docs/development/contracts/N08-CAPABILITY-FIELD-CONSTRAINTS.md',
    'schemas/capability-descriptor.schema.json', 'schemas/native-mesh-lod-component.json',
    'studio/contracts/component-definitions.ts', 'studio/capabilities/capability-registry.ts',
    'studio/capabilities/capability-schema-validator.ts', 'crates/engine-world/src/native_schema/value_constraints.rs']);
