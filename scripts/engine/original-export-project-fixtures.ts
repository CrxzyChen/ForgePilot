/** Fresh current-template authoring for the unchanged original exported save/resource actors.
 * Values are derived from the current original fixture constructors; no historical project is copied. */
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');

function fresh2d(output: string, name: string) {
  mkdirSync(output, {recursive:true});
  const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'manager'),engineVersion:'0.4.0-preview.1'});
  const created=manager.createProject({parentDirectory:output,directoryName:name,name,preset:'empty-2d',runtimeSdk:'game-sdk',initializeGit:false});
  manager.closeProject();
  const root=created.root;
  const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
  const put=(path:string,value:unknown)=>writeFileSync(join(root,path),typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');
  return {root,manifest,put,project:created.manifest};
}

export function createOriginalSceneSwitchFixture(output: string) {
  const {root,manifest,put}=fresh2d(output,'scene-switch');
  const scene={schemaVersion:'2.0.0-alpha.1',id:'fixture:entry',name:'Entry',space:'2d',objects:[{
    id:'fixture:actor',name:'Actor',parentId:null,enabled:true,visible:true,locked:false,order:0,
    components:[{id:'instance:transform',type:'core:transform2d',enabled:true,data:{position:{x:0,y:0},rotation:0,scale:{x:1,y:1}}},
      {id:'instance:shape',type:'render:shape2d',enabled:true,data:{shape:'rectangle',size:{x:100,y:60},color:'#45adff',layer:0}}]
  }]};
  const base={...manifest,seed:7,persistence:'native-persistence-mailbox/2',input_actions:{'input:move':'number'},
    modules:[{id:'fixture:movement',source:'scripts/movement.ts'}],systems:[{id:'fixture:movement',module:'fixture:movement',export:'movement',
      writable:[{object:'fixture:actor',component:'instance:transform'}],object_namespace:'fixture'}]};
  put(manifest.scene,scene);put('scripts/runtime.json',base);
  put('scenes/second.game.json',{...scene,id:'fixture:second',name:'Second'});
  put('scripts/second.json',{...base,scene:'scenes/second.game.json',modules:[{id:'fixture:movement',source:'scripts/second.ts'}],
    input_actions:{'input:move':'number','input:new':'number'}});
  put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:entry':{manifest:'scripts/runtime.json'},'fixture:second':{manifest:'scripts/second.json'}}});
  put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'input:move',bindings:['ArrowRight']},{id:'input:new',bindings:['KeyN']}]});
  put('scripts/movement.ts',"export const movement={onFixedUpdate(ctx){if(ctx.tick===0){ctx.requestScene('fixture:second');ctx.requestSave('cancelled');}}};");
  put('scripts/second.ts',"export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+(ctx.readInput('input:move')??0));}};");
  const pkg=prepareNativePlayerPackage(root,{id:'fixture:game',name:'Fresh original scene switch',version:'1'},manifest.scene,'0.4.0-preview.1');
  const packagePath=join(root,'player-package.json');put('player-package.json',pkg.payload);
  return {root,packagePath};
}

export function createOriginalUiExportFixture(output: string) {
  const {root,manifest,put}=fresh2d(output,'ui-export');
  const key={object:'fixture:actor',component:'instance:ui'};
  const scene={schemaVersion:'2.0.0-alpha.1',id:'scene:ui-entry',name:'UI entry',space:'2d',objects:[{
    id:key.object,name:'UI Actor',parentId:null,enabled:true,visible:true,locked:false,order:0,
    components:[{id:key.component,type:'ui:state',enabled:true,data:{schemaVersion:'native-ui-state/1',text:'初始',visible:true,enabled:true}}]
  }]};
  put(manifest.scene,scene);
  const base={...manifest,seed:7,input_actions:{'input:move':'number'},ui:{version:'native-ui-catalog/4',source:'ui-catalog.json'},
    modules:[{id:'fixture:movement',source:'scripts/movement.ts'}],systems:[{id:'fixture:movement',module:'fixture:movement',export:'movement',writable:[key],object_namespace:'fixture'}]};
  put('scripts/runtime.json',base);
  put('menu.ui.json',readFileSync('tests/fixtures/r10-ui-source/menu.ui.json','utf8'));
  put('ui-catalog.json',{version:'native-ui-catalog/4',entry:'ui:menu',documents:[{id:'ui:menu',source:'menu.ui.json',
    bindings:[{node:'menu:start',action:'input:move'}],stateBindings:[{node:'menu:title',key,maxTextBytes:128}]}]});
  put('scripts/movement.ts',"export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:ui','/text','独立包 · 已更新')}};");
  put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'input:move',bindings:['KeyW']}]});
  put('scenes/next.game.json',{...scene,id:'scene:ui-next',name:'UI next'});
  put('scripts/next.json',{...base,scene:'scenes/next.game.json'});
  put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'scene:next':{manifest:'scripts/next.json'}}});
  const pkg=prepareNativePlayerPackage(root,{id:'fixture:ui-export',name:'Fresh original UI export',version:'1'},manifest.scene,'0.4.0-preview.1');
  const packagePath=join(root,'player-package.json');put('player-package.json',pkg.payload);
  return {root,packagePath,expectedText:'独立包 · 已更新'};
}
export function createOriginalExportedSaveFixture(output: string) {
mkdirSync(output,{recursive:true});
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Exported scene save',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value, null, 2));
const native = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
put('project.aigame.json', project);
const meshPath = 'assets/target.obj';
writeFileSync(
  join(root, meshPath),
  'v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n',
);
const mesh = {
  id: 'fixture:mesh',
  kind: 'mesh',
  projectPath: meshPath,
  sourceHash: hash(join(root, meshPath)),
};
put('assets/native-resources.json', {
  version: 'native-resource-catalog/1',
  resources: [mesh],
});
const objects = ['actor', 'camera'].map((id, index) => ({
  id: `fixture:${id}`,
  name: id,
  parentId: null,
  enabled: true,
  visible: true,
  locked: false,
  order: index,
  components: [
    {
      id: 'instance:t',
      type: 'core:transform3d',
      enabled: true,
      data: {
        position: { x: 0, y: 0, z: index === 1 ? 4 : 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    },
    ...(index === 1
      ? [
          {
            id: 'instance:camera',
            type: 'render:camera3d',
            enabled: true,
            data: {
              fieldOfView: 60,
              near: 0.1,
              far: 100,
              primary: true,
              clearColor: '#101820',
            },
          },
        ]
      : [
          {
            id: 'instance:m',
            type: 'render:mesh3d',
            enabled: true,
            data: { primitive: 'cube', mesh: 'fixture:mesh', material: '' },
          },
          {
            id: 'instance:c',
            type: 'render:material',
            enabled: true,
            data: { color: '#55bbff', roughness: 0.7, texture: '' },
          },
        ]),
  ],
}));
for (const [id, path] of [
  ['entry', native.scene],
  ['target', 'scenes/target.game.json'],
])
  put(path, {
    schemaVersion: '2.0.0-alpha.1',
    id: `fixture:${id}`,
    name: id,
    space: '3d',
    objects,
  });
const manifest = {
  ...native,
  version: 'game-project/7',
  prefabs: [],
  persistence: 'native-persistence-mailbox/2',
  builtin_components: [
    'core:transform3d',
    'render:camera3d',
    'render:mesh3d',
    'render:material',
  ],
  resource_catalog: 'assets/native-resources.json',
  input_actions: { 'input:move': 'number' },
};
const system = {
  id: 'fixture:system',
  module: 'fixture:module',
  export: 'run',
  writable: [{ object: 'fixture:actor', component: 'instance:t' }],
  object_namespace: 'fixture',
};
put('scripts/runtime.json', {
  ...manifest,
  modules: [{ id: 'fixture:module', source: 'scripts/entry.ts' }],
  systems: [system],
});
put('scripts/target.json', {
  ...manifest,
  scene: 'scenes/target.game.json',
  modules: [{ id: 'fixture:module', source: 'scripts/target.ts' }],
  systems: [
    system,
    {
      id: 'fixture:receiver',
      module: 'fixture:module',
      export: 'receiver',
      writable: [],
      object_namespace: null,
    },
  ],
});
writeFileSync(
  join(root, 'scripts/entry.ts'),
  "export const run={onFixedUpdate(ctx){if(ctx.tick===0){if(ctx.readInput('input:move')===-1)ctx.requestLoad('restart');else ctx.requestScene('fixture:checkpoint');ctx.requestSave('cancelled');}}};",
);
writeFileSync(
  join(root, 'scripts/target.ts'),
  `export const run={onFixedUpdate(ctx){
const s=ctx.getState()||{count:0};
if(ctx.tick===3){const result=ctx.takePersistenceResult(s.save);if(result?.outcome.status!=='saved'||ctx.takePersistenceResult(s.save)!==null)throw Error('save result must be consumed once');delete s.save;s.resumed=true;}
s.count++;s.random=ctx.randomU32();if(ctx.tick===2)s.save=ctx.requestSave('restart');ctx.setState(s);
ctx.emit('fixture:ping',{tick:ctx.tick});
const n=ctx.readInput('input:move')||0;ctx.writeField('fixture:actor','instance:t','/position/x',ctx.readField('fixture:actor','instance:t','/position/x')+n*0.1);
if(ctx.tick===0)ctx.spawnTyped('fixture:spawned',{});
}};
export const receiver={onEvent(e,ctx){const s=ctx.getState()||{count:0};ctx.setState({count:s.count+1,event:e.payload,random:ctx.randomU32()});}};`,
);
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: { 'fixture:checkpoint': { manifest: 'scripts/target.json' } },
});
put('input/actions.json', {
  schemaVersion: '1.0.0',
  actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
});
const prepared = prepareNativePlayerPackage(root, {id:project.id,name:'Fresh original scene save',version:'1'}, native.scene, '0.4.0-preview.1');
const packagePath=join(root,'player-package.json');
writeFileSync(packagePath,JSON.stringify(prepared.payload,null,2)+'\n');
return {root,packagePath};
}

export function createOriginalSceneResourceFixture(output: string) {
mkdirSync(output,{recursive:true});
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Scene resource lifecycle',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value, null, 2));
const native = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const resources = ['shared', 'a-mesh', 'b-mesh'].map((id) => {
  const path = `assets/${id}.obj`;
  writeFileSync(
    join(root, path),
    `v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n# ${id}\n`,
  );
  return {
    id: `fixture:${id}`,
    kind: 'mesh',
    projectPath: path,
    sourceHash: hash(join(root, path)),
  };
});
function scene(name: string, mesh: string) {
  return {
    schemaVersion: '2.0.0-alpha.1',
    id: `fixture:${name}`,
    name,
    space: '3d',
    objects: ['shared', 'unique', 'camera'].map((id, index) => ({
      id: `fixture:${id}`,
      name: id,
      parentId: null,
      enabled: true,
      visible: true,
      locked: false,
      order: index,
      components: [
        {
          id: 'instance:t',
          type: 'core:transform3d',
          enabled: true,
          data: {
            position: {
              x: index === 0 ? -0.7 : index === 1 ? 0.7 : 0,
              y: 0,
              z: index === 2 ? 4 : 0,
            },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
        },
        ...(index === 2
          ? [
              {
                id: 'instance:camera',
                type: 'render:camera3d',
                enabled: true,
                data: {
                  fieldOfView: 60,
                  near: 0.1,
                  far: 100,
                  primary: true,
                  clearColor: '#101820',
                },
              },
            ]
          : [
              {
                id: 'instance:m',
                type: 'render:mesh3d',
                enabled: true,
                data: {
                  primitive: 'cube',
                  mesh: index === 0 ? 'fixture:shared' : `fixture:${mesh}`,
                  material: '',
                },
              },
              {
                id: 'instance:c',
                type: 'render:material',
                enabled: true,
                data: {
                  color:
                    index === 0
                      ? '#44ff66'
                      : name === 'a'
                        ? '#ffaa44'
                        : '#4488ff',
                  roughness: 0.7,
                  texture: '',
                },
              },
            ]),
      ],
    })),
  };
}
const manifest = {
  ...native,
  version: 'game-project/7',
  prefabs: [],
  persistence: 'native-persistence-mailbox/2',
  builtin_components: [
    'core:transform3d',
    'render:camera3d',
    'render:mesh3d',
    'render:material',
  ],
  input_actions: { 'input:scene': 'number' },
  systems: [
    {
      id: 'fixture:system',
      module: 'fixture:module',
      export: 'run',
      writable: [],
      object_namespace: 'fixture',
    },
  ],
};
for (const name of ['a', 'b']) {
  const scenePath = name === 'a' ? native.scene : 'scenes/b.game.json';
  put(scenePath, scene(name, `${name}-mesh`));
  put(`assets/${name}-resources.json`, {
    version: 'native-resource-catalog/1',
    resources: resources.filter(
      (r) => r.id === 'fixture:shared' || r.id === `fixture:${name}-mesh`,
    ),
  });
  const modulePath = `scripts/${name}.ts`;
  writeFileSync(
    join(root, modulePath),
    `export const run={onFixedUpdate(ctx){const value=ctx.readInput('input:scene');if(value===1)ctx.requestScene('fixture:${name === 'a' ? 'b' : 'a'}');else if(value===2)ctx.requestScene('fixture:missing');}};`,
  );
  put(name === 'a' ? 'scripts/runtime.json' : 'scripts/b.json', {
    ...manifest,
    scene: scenePath,
    resource_catalog: `assets/${name}-resources.json`,
    modules: [{ id: 'fixture:module', source: modulePath }],
  });
}
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'fixture:a': { manifest: 'scripts/runtime.json' },
    'fixture:b': { manifest: 'scripts/b.json' },
  },
});
put('input/actions.json', {
  schemaVersion: '1.0.0',
  actions: [{ id: 'input:scene', bindings: ['KeyN'] }],
});
const prepared = prepareNativePlayerPackage(
  root,
  { id: 'fixture:scene-resources', name: 'Scene resources', version: '1' },
  native.scene,
  'test',
);
const packagePath=join(root,'player-package.json');
writeFileSync(packagePath,JSON.stringify(prepared.payload,null,2)+'\n');
return {root,packagePath};
}
