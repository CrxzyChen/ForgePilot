import assert from 'node:assert/strict';
import {
  assertDescriptorReturnBudget,
  DESCRIPTOR_RETURN_BUDGET_BYTES as limit,
} from '../../studio/capabilities/descriptor-return-admission.ts';
import { runEngineGate } from './evidence.ts';

const alias = { text: 'shared'.repeat(30000) };
const sparse: unknown[] = [];
sparse.length = 3;
sparse[0] = undefined;
sparse[2] = null;
const object = Object.assign(Object.create(null), { '__semantic:key': '零' });
const specimens = [
  { id: 'escaping', value: '"\\\b\t\n\f\r\u0000\u001f' },
  { id: 'utf8', value: 'Aé中😀\ud800\udfff' },
  { id: 'keys', value: { '😀\n"\\\ud800': true } },
  { id: 'numbers', value: [0, -0, 1.5, 1e21, 1e-7, NaN, Infinity, -Infinity] },
  { id: 'booleans-null', value: [true, false, null] },
  { id: 'optional-properties', value: { present: 1, absent: undefined } },
  { id: 'array-holes', value: sparse },
  { id: 'repeated-alias', value: [alias, alias, alias] },
  { id: 'null-prototype', value: object },
];
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-02-descriptor-accounting',
  'JSON_ORACLE_BOUNDARIES',
  [
    ...specimens.map((specimen) => ({
      id: specimen.id,
      run() {
        const empty = { payload: specimen.value, padding: '' };
        const base = Buffer.byteLength(JSON.stringify(empty));
        const exact = { ...empty, padding: 'x'.repeat(limit - base) };
        assert.equal(Buffer.byteLength(JSON.stringify(exact)), limit);
        assertDescriptorReturnBudget(exact, 'component.types');
        const over = { ...exact, padding: exact.padding + 'x' };
        assert.equal(Buffer.byteLength(JSON.stringify(over)), limit + 1);
        assert.throws(
          () => assertDescriptorReturnBudget(over, 'component.types'),
          { code: 'DESCRIPTOR_RETURN_BUDGET_EXCEEDED' },
        );
        return { exactBytes: limit, rejectedBytes: limit + 1 };
      },
    })),
    {
      id: 'cycle-rejected',
      run() {
        const value: { self?: unknown } = {};
        value.self = value;
        assert.throws(
          () => assertDescriptorReturnBudget(value, 'component.types'),
          { code: 'DESCRIPTOR_RETURN_INVALID' },
        );
        return { rejected: true };
      },
    },
    {
      id: 'deep-iterative-data',
      run() {
        let value: unknown = null;
        for (let i = 0; i < 20000; i++) value = [value];
        assertDescriptorReturnBudget(value, 'component.types');
        return { depth: 20000, jsonBytes: 40004 };
      },
    },
    {
      id: 'non-json-object-rejected',
      run() {
        assert.throws(
          () => assertDescriptorReturnBudget(new Date(0), 'component.types'),
          { code: 'DESCRIPTOR_RETURN_INVALID' },
        );
        return { rejected: true };
      },
    },
  ],
  [
    process.argv[1]!,
    'studio/capabilities/descriptor-return-admission.ts',
    'studio/contracts/project.ts',
    'scripts/engine/evidence.ts',
    'docs/design/R17-DESCRIPTOR-RETURN-CONTRACT-v1.json',
  ],
);
