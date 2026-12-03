import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type ts from 'typescript';
import { getInstalledTypeScript } from '../compiler/installed-typescript.ts';
import { ProjectError } from '../contracts/project.ts';
import { describeRuntimeSdk, validateRuntimeSdkDescription } from './game-sdk-description.ts';
import { gameSdkOperationNames } from '../../sdk/game-sdk/description.ts';
import { readInstalledSdkContract } from './installed-sdk-contract.ts';
import { SDK_CONTRACT_TYPE_FIXTURE as HISTORICAL_TYPE_FIXTURE } from './installed-sdk-type-fixture.ts';
import { PHYSICS_JOINT_TYPE_FIXTURE } from './installed-sdk-physics-type-fixture.ts';
import { NAVIGATION_TYPE_FIXTURE } from './installed-sdk-navigation-type-fixture.ts';
import {AUDIO_ROUTING_TYPE_FIXTURE} from './installed-sdk-audio-routing-type-fixture.ts';
import {PHYSICS_ASSEMBLY_TYPE_FIXTURE} from './installed-sdk-assemblies-type-fixture.ts';
import {NAVIGATION_REGIONS_TYPE_FIXTURE} from './installed-sdk-regions-type-fixture.ts';
import {GAMEPLAY_TYPE_FIXTURE} from './installed-sdk-gameplay-type-fixture.ts';
const SDK_CONTRACT_TYPE_FIXTURE = GAMEPLAY_TYPE_FIXTURE + NAVIGATION_REGIONS_TYPE_FIXTURE + PHYSICS_ASSEMBLY_TYPE_FIXTURE + HISTORICAL_TYPE_FIXTURE + PHYSICS_JOINT_TYPE_FIXTURE + NAVIGATION_TYPE_FIXTURE + AUDIO_ROUTING_TYPE_FIXTURE;
import historicalExpected from './installed-sdk-contract-expectations.json' with { type: 'json' };

import sceneExpected from './installed-sdk-scene-expectations.json' with { type: 'json' };
import physicsExpected from './installed-sdk-physics-expectations.json' with { type: 'json' };
import navigationExpected from './installed-sdk-navigation-expectations.json' with {type:'json'};
import networkExpected from './installed-sdk-network-expectations.json' with {type:'json'};
import assembliesExpected from './installed-sdk-assemblies-expectations.json' with {type:'json'};
import regionsExpected from './installed-sdk-regions-expectations.json' with {type:'json'};
import gameplayExpected from './installed-sdk-gameplay-expectations.json' with {type:'json'};
const expected: typeof historicalExpected = { ...historicalExpected, operations: [...networkExpected.operations,...navigationExpected.operations,...regionsExpected.operations,...assembliesExpected.operations,...physicsExpected.operations, ...sceneExpected.operations, ...historicalExpected.operations.flatMap(op=>op.name==='ctx.requestScene'?[...gameplayExpected.operations,op]:[op])] };

const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const check = (ok: boolean, message: string) => {
  if (!ok) throw new ProjectError('SDK_CONTRACT_TEST_FAILED', message);
};
/** Worker-only, fixed inputs. This checks selection and types, not gameplay execution. */
export function testInstalledSdkContract(root: string) {
  const cases: Array<{ id: string; details: unknown }> = [];
  const diagnostics: Array<{
    code: string;
    severity: 'error';
    message: string;
  }> = [];
  let declaration: ReturnType<typeof readInstalledSdkContract> | undefined;
  let compilerInputs: Record<string, string> = {};
  let typeChecks: unknown;
  try {
    declaration = readInstalledSdkContract();
    mkdirSync(join(root, 'scripts'));
    writeFileSync(
      join(root, 'project.aigame.json'),
      JSON.stringify({ templates: [{ id: 'core:game-sdk' }] }),
    );
    const manifestPath = join(root, 'scripts/runtime.json');
    const manifest = (version: number) => ({
      version: `game-project/${version}`,
      ...(version > 2 ? { builtin_components: [] } : {}),
      prefabs: [],
      scene: 'scenes/main.game.json',
      registry: 'capabilities/components.json',
      seed: 7,
      modules: [],
      systems: [],
      input_actions: {},
    });
    const names: string[] = [];
    const installedTs = getInstalledTypeScript();
    const ast = installedTs.createSourceFile(
      'game-sdk.d.ts',
      declaration.content,
      installedTs.ScriptTarget.Latest,
      true,
    );
    function visit(node: ts.Node) {
      if (
        installedTs.isInterfaceDeclaration(node) &&
        ['GameContext', 'ComponentView', 'SceneContext'].includes(node.name.text)
      )
        for (const member of node.members)
          if (
            (installedTs.isMethodSignature(member) || installedTs.isPropertySignature(member)) &&
            member.name &&
            installedTs.isIdentifier(member.name)
          )
          {
            if (node.name.text === 'GameContext' && member.name.text === 'scene') {
              check(installedTs.isPropertySignature(member) && !!member.questionToken && member.type?.getText(ast) === 'SceneContext', 'Scene namespace must remain an explicitly selected optional context.');
              continue;
            }
            if (node.name.text === 'SceneContext' && member.name.text === 'version') {
              check(installedTs.isPropertySignature(member) && member.type?.getText(ast) === "'native-scene-composition/1'", 'Scene namespace version changed.');
              continue;
            }
            names.push(`${node.name.text === 'GameContext' ? 'ctx' : node.name.text === 'SceneContext' ? 'ctx.scene' : 'view'}.${member.name.text}`);
          }
      if (
        installedTs.isFunctionDeclaration(node) &&
        node.name &&
        ['defineSystem', 'defineBehavior'].includes(node.name.text)
      )
        names.push(node.name.text);
      installedTs.forEachChild(node, visit);
    }
    visit(ast);
    const expectedNames = expected.operations.map((o) => o.name).sort();
    check(
      isDeepStrictEqual([...new Set(names)].sort(), expectedNames),
      'Installed declaration differs from the frozen operation surface.',
    );
    check(
      isDeepStrictEqual([...gameSdkOperationNames()].sort(), expectedNames),
      'Installed discovery differs from declaration operations.',
    );
    const mutable = gameSdkOperationNames();
    mutable.clear();
    check(
      gameSdkOperationNames().size === expectedNames.length,
      'Mutable operation catalog escaped.',
    );
    cases.push({
      id: 'declaration-operation-parity',
      details: { names: expectedNames, declarationSha256: declaration.sha256 },
    });

    const typed = join(root, 'checks.ts'),
      sdk = join(root, 'game-sdk.d.ts');
    writeFileSync(sdk, declaration.content);
    writeFileSync(typed, SDK_CONTRACT_TYPE_FIXTURE);
    const options: ts.CompilerOptions = {
      noEmit: true,
      strict: true,
      target: installedTs.ScriptTarget.ES2022,
      module: installedTs.ModuleKind.ESNext,
      types: [],
    };
    const program = installedTs.createProgram([typed, sdk], options);
    const errors = installedTs.getPreEmitDiagnostics(program);
    check(
      errors.length === 0,
      `Typed SDK examples failed: ${errors.map((e) => installedTs.flattenDiagnosticMessageText(e.messageText, '\n')).join('; ')}`,
    );
    compilerInputs = Object.fromEntries(
      program.getSourceFiles().map((file) => [file.fileName, hash(file.text)]),
    );
    const directives = SDK_CONTRACT_TYPE_FIXTURE.split('\n').flatMap(
      (line, index) => (line.includes('@ts-expect-error') ? [index + 1] : []),
    );
    check(directives.length > 0, 'Negative type examples are missing.');
    const unchecked = join(root, 'unchecked.ts');
    writeFileSync(
      unchecked,
      SDK_CONTRACT_TYPE_FIXTURE.replaceAll(
        '@ts-expect-error',
        'expected type error',
      ),
    );
    const negative = installedTs.getPreEmitDiagnostics(
      installedTs.createProgram([unchecked, sdk], options),
    );
    const rejectedLines = negative
      .filter(
        (e) =>
          e.file &&
          resolve(e.file.fileName) === resolve(unchecked) &&
          e.start !== undefined,
      )
      .map((e) => e.file!.getLineAndCharacterOfPosition(e.start!).line);
    check(
      directives.every((line) => rejectedLines.includes(line)),
      'An expected-invalid example was accepted without its suppression.',
    );
    typeChecks = {
      compilerVersion: installedTs.version,
      positiveDiagnostics: errors.length,
      negativeExamples: directives.length,
      rejectedLines,
      negativeDiagnostics: negative.map((e) => ({
        code: e.code,
        message: installedTs.flattenDiagnosticMessageText(e.messageText, '\n'),
      })),
    };
    cases.push({
      id: 'typed-positive-and-negative-examples',
      details: typeChecks,
    });

    const selection = (
      id: string,
      value: Record<string, unknown> | string,
      version: number,
      selected: string[] = [],
      dimension?: string,
      invalid = false,
    ) => {
      writeFileSync(
        manifestPath,
        typeof value === 'string' ? value : JSON.stringify(value),
      );
      const actual = describeRuntimeSdk(root);
      validateRuntimeSdkDescription(actual);
      check(
        actual.qualification === 'NOT_EVALUATED' &&
          actual.implementation === 'partial' &&
          actual.evidence.status === 'NOT_BOUND',
        `${id}: selection was promoted to qualification.`,
      );
      if (invalid) {
        check(
          actual.state === 'invalid-configuration' &&
            actual.operations.length === 0 &&
            actual.sdkVersion === null,
          `${id}: invalid selection advertised operations.`,
        );
      } else {
        check(
          actual.state === 'selection-checked',
          `${id}: expected a valid selection.`,
        );
        check(
          isDeepStrictEqual(actual.limits, expected.limits),
          `${id}: declared limits changed.`,
        );
        check(
          isDeepStrictEqual(
            actual.operations.map(
              ({
                name,
                minManifest,
                requiredCapability,
                requiredPhysicsDimension,
              }) => ({
                name,
                minManifest,
                ...(requiredCapability ? { requiredCapability } : {}),
                ...(requiredPhysicsDimension
                  ? { requiredPhysicsDimension }
                  : {}),
              }),
            ),
            expected.operations,
          ),
          `${id}: operation requirements changed.`,
        );
        for (const op of expected.operations) {
          const found = actual.operations.find((o) => o.name === op.name)!;
          const state =
            version < op.minManifest
              ? 'requires-manifest-upgrade'
              : op.requiredPhysicsDimension &&
                  op.requiredPhysicsDimension !== dimension
                ? 'requires-capability-selection'
                : op.requiredCapability &&
                    !selected.includes(op.requiredCapability)
                  ? 'requires-capability-selection'
                  : 'available';
          check(
            found.state === state && !!found.cost && !!found.visibility,
            `${id}: ${op.name} has incorrect selection or missing cost/visibility.`,
          );
        }
      }
      cases.push({
        id,
        details: {
          manifest: value,
          state: actual.state,
          operations: actual.operations.map((o) => ({
            name: o.name,
            state: o.state,
          })),
        },
      });
      return actual;
    };
    for (let version = 2; version <= 8; version++) {
      selection(`base-${version}`, manifest(version), version);
      selection(
        `save-v1-${version}`,
        { ...manifest(version), persistence: 'native-persistence-mailbox/1' },
        version,
        ['native-persistence-mailbox/1'],
      );
      selection(
        `save-v2-${version}`,
        { ...manifest(version), persistence: 'native-persistence-mailbox/2' },
        version,
        ['native-persistence-mailbox/1', 'native-persistence-mailbox/2'],
      );
      for (const animation of [1, 2])
        selection(
          `animation-${animation}-${version}`,
          {
            ...manifest(version),
            animation: {
              version: `native-scene-animation/${animation}`,
              source: 'animations/clocks.json',
              ...(animation === 2 ? { skins: 'animations/skins.json' } : {}),
            },
          },
          version,
          ['native-scene-animation/1'],
          undefined,
          version < (animation === 1 ? 5 : 7),
        );
      selection(
        `audio-${version}`,
        {
          ...manifest(version),
          audio: {
            version: 'native-scene-audio/1',
            source: 'audio/state.json',
          },
        },
        version,
        ['native-scene-audio/1'],
        undefined,
        version < 6,
      );
    }
    // N11-08 adds selected namespaces; historical operation expectations above
    // remain intact and are checked together with these independent additions.
    for (const version of [4, 5, 10]) {
      const scene = { version: 'native-scene-composition/1', definitions: ['fixture:template'] };
      const behavior = { version: 'native-object-behavior/1', bindings: [{ system: 'fixture:system', object: 'fixture:object' }] };
      const base = { ...manifest(version), ...(version >= 9 ? { rendering: { version: 'native-scene-render/1' } } : {}), ...(version === 10 ? { ui: { version: 'native-ui-catalog/5', source: 'ui/catalog.json' } } : {}), systems: [{ id: 'fixture:system' }] };
      selection(`scene-${version}`, { ...base, scene_composition: scene }, version, ['native-scene-composition/1'], undefined, version < 5);
      selection(`behavior-${version}`, { ...base, behaviors: behavior }, version, ['native-object-behavior/1'], undefined, version < 5);
      selection(`scene-behavior-${version}`, { ...base, scene_composition: scene, behaviors: behavior }, version,
        ['native-scene-composition/1', 'native-object-behavior/1'], undefined, version < 5);
    }
    selection('scene-unknown-version', { ...manifest(5), scene_composition: { version: 'native-scene-composition/999', definitions: ['fixture:template'] } }, 5, [], undefined, true);
    selection('behavior-unknown-system', { ...manifest(5), behaviors: { version: 'native-object-behavior/1', bindings: [{ system: 'fixture:missing', object: 'fixture:object' }] } }, 5, [], undefined, true);
    for (const [version, dimension] of [
      [6, '2d'],
      [7, '3d'],
      [8, '2d'],
      [8, '3d'],
    ] as const) {
      const physics = {
        version: 'native-scene-physics/1',
        dimension,
        gravity: dimension === '2d' ? [0, 0] : [0, 0, 0],
        capacity: 10,
        layers: [{ name: 'default', collidesWith: ['default'] }],
      };
      const value = { ...manifest(version), physics };
      selection(
        `physics-${version}-${dimension}`,
        value,
        version,
        ['native-scene-physics/1'],
        dimension,
      );
      selection(
        `physics-prefab-${version}-${dimension}`,
        { ...value, physics_prefabs: 'native-physics-prefabs/1' },
        version,
        ['native-scene-physics/1', 'native-physics-prefabs/1'],
        dimension,
      );
      selection(
        `navigation-${version}-${dimension}`,
        {
          ...value,
          navigation: {
            version: 'native-scene-navigation/1',
            source: 'navigation/main.json',
          },
        },
        version,
        ['native-scene-physics/1', 'native-scene-navigation/1'],
        dimension,
        dimension !== '3d',
      );
    }
    // Exact existing gameplay versions are checked alongside every historical case.
    for(const version of [1,2]){
      const base={...manifest(8),systems:[{id:'game:control'},{id:'game:owner'}]};
      const game_pause={version:'native-game-pause/'+version,owner:'game:control',systems:{'game:control':'control','game:owner':'gameplay'},actions:{},events:{},...(version===2?{outputs:{animations:{},audio:{}}}:{})};
      selection('game-pause-'+version,{...base,game_pause},8,['native-game-pause/1']);
      const animated={...base,version:'game-project/9',rendering:{version:'native-scene-render/1'},game_pause,animation:{version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json',controllerHash:'a'.repeat(64)}};
      selection('game-pause-advanced-animation-'+version,animated,9,['native-game-pause/1','native-scene-animation/1'],undefined,version===1);
      selection('game-pause-reject-'+version,{...base,game_pause:{...game_pause,owner:'game:missing'}},8,[],undefined,true);
      const game_flow={version:'native-game-flow/'+version,schema:'game:progress/'+version,system:'game:owner',fields:{score:{...(version===1?{kind:'number'}:{shape:{kind:'number'}}),default:0,carry_on_restart:true}}};
      writeFileSync(manifestPath,JSON.stringify({...base,persistence:'native-persistence-mailbox/2',game_flow}));
      const actual=describeRuntimeSdk(root);validateRuntimeSdkDescription(actual);
      check(actual.state==='selection-checked'&&actual.qualification==='NOT_EVALUATED'&&actual.evidence.status==='NOT_BOUND','Explicit gameplay selection promoted or rejected');
      for(const op of gameplayExpected.operations.filter(op=>op.requiredCapability==='native-game-flow/1')){
        const found=actual.operations.find(item=>item.name===op.name);
        check(found?.state==='available'&&found.requiredCapability===game_flow.version,'Game progress version or selection mismatch');
      }
      cases.push({id:'game-flow-'+version,details:{state:actual.state,qualification:actual.qualification}});
      selection('game-flow-no-persistence-'+version,{...base,game_flow},8,[],undefined,true);
    }
    for (const [index, patch] of [
      { persistence: null },
      { persistence: 'native-persistence-mailbox/999' },
      { animation: null },
      {
        animation: {
          version: 'native-scene-animation/999',
          source: 'animations/a.json',
        },
      },
      {
        animation: {
          version: 'native-scene-animation/2',
          source: '../escape.json',
          skins: 'animations/s.json',
        },
      },
      {
        animation: {
          version: 'native-scene-animation/2',
          source: 'animations/a.json',
        },
      },
      { audio: { version: 'native-scene-audio/1', source: '../escape.json' } },
      {
        navigation: {
          version: 'native-scene-navigation/1',
          source: 'navigation/a.json',
        },
      },
    ].entries())
      selection(
        `invalid-selection-${index}`,
        { ...manifest(8), ...patch },
        8,
        [],
        undefined,
        true,
      );
    for (const [index, value] of [
      '{',
      ' '.repeat(1024 * 1024 + 1),
      JSON.stringify({ ...manifest(8), version: 'game-project/999' }),
    ].entries()) {
      // Retain a digest rather than a megabyte of deliberately invalid whitespace.
      const before = cases.length;
      selection(`invalid-source-${index}`, value, 8, [], undefined, true);
      cases[before]!.details = {
        sourceSha256: hash(value),
        bytes: Buffer.byteLength(value),
        state: 'invalid-configuration',
      };
    }
    for(const variant of ['selected-3d','rejected-2d','legacy'] as const){
      const dimension=variant==='rejected-2d'?'2d':'3d';
      writeFileSync(manifestPath,JSON.stringify({...manifest(9),rendering:{version:'native-scene-render/1'},physics:{version:'native-scene-physics/1',dimension,gravity:dimension==='2d'?[0,0]:[0,0,0],capacity:8,layers:[{name:'default',collidesWith:['default']}]},navigation:{version:variant==='legacy'?'native-scene-navigation/1':'native-scene-navigation/3',source:'navigation.json'}}));
      const actual=describeRuntimeSdk(root);validateRuntimeSdkDescription(actual);
      if(variant==='rejected-2d')check(actual.state==='invalid-configuration'&&actual.operations.length===0,'2D region graph advertised');
      else {check(actual.state==='selection-checked','Regional selection invalid');for(const op of regionsExpected.operations)check(actual.operations.find(x=>x.name===op.name)?.state===(variant==='selected-3d'?'available':'requires-capability-selection'),'Regional API selection bypass');if(variant==='selected-3d')check(actual.operations.find(x=>x.name==='ctx.navigate')?.state==='available','Original navigate unavailable');}
      cases.push({id:'region-graph-'+variant,details:{state:actual.state,qualification:actual.qualification}});
    }
    // N13-05 selection is additional to every historical case above.
    for(const variant of ['selected-3d','rejected-2d','legacy-3'] as const){
      const physics={version:variant==='legacy-3'?'native-scene-physics/3':'native-scene-physics/4',dimension:variant==='rejected-2d'?'2d':'3d',gravity:variant==='rejected-2d'?[0,0]:[0,0,0],capacity:8,layers:[{name:'default',collidesWith:['default'],restitution:0}],compounds:[],joints:[],...(variant==='legacy-3'?{}:{assemblies:[]})};
      writeFileSync(manifestPath,JSON.stringify({...manifest(9),rendering:{version:'native-scene-render/1'},physics}));
      const actual=describeRuntimeSdk(root);validateRuntimeSdkDescription(actual);
      if(variant==='rejected-2d')check(actual.state==='invalid-configuration'&&actual.operations.length===0,'2D assemblies advertised');
      else{
        check(actual.state==='selection-checked','Assembly selection invalid');
        for(const op of assembliesExpected.operations)check(actual.operations.find(x=>x.name===op.name)?.state===(variant==='selected-3d'?'available':'requires-capability-selection'),'Assembly API selection bypass');
        if(variant==='selected-3d')for(const name of ['ctx.commandPhysics','ctx.commandPhysicsJoints'])check(actual.operations.find(x=>x.name===name)?.state==='available','Prior physics API unavailable in /4');
      }
      cases.push({id:'assemblies-'+variant,details:{state:actual.state,qualification:actual.qualification}});
    }
    unlinkSync(manifestPath);
    const missing = describeRuntimeSdk(root);
    check(
      missing.state === 'invalid-configuration' &&
        missing.operations.length === 0,
      'Missing native manifest fell back to legacy.',
    );
    cases.push({
      id: 'missing-native-manifest',
      details: { state: missing.state },
    });
    const base = selection('immutable-description', manifest(3), 3);
    const copy = describeRuntimeSdk(root);
    copy.operations[0]!.cost = 'corrupt';
    copy.limits.maxComponents = 1;
    copy.limitations.push('corrupt');
    check(
      isDeepStrictEqual(describeRuntimeSdk(root), base),
      'Mutable SDK description escaped.',
    );
    const noRequirement = {
      ...base.operations.find(
        (o) => o.state === 'requires-capability-selection',
      )!,
    };
    delete noRequirement.requiredCapability;
    const malformed = [
      { ...base, contract: 'game-sdk-description/1' },
      { ...base, operations: [noRequirement] },
      { ...base, qualification: 'PASSED' },
      { ...base, implementation: 'complete' },
      { ...base, extra: true },
      { ...base, sdkVersion: null },
      { ...base, operations: [{ ...base.operations[0], cost: '' }] },
      { ...base, operations: [{ ...base.operations[0], state: 'unknown' }] },
      {
        ...base,
        operations: [{ ...base.operations[0], instrumentation: 'ENFORCED' }],
      },
    ];
    for (const [index, value] of malformed.entries()) {
      let rejected = false;
      try {
        validateRuntimeSdkDescription(value);
      } catch (error) {
        rejected =
          error instanceof ProjectError &&
          error.code === 'NATIVE_SDK_DESCRIPTION_INVALID';
      }
      check(rejected, `Malformed descriptor ${index} was accepted.`);
      cases.push({
        id: `invalid-description-${index}`,
        details: { rejected: true },
      });
    }
    unlinkSync(manifestPath);
    unlinkSync(join(root, 'project.aigame.json'));
    const legacy = describeRuntimeSdk(root);
    check(
      legacy.backend === 'game-runtime' &&
        legacy.state === 'invalid-configuration' &&
        legacy.operations.length === 0 &&
        legacy.sdkVersion === null,
      'Unsupported project advertised an executable SDK.',
    );
    cases.push({
      id: 'legacy-is-not-native',
      details: { backend: legacy.backend, state: legacy.state },
    });
    const final = readInstalledSdkContract();
    check(
      final.path === declaration.path && final.sha256 === declaration.sha256,
      'Installed declaration changed during verification.',
    );
    for (const [path, digest] of Object.entries(compilerInputs))
      check(
        hash(readFileSync(path)) === digest,
        `Compiler input changed: ${path}`,
      );
  } catch (error) {
    diagnostics.push({
      code:
        error instanceof ProjectError ? error.code : 'SDK_CONTRACT_TEST_FAILED',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return {
    version: 'installed-sdk-contract-test-result/1',
    recipe: 'native:sdk-contract/1',
    backend: 'game-runtime',
    status: diagnostics.length ? 'failed' : 'completed',
    qualification: 'NOT_EVALUATED',
    inputCoverage:
      'INSTALLED_DECLARATION_COMPILER_INPUTS_AND_FROZEN_EXPECTATIONS',
    declarationSha256: declaration?.sha256,
    expectationsSha256: hash(JSON.stringify(expected)),
    typeFixtureSha256: hash(SDK_CONTRACT_TYPE_FIXTURE),
    compilerInputs,
    typeChecks,
    cases,
    diagnostics,
  };
}
