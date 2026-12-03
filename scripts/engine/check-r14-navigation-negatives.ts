import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type { NativeNavigationSource } from '../../studio/contracts/compiled-project.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
mkdirSync('artifacts/engine-functional/r14-navigation-negatives', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r14-navigation-negatives/run-'),
  ),
  runtime = resolve(process.argv[2] ?? 'target/release/game-runtime.exe'),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
const variants = [
  {
    name: 'unknown-agent',
    code: 'NAV_AGENT_UNKNOWN',
    command: "ctx.navigate({agent:'agent:unknown',target:[0,.1,0]});",
  },
  {
    name: 'nonfinite',
    code: 'SDK_NUMBER_INVALID',
    command: "ctx.navigate({agent:'agent:0',target:[NaN,.1,0]});",
  },
  {
    name: 'stale-revision',
    code: 'NAV_STALE_MESH',
    command: 'ctx.updateNavigationObstacles({expectedRevision:0,changes:[]});',
  },
  {
    name: 'edit-budget',
    code: 'NAV_OBSTACLE_BUDGET',
    command:
      "ctx.updateNavigationObstacles({expectedRevision:1,changes:Array.from({length:17},(_,i)=>({op:'upsert' as const,obstacle:{id:('obstacle:'+i) as SemanticId,min:[9.75,0,-15.25+2*i],max:[10.25,2,-14.75+2*i]}}))});",
  },
  {
    name: 'writer-denied',
    code: 'SDK_WRITE_DENIED',
    command: 'ctx.updateNavigationObstacles({expectedRevision:1,changes:[]});',
  },
  {
    name: 'duplicate-intent',
    code: 'SDK_NAVIGATION_COMMAND_CONFLICT',
    command: "ctx.cancelNavigation('agent:0');",
  },
  {
    name: 'guest-failure',
    code: 'SDK_SYSTEM_FAILED',
    command: "throw Error('neutral navigation guest failure');",
  },
];
await runEngineGate(
  'R14',
  'r14-navigation-scenarios/1',
  'navigation-negatives',
  'IMPLEMENTATION',
  [
    {
      id: 'actual-full-scale-navigation-admission-and-failed-intent-isolation',
      async run() {
        const results = [];
        for (const variant of variants) {
          const fixture = createMotionFixture(output, variant.name),
            sourcePath = join(fixture.root, 'scripts/motion-3d.ts');
          if (variant.name === 'writer-denied') {
            const path = join(fixture.root, 'navigation/main.json'),
              v = JSON.parse(readFileSync(path, 'utf8'));
            v.obstacle_writers = [];
            writeFileSync(path, JSON.stringify(v));
          }
          writeFileSync(
            sourcePath,
            `import {defineSystem,type SemanticId} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(!ctx.navigate||!ctx.cancelNavigation||!ctx.updateNavigationObstacles)throw Error('selected SDK absent');ctx.navigate({agent:'agent:0',target:[-14.5,.1,-16]});${variant.command}}});`,
          );
          const definition = prepareNativeProjectDefinition(fixture.root);
          assert.equal(definition.command.physics!.world.bodies.length, 256);
          assert.equal(definition.command.navigation!.agents.length, 64);
          files.push(...fixture.files);
          const session = await NativeProjectSession.open(
            fixture.root,
            runtime,
            { render: false, observeSdkAccess: true },
          );
          const keys = Array.from({ length: 256 }, (_, i) => ({
            object: motionBodyId(i),
            component: 'instance:t',
          }));
          try {
            const before = await session.observeNative(keys),
              result = await session.advance([[]]);
            assert(
              result.failure,
              'expected attributed rejection ' + variant.name,
            );
            const failureText = JSON.stringify(result.failure);
            assert(failureText.includes(variant.code), failureText);
            const after = await session.observeNative(keys);
            assert.deepEqual(
              after.components,
              before.components,
              'failed guest applied world/physics/navigation intents',
            );
            await assert.rejects(session.advance([[]]), {
              code: 'NATIVE_LIFECYCLE_FAILED',
            });
            raw(variant.name, {
              failure: result.failure,
              repeatedFailure: {
                code: 'NATIVE_LIFECYCLE_FAILED',
                rejected: true,
              },
              before,
              after,
              transformsUnchanged: true,
            });
            results.push({
              name: variant.name,
              expected: variant.code,
              bodies: 256,
              agents: 64,
              atomic: true,
            });
          } finally {
            await session.close();
            assert.equal(session.transportResidency.childProcesses, 0);
          }
        }
        return { variants: results, qualification: 'NOT_RUN' };
      },
    },
    {
      id: 'actual-project-compiler-rejects-invalid-navigation-resources',
      run() {
        const cases = [
          {
            name: 'invalid-radius',
            code: 'NATIVE_NAVIGATION_SOURCE',
            edit: (v: NativeNavigationSource) => {
              v.config.radius = 0.1;
            },
          },
          {
            name: 'invalid-index',
            code: 'NATIVE_NAVIGATION_SOURCE',
            edit: (v: NativeNavigationSource) => {
              assert(v.version === 'native-navigation/1');
              v.geometry.triangles[0]![0] = 99999;
            },
          },
          {
            name: 'duplicate-agent',
            code: 'NATIVE_NAVIGATION_AGENT',
            edit: (v: NativeNavigationSource) => {
              v.agents[1]!.id = v.agents[0]!.id;
            },
          },
          {
            name: 'unknown-writer',
            code: 'NATIVE_NAVIGATION_WRITERS',
            edit: (v: NativeNavigationSource) => {
              v.obstacle_writers = ['unknown:system'];
            },
          },
        ];
        const results = [];
        for (const c of cases) {
          const fixture = createMotionFixture(output, c.name),
            path = join(fixture.root, 'navigation/main.json'),
            value = JSON.parse(readFileSync(path, 'utf8'));
          c.edit(value);
          writeFileSync(path, JSON.stringify(value));
          files.push(...fixture.files);
          let failure: unknown;
          try {
            prepareNativeProjectDefinition(fixture.root);
          } catch (e) {
            failure = e;
          }
          assert(
            failure instanceof ProjectError,
            'invalid source admitted ' + c.name,
          );
          assert.equal(failure.code, c.code, String(failure));
          results.push({ name: c.name, code: failure.code });
        }
        raw('compiler', results);
        return { variants: results, qualification: 'NOT_RUN' };
      },
    },
  ],
  [
    'scripts/engine/check-r14-navigation-negatives.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'studio/compiler/native-navigation.ts',
    runtime,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
