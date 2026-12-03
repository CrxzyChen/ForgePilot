import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';

/** Fresh installed current SDK projects; only individually addressed neutral mesh/import bytes and initial state descriptors are reused. */
export async function createOriginalAnimationProjectionFixture(output: string, config: any) {
 const cases=[],projects=[],copies=[],runtimeActors=[];
 const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
 for(const materials of [1,4,8]){
  const neutral=config.neutralInputs[String(materials)];
  const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'manager-'+materials),engineVersion:'0.4.0-preview.1'});
  const created=manager.createProject({parentDirectory:output,directoryName:'materials-'+materials,name:'Fresh original animation '+materials,preset:'empty-3d',runtimeSdk:'game-sdk',initializeGit:false});
  const root=created.root;manager.closeProject();const mixed=false;
  assert(created.manifest.templates.some((t:any)=>t.id==='core:game-sdk'&&t.version==='2.0.0-preview.10'));
  assert.equal(hash(readFileSync(join(root,'scripts/game-sdk.d.ts'))),hash(readFileSync('sdk/game-sdk/game-sdk.d.ts')));
  const put=(p:string,v:unknown)=>{mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');};
  for(const item of neutral.resources){
   assert.equal(hash(readFileSync(item.source)),item.sha256);const destination=join(root,item.relativePath);
   mkdirSync(dirname(destination),{recursive:true});copyFileSync(item.source,destination);
   assert.equal(hash(readFileSync(destination)),item.sha256);copies.push({...item,copy:destination,materials});
  }
  const reference = JSON.parse(readFileSync(neutral.snapshot, 'utf8'));
  const source = JSON.parse(
    readFileSync(neutral.animationSource, 'utf8'),
  );
  const assets = source.skins.map((skin: any, i: number) => {
    skin.meshResourceId = `mesh:native-part${i}`;
    return {
      ...reference.payload.drawables.find(
        (d: any) => d.animation.skinId === skin.id,
      ).asset,
      id: skin.meshResourceId,
    };
  });
  put('animations/source.animation.json', source);
  const sourceHash = hash(
    readFileSync(join(root, 'animations/source.animation.json')),
  );
  const transform = (position: number[]) => ({
    id: 'instance:t',
    type: 'core:transform3d',
    enabled: true,
    data: {
      position: { x: position[0], y: position[1], z: position[2] },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  });
  const objects: any[] = [];
  const object = (id: string, components: unknown[]) => ({
    id,
    name: id,
    enabled: true,
    visible: true,
    parentId: null,
    order: objects.length,
    components,
  });
  objects.push(
    object('camera:main', [
      transform([0, 0, 6]),
      {
        id: 'instance:camera',
        type: 'render:camera3d',
        enabled: true,
        data: {
          fieldOfView: 60,
          near: 0.1,
          far: 100,
          primary: true,
          clearColor: '#080d13',
        },
      },
    ]),
  );
  const bindings = [],
    skins = [];
  for (const actor of [0, 1]) {
    const state = structuredClone(
      reference.payload.drawables.find(
        (d: any) => d.objectId === `actor:${actor}`,
      ).animation.state,
    );
    const { speed, ...flat } = state;
    objects.push(
      object(`actor:${actor}`, [
        transform([0, 0, 0]),
        {
          id: 'instance:clock',
          type: 'animation:clock',
          enabled: true,
          data: {
            ...flat,
            speedNumerator: speed.numerator,
            speedDenominator: speed.denominator,
          },
        },
      ]),
    );
    bindings.push({
      id: state.instanceId,
      key: { object: `actor:${actor}`, component: 'instance:clock' },
      animation: source.animationId,
    });
    for (let part = 0; part < materials; part++) {
      const id = `mesh:a${actor}-p${part}`;
      objects.push(
        object(id, [
          transform([actor === 0 ? -1.25 : 1.25, 0, 0]),
          {
            id: 'instance:mesh',
            type: 'render:mesh3d',
            enabled: true,
            data: { primitive: 'cube', mesh: assets[part].id, material: '' },
          },
          {
            id: 'instance:material',
            type: 'render:material',
            enabled: true,
            data: { color: '#ffffff', roughness: 0.7, texture: '' },
          },
        ]),
      );
      skins.push({
        object: id,
        component: 'instance:skin',
        instance: state.instanceId,
        sourcePath: 'animations/source.animation.json',
        sourceHash,
        skinId: source.skins[part].id,
      });
    }
  }
  put('scenes/native.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:native-animation',
    name: 'Native animation',
    space: mixed ? 'mixed' : '3d',
    objects,
  });
  put('animations/clocks.json', {
    version: 'native-animation-clocks/1',
    catalog: [
      {
        id: source.animationId,
        ticks_per_second: source.ticksPerSecond,
        clips: source.clips.map((c: any) => ({
          id: c.id,
          duration_ticks: c.durationTicks,
        })),
      },
    ],
    bindings,
  });
  put('animations/skins.json', {
    version: 'native-animation-skins/1',
    bindings: skins,
  });
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/1',
    resources: assets,
  });
  put('capabilities/native-components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  put('scripts/runtime.json', {
    version: mixed ? 'game-project/8' : 'game-project/7',
    scene: 'scenes/native.game.json',
    registry: 'capabilities/native-components.json',
    seed: 7,
    input_actions: {},
    builtin_components: [
      'core:transform3d',
      'render:camera3d',
      'render:mesh3d',
      'render:material',
      ...(mixed
        ? ['core:transform2d', 'render:camera2d', 'render:shape2d']
        : []),
    ],
    prefabs: [],
    resource_catalog: 'assets/native-resources.json',
    animation: {
      version: 'native-scene-animation/2',
      source: 'animations/clocks.json',
      skins: 'animations/skins.json',
    },
    modules: [{ id: 'fixture:control', source: 'scripts/control.ts' }],
    systems: [
      {
        id: 'fixture:control',
        module: 'fixture:control',
        export: 'control',
        writable: [bindings[0]!.key],
        object_namespace: null,
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/control.ts'),
    `export const control={onFixedUpdate(ctx){const instance='animation-instance:0';if(ctx.tick===2)ctx.controlAnimation({instance,control:{op:'pause'}});if(ctx.tick===4)ctx.controlAnimation({instance,control:{op:'resume'}});if(ctx.tick===6)ctx.controlAnimation({instance,control:{op:'seek',position_tick:25}});if(ctx.tick===8)ctx.controlAnimation({instance,control:{op:'speed',numerator:2,denominator:1}});}};`,
  );
  put('settings/project.json',{tickRate:60});put('input/actions.json',{actions:[]});
  const definition=prepareNativeProjectDefinition(root);
  assert.equal(definition.command.animation?.version,'native-animation-clocks/2');
  const exported=prepareNativePlayerPackage(root,{id:created.manifest.id,name:'Fresh original animation',version:'1'},'scenes/native.game.json','0.4.0-preview.1');
  assert.equal(exported.payload.sdkVersion,'game-sdk/2');
  assert.deepEqual(exported.payload.runtime.native!.program,definition.command);
  put('player-package.json',exported.payload);
  const session=await NativeProjectSession.open(root,config.runtimeExecutable,{observe:true,render:true,componentObservation:'presentation-components/2'});
  const pid=session.pid;assert(Number.isSafeInteger(pid)&&pid!>0);
  writeFileSync(join(output,'runtime-'+materials+'-started.json'),JSON.stringify({pid,root,executable:config.runtimeExecutable})+'\n',{flag:'wx'});
  const store=new PlayerSaveStore(join(root,'saves'),'fixture:animation-projection');
  const frames=[];const conversionDeltas=[];
  try{
   for(let tick=0;tick<=20;tick++){
    if([0,3,4,20].includes(tick)){assert.equal(session.renderDiagnostic,undefined);frames.push({tick,snapshot:session.renderSnapshot(1,tick)});}
    if(tick===5){await session.savePersistent(store,'state');await session.loadPersistent(store,'state');}
    if(tick===20)break;
    const before=session.renderWork.convertedObjects;assert.equal((await session.advance([[]])).failure,null);
    const delta=session.renderWork.convertedObjects-before;assert.equal(delta,[2,4,6,8].includes(tick)?materials:0);conversionDeltas.push({tick,delta});
   }
  }finally{await session.close();}
  assert.throws(()=>process.kill(pid!,0),(error:any)=>error.code==='ESRCH');
  runtimeActors.push({materials,pid,pidAfterClose:session.pid??null,pidAbsentAfterClose:true,sourceTicks:20,conversionDeltas,persistenceAtTick5:'SAVE_AND_LOAD_PASSED'});
  cases.push({root,materials,bundle:exported.payload.runtime.native,scene:definition.scene,frames});
  projects.push({materials,root,package:join(root,'player-package.json'),manifestVersion:'game-project/7',sdkVersion:exported.payload.sdkVersion,
   nativeEnvelope:exported.payload.runtime.native!.version,installedTemplates:created.manifest.templates,installedSdkDeclaration:{path:join(root,'scripts/game-sdk.d.ts'),sha256:hash(readFileSync(join(root,'scripts/game-sdk.d.ts')))}});
 }
 const fixture=join(output,'fixture.json');writeFileSync(fixture,JSON.stringify({cases},null,2)+'\n',{flag:'wx'});
 return {projects,copies,runtimeActors,fixture};
}
