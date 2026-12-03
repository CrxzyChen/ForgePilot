import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const base = resolve('artifacts/engine-functional/r17-lazy-schema-validation'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'prepared-'));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(['studio/workspace/studio-command-registry.ts'], { ...parsed.options, incremental: false, noEmit: true });
const checker = program.getTypeChecker();
const changes = [];
for (const file of program.getSourceFiles()) {
  const path = relative(root, file.fileName).replaceAll('\\', '/');
  if (!path.startsWith('studio/')) continue;
  const declarations = [];
  const scan = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer) && ts.isPropertyAccessExpression(node.initializer.expression) && node.initializer.expression.name.text === 'compile') {
      let top = node.parent;
      while (top && !ts.isSourceFile(top) && !ts.isFunctionLike(top)) top = top.parent;
      if (top && ts.isSourceFile(top)) declarations.push(node);
    }
    ts.forEachChild(node, scan);
  };
  scan(file);
  if (!declarations.length) continue;
  const text = file.text, edits = [], bindings = new Map(declarations.map(d => [checker.getSymbolAtLocation(d.name), d]));
  for (const declaration of declarations) {
    const initializer = declaration.initializer;
    edits.push({ start: initializer.getStart(file), end: initializer.end, text: `deferredSchemaValidator(() => ${initializer.getText(file)})` });
  }
  const references = node => {
    if (ts.isIdentifier(node)) {
      const declaration = bindings.get(checker.getSymbolAtLocation(node));
      if (declaration && node !== declaration.name) {
        assert(!ts.isShorthandPropertyAssignment(node.parent), 'Handle shorthand explicitly before mutation');
        edits.push({ start: node.getStart(file), end: node.end, text: `${node.text}.validate` });
      }
    }
    ts.forEachChild(node, references);
  };
  references(file);
  const helper = resolve('studio/resource-validation/deferred-schema-validator.ts');
  let importPath = relative(dirname(file.fileName), helper).replaceAll('\\', '/'); if (!importPath.startsWith('.')) importPath = './' + importPath;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  let candidate = text;
  for (const edit of edits.sort((a, b) => b.start - a.start)) candidate = candidate.slice(0, edit.start) + edit.text + candidate.slice(edit.end);
  candidate = `import { deferredSchemaValidator } from '${importPath}';${newline}` + candidate;
  const candidateFile = join(out, 'candidate', path), beforeFile = join(out, 'before', path); mkdirSync(dirname(candidateFile), { recursive: true }); mkdirSync(dirname(beforeFile), { recursive: true });
  writeFileSync(beforeFile, text); writeFileSync(candidateFile, candidate);
  assert.equal(sha(beforeFile), sha(file.fileName));
  changes.push({ path, beforeSha256: sha(file.fileName), beforeSnapshot: beforeFile, candidate: candidateFile, candidateSha256: sha(candidateFile), validators: declarations.map(d => ({ name: d.name.text, initializer: d.initializer.getText(file) })), referenceEdits: edits.length - declarations.length });
}
const baselinePath = 'artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-pKCvEm/result.json';
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
assert.equal(baseline.status, 'PASS');
const rawPath = Object.keys(baseline.artifactHashes).find(p => p.endsWith('raw-samples.json'));
const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
const failureBaseline = ['2d','3d','mixed'].map(preset => { const times = raw.samples.filter(s => s.preset===preset && s.path==='ai' && s.phase==='measured').map(s=>s.ms).sort((a,b)=>a-b); assert.equal(times.length,24); assert(times[22]>1000); return {preset,p95Ms:times[22],budgetMs:1000,status:'FAIL'}; });
const metadata = { identity:'r17-deferred-schema-construction-preparation/1', baseline:{path:baselinePath,sha256:sha(baselinePath),raw:rawPath,rawSha256:sha(rawPath),failureBaseline}, sourceInputs:Object.fromEntries(program.getSourceFiles().filter(f=>relative(root,f.fileName).replaceAll('\\','/').startsWith('studio/')).map(f=>[relative(root,f.fileName).replaceAll('\\','/'),sha(f.fileName)])), changes, plannedAdditional:['studio/commands/domains/animation-queries.ts lazy per-command compilation'], productModified:false, qualification:'NOT_RUN', formalAdmission:false };
writeFileSync(join(out,'preparation.json'),JSON.stringify(metadata,null,2)+'\n');
console.log(JSON.stringify({ preparation:join(out,'preparation.json'), files:changes.length, validators:changes.reduce((n,c)=>n+c.validators.length,0), paths:changes.map(c=>c.path), productModified:false }));
