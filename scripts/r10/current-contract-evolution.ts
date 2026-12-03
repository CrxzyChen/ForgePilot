import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { digest } from './architecture-inventory.ts';
import register from '../../docs/design/ADR0029-CURRENT-EVOLUTION.json' with { type: 'json' };
import waterRegistration from '../../docs/design/ADR0029-WATER-REGISTRATION-2026-11-18.json' with { type: 'json' };

export const currentEvolutionInputs = [
  'scripts/r10/current-contract-evolution.ts',
  'docs/design/ADR0029-CURRENT-EVOLUTION.json', register.contract,
  ...register.schemas.map(row => row.beforeSnapshot),
  register.typed.beforeSnapshot, register.sdk.beforeSnapshot, register.sdk.contract,
  register.sdk.reviewedEvolution.beforeSnapshot, register.sdk.reviewedEvolution.registrationSnapshot, register.sdk.reviewedEvolution.contract,
  register.waterRegistration,
  register.mobileEnvironment.beforeSnapshot,
  waterRegistration.precedingRegistration.path, ...waterRegistration.schemas.map(row => row.previousSnapshot),
  waterRegistration.ownership.previousSnapshot, waterRegistration.rendering.previousSnapshot,
];

export function schemaPredecessor(path: string, current: Buffer) {
  const row = register.schemas.find(row => row.path === path);
  if (!row) return undefined;
  assert(register.frozen);
  if (path === register.mobileEnvironment.path) {
    // Reverse the reviewed optical delta first. The older mobile-profile
    // versions still have to pass their own frozen registration below.
    current = validateSchemaAgainstRegistration(path, current, register.mobileEnvironment).bytes;
  }
  return validateSchemaAgainstRegistration(path, current, row);
}

interface SchemaRegistration {
  path: string;
  beforeSnapshot: string;
  beforeSha256: string;
  afterSha256: string;
  changes: ReadonlyArray<{op: string; path: string; before?: unknown; value?: unknown}>;
}

/** Exact reconstruction remains independent of a caller-forged current digest. */
export function validateSchemaAgainstRegistration(path: string, current: Buffer, row: SchemaRegistration) {
  assert.equal(row.path, path);
  assert.equal(digest(current), row.afterSha256, path);
  const bytes = readFileSync(row.beforeSnapshot);
  assert.equal(digest(bytes), row.beforeSha256, row.beforeSnapshot);
  const expected = JSON.parse(bytes.toString());
  for (const change of row.changes) {
    const keys = change.path.slice(1).split('/').map(k => k.replaceAll('~1', '/').replaceAll('~0', '~'));
    let target = expected;
    for (const key of keys.slice(0, -1)) {
      assert(Object.hasOwn(target, key), change.path);
      target = target[key];
    }
    const key = keys.at(-1)!;
    if (change.op === 'add') assert(!Object.hasOwn(target, key), change.path);
    else {
      assert(Object.hasOwn(target, key), change.path);
      assert('before' in change, change.path);
      assert.deepEqual(target[key], change.before, change.path);
    }
    if (change.op === 'remove') delete target[key];
    else target[key] = structuredClone(change.value);
  }
  assert.deepEqual(JSON.parse(current.toString()), expected, 'Only the frozen, individually reviewed schema deltas may evolve');
  return { bytes, path: row.beforeSnapshot, sha256: row.beforeSha256 };
}

export function typedPredecessor(path: string, current: string) {
  const row = register.typed;
  if (path !== row.path) return undefined;
  assert.equal(digest(current), row.afterSha256, path);
  const prior = readFileSync(row.beforeSnapshot, 'utf8');
  assert.equal(digest(prior), row.beforeSha256);
  const normalized = current.split('\n').filter(line =>
    !row.optionalFields.some(field => line.trimStart().startsWith(field + '?:')),
  ).join('\n').replace(" | 'light-probes' | 'reflection-probes'", '');
  assert.equal(normalized, prior, 'All preceding typed declarations remain byte-exact after removing only registered optional additions');
  return prior;
}

function syntax(node: ts.Node): unknown {
  const children: unknown[] = [];
  ts.forEachChild(node, child => { children.push(syntax(child)); });
  const text = (node as ts.Node & { text?: string }).text;
  return [node.kind, typeof text === 'string' && !ts.isSourceFile(node) ? text : null,
    ts.isVariableDeclarationList(node) ? node.flags & ts.NodeFlags.BlockScoped : null, ...children];
}

export function validateCurrentSdk(current = readFileSync(register.sdk.path, 'utf8')) {
  return validateSdkAgainstRegistration(current, register.sdk);
}

/** Pure validation seam for exact-hash and independently frozen delta mutations. */
export function validateSdkAgainstRegistration(current:string,row:typeof register.sdk) {
  assert.equal(digest(current), row.afterSha256);
  const evolution=row.reviewedEvolution;
  const preceding=readFileSync(evolution.beforeSnapshot,'utf8');
  assert.equal(digest(preceding),evolution.beforeSha256);
  const registration=readFileSync(evolution.registrationSnapshot,'utf8');
  assert.equal(digest(registration),evolution.registrationSha256);
  assert.equal(JSON.parse(registration).afterSha256,evolution.beforeSha256);
  let reconstructed=preceding.replace(/\r\n/g,'\n');
  for(const change of evolution.changes){
    assert(change.before.length>0&&reconstructed.split(change.before).length===2,'Reviewed SDK delta must have one exact predecessor');
    reconstructed=reconstructed.replace(change.before,change.after);
  }
  assert.equal(current.replace(/\r\n/g,'\n'),reconstructed,'Only individually reviewed SDK changes may evolve');
  const prior = readFileSync(row.beforeSnapshot, 'utf8');
  assert.equal(digest(prior), row.beforeSha256);
  const tree = ts.createSourceFile(row.path, current, ts.ScriptTarget.Latest, true);
  const removals: Array<{ start: number; end: number }> = [];
  const declarations: string[] = [], members: string[] = [], methods: string[] = [], overloads: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      const added=row.addedFunctionOverloads.find(o=>o.name===node.name!.text && o.signature===node.getText(tree).replace(/\s+/g,' '));
      if(added){overloads.push(added.signature);removals.push({start:node.getStart(tree),end:node.end});return;}
    }
    if ((ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && row.addedDeclarations.includes(node.name.text)) {
      declarations.push(node.name.text); removals.push({ start: node.getStart(tree), end: node.end }); return;
    }
    if (ts.isInterfaceDeclaration(node) && node.name.text === 'GameContext') {
      for (const member of node.members) {
        const method = member.name && row.addedContextMethods.find(m => m.name === member.name!.getText(tree));
        if (method) {
          assert(ts.isMethodSignature(member) && member.questionToken);
          assert.equal(member.getText(tree).replace(/\s+/g,' '), method.signature);
          methods.push(method.name); removals.push({start:member.getStart(tree),end:member.end}); continue;
        }
        if (member.name && row.addedContextMembers.includes(member.name.getText(tree))) {
          assert(ts.isPropertySignature(member) && member.questionToken && member.modifiers?.some(m => m.kind === ts.SyntaxKind.ReadonlyKeyword));
          members.push(member.name.getText(tree)); removals.push({ start: member.getStart(tree), end: member.end });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.deepEqual(declarations, row.addedDeclarations);
  assert.deepEqual(members, row.addedContextMembers);
  assert.deepEqual(methods, row.addedContextMethods.map(m => m.name));
  assert.deepEqual(overloads,row.addedFunctionOverloads.map(o=>o.signature));
  let normalized = current;
  for (const r of removals.sort((a, b) => b.start - a.start)) normalized = normalized.slice(0, r.start) + normalized.slice(r.end);
  assert.deepEqual(syntax(ts.createSourceFile('current.ts', normalized, ts.ScriptTarget.Latest, true)),
    syntax(ts.createSourceFile('previous.ts', prior, ts.ScriptTarget.Latest, true)), 'Every pre-existing SDK declaration remains structurally identical');
  return { predecessorSha256: row.beforeSha256, currentSha256: row.afterSha256, addedDeclarations: declarations, addedOptionalMembers: members, contract: row.contract };
}
