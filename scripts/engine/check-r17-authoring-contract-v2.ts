import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gameSdkLimits, gameSdkOperations } from '../../sdk/game-sdk/description.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { GAME_SDK, assertGameSdkProject } from '../../studio/compiler/game-sdk-contract.ts';
import { inspectGameRuntimeSelection } from '../../studio/capabilities/runtime-support.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { DevelopmentPolicyService } from '../../studio/settings/development-policy-service.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { STUDIO_COMMANDS } from '../../studio/workspace/studio-command-registry.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contractPath = 'docs/design/R17-AUTHORING-CONTRACT-v1.json';
const contract = readJson<any>(contractPath);
const plan = readJson<any>('docs/design/ENGINE-FUNCTIONAL-PLAN.json');
const round = plan.rounds.find((r: any) => r.code === 'R17');
const base = resolve('artifacts/engine-functional/r17-authoring-contract');
mkdirSync(base, { recursive: true });
const owned = mkdtempSync(join(base, 'projects-'));
const rows: unknown[] = [];
const sdk = readInstalledSdkContract();
const text = (p: string) => readFileSync(p, 'utf8');
const assertCode = (fn: () => unknown, code: string) => assert.throws(fn, (e: any) => e?.code === code);

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P87-01', 'INDEPENDENT_CONSTRUCTION_CONTRACT_ONLY_NOT_FORMAL_R17_ACCEPTANCE', [
  { id: 'P87-01-C1', run() {
    assert.equal(contract.features.length, 6);
    const mcp = text('studio/server/engine-mcp-service.ts');
    const build = text('studio/workspace/studio-game-build-service.ts');
    for (const f of contract.features) {
      assert.deepEqual(Object.keys(f.delivery).sort(), ['Player', 'Studio', 'compiler', 'guest', 'internal']);
      assert.equal(f.implementationAdmission, 'NOT_RUN_REQUIRES_BASELINE');
      for (const d of Object.values(f.delivery) as any[]) assert(existsSync(d.owner), d.owner);
      assert.equal(f.delivery.guest.state, 'SOURCE_WRITES_UNAVAILABLE_BY_DESIGN');
      assert.match(f.delivery.Player.access, /DTOs/);
      for (const p of [...(f.schemas ?? []), ...(f.owners ?? [])]) assert(existsSync(p), p);
      for (const command of f.commands) {
        const found = command.startsWith('change.') ? mcp.includes(`'${command}'`)
          : command.startsWith('build.') ? mcp.includes(`'${command}'`) && build.includes(`'${command}'`)
          : (STUDIO_COMMANDS as readonly string[]).includes(command);
        assert(found, `Unregistered semantic command ${command}`);
      }
    }
    assert.match(contract.features[1].limitation, /2D.*reject/);
    assert.match(contract.features[2].limitation, /does not establish 2D skeletal/);
    assert.equal(contract.formalAdmission, false);
    return { fiveDeliveryLevels: true, featureExecution: 'NOT_RUN', sourceRegistrationOnly: true };
  }},
  { id: 'P87-01-C2', run() {
    assert.deepEqual(contract.selectedSdk, GAME_SDK);
    assert.deepEqual(contract.sdkOperations, gameSdkOperations);
    assert.deepEqual(contract.sdkLimits, gameSdkLimits);
    assert(gameSdkOperations.every(op => op.cost && op.visibility && Number.isInteger(op.minManifest)));
    for (const c of contract.costs) assert(c.complexity && c.lifetime && c.invalidation && c.sizeBytes > 0 && c.overBudgetOutcome);
    const b = contract.budget;
    assert.equal(b.status, 'FROZEN_BEFORE_R17_BASELINE_NOT_CURRENT_ENFORCEMENT');
    for (const key of ['projectSourceBytes','projectSourceFiles','operationsPerChangeSet','touchedFilesPerChangeSet','inputBytesPerSemanticOperation','diffPreviewBytes','returnedDiagnosticBytes','queuedAuthoringOperations','simultaneousWriteTransactionsPerProject','warmSemanticOperationP95Ms','coldProposalDeadlineMs','cancelToQuiescenceMs','coldProjectBuildDeadlineMs','controlProcessPeakRssBytes','postWarmControlRssGrowthBytes']) assert(Number.isSafeInteger(b[key]) && b[key] > 0, key);
    assert.equal(b.fullHistoryRowsWithoutConsumer, 0);
    assert.equal(b.repeatedSourceScanPerAuthoritativeTick, 0);
    assert.equal(b.unauthorizedOrRejectedSourceWrites, 0);
    assert.equal(b.rollbackOwnedFileByteDifferences, 0);
    assert.equal(contract.failuresAndRecovery.solverRollback, 'NOT_ESTABLISHED_BY_SOURCE_ROLLBACK');
    assert.equal(contract.failuresAndRecovery.externalIoRollback, 'NOT_SUPPORTED');
    return { sdk: GAME_SDK.version, measuredEnforcement: 'NOT_RUN', frozenBudget: b };
  }},
  { id: 'P87-01-C3', run() {
    const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(owned, 'manager'), engineVersion: '0.4.0-preview.1' });
    try {
      for (const [family, preset] of [['2d','empty-2d'], ['3d','empty-3d'], ['mixed','empty']] as const) {
        const project = manager.createProject({ parentDirectory: owned, directoryName: family, name: 'Neutral ' + family, preset, initializeGit: false });
        manager.closeProject();
        const root = project.root, path = join(root, GAME_SDK.manifest), before = text(path), original = JSON.parse(before);
        assertGameSdkProject(root);
        assert.equal(original.version, contract.actualTemplateContentVersions[family]);
        assert.equal(hashFile(join(root, 'scripts/game-sdk.d.ts')), sdk.sha256);
        const selected = describeRuntimeSdk(root);
        assert.equal(selected.sdkVersion, 'game-sdk/2');
        assert.equal(selected.backend, 'game-runtime');
        assert.equal(selected.qualification, 'NOT_EVALUATED');
        // Referenced shared knowledge files are installed by the ordinary template composer.
        const skills = readdirSync(join(root, '.agents'), { recursive: true, withFileTypes: true }).filter(e => e.isFile());
        assert(skills.some(e => e.name === 'SKILL.md'), 'Installed gameplay knowledge required');
        const missing: string[] = [];
        for (const e of skills.filter(e => e.name.endsWith('.md'))) {
          const sourcePath = join(e.parentPath, e.name);
          for (const match of text(sourcePath).matchAll(/`((?:\.agents\/|schemas\/)[^`\n]+\.(?:md|json))`/g)) {
            if (!existsSync(join(root, match[1]!))) missing.push(match[1]!);
          }
        }
        assert.deepEqual(missing, []);
        writeFileSync(path, JSON.stringify({ ...original, version: 'game-project/99' }));
        assertCode(() => assertGameSdkProject(root), 'PROJECT_SDK_UNSUPPORTED');
        assert(inspectGameRuntimeSelection(root).problem);
        writeFileSync(path, JSON.stringify({ ...original, version: 'game-project/10', rendering: { version: 'unregistered-renderer/1' } }));
        assert(inspectGameRuntimeSelection(root).problem, 'Unknown render backend selection must reject');
        assert.equal(describeRuntimeSdk(root).sdkVersion, null);
        writeFileSync(path, before);
        const policy = new DevelopmentPolicyService(join(owned, 'host-policy'));
        assert.equal(policy.read(root).mode, 'manual');
        assert.throws(() => policy.update(root, 'unknown-mode' as any, 0));
        assert.deepEqual(policy.read(root), { ...policy.read(root), revision: 0, mode: 'manual' });
        const installed = skills.map(e => relative(root, join(e.parentPath, e.name)).replaceAll('\\', '/'));
        rows.push({ family, root, template: original.version, installedKnowledge: installed, negativeSelections: 3, sourceRestored: hashFile(path) === hashFile(join(resolve('templates'), `runtime-${family}`, 'files/scripts/runtime.json')) });
      }
      assertCode(() => manager.createProject({ parentDirectory: owned, directoryName: 'unsupported-sdk', name: 'Unsupported', preset: 'empty', initializeGit: false, runtimeSdk: 'historical-sdk' as any }), 'PROJECT_SDK_UNSUPPORTED');
      assert(!existsSync(join(owned, 'unsupported-sdk')));
      return { projectInitializations: 3, actualNegativeSelections: 10, projects: rows };
    } finally { manager.closeProject(); }
  }},
  { id: 'P87-01-C4', run() {
    assert.deepEqual(round.fixture, { id: 'neutral-authoring-journey-v1', presets: ['2d','3d','mixed'], changesPerPreset: 8, journeyCycles: 3, seed: 1701 });
    const original = round.tasks.flatMap((t: any) => t.cases.map((c: any) => ({ ...c, task: t.id, kind: t.kind })));
    assert.equal(contract.caseParameters.length, 24);
    for (const [i, c] of contract.caseParameters.entries()) {
      const { task, kind, id, scenario, expected, status } = c;
      assert.deepEqual({ task, kind, id, scenario, expected, status }, original[i]);
      assert.equal(c.result, 'NOT_RUN');
      assert.equal(c.changesPerPreset, 8); assert.equal(c.journeyCycles, 3); assert.equal(c.seed, 1701);
    }
    assert.deepEqual(contract.changes.map((c: any) => c.slot), [1,2,3,4,5,6,7,8]);
    assert.equal(contract.changes[5].parameters.selection, 'native-scene-animation/1');
    assert.deepEqual(round.dependsOn, ['R16']);
    assert.equal(contract.constructionAuthority.userReply, '批准独立施工先行');
    assert.equal(hashFile(contract.constructionAuthority.receipt), contract.constructionAuthority.receiptSha256);
    for (const [p, h] of Object.entries(contract.sourceHashes)) assert.equal(hashFile(p), h, p);
    return { caseIdentitiesPreserved: 24, semanticChanges: 8, cycles: 3, sourceBindings: Object.keys(contract.sourceHashes).length, formalAdmission: false, unresolved: contract.unresolved };
  }},
], [process.argv[1]!, contractPath, ...Object.keys(contract.sourceHashes)], () => {
  const path = join(owned, 'observations.json');
  writeFileSync(path, JSON.stringify(rows, null, 2) + '\n');
  return [path];
});
