import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {composeProject} from '../../../studio/project/template-composer.ts';
export function navigationFixture(root,n){
 const dimension=n===2?'2d':'3d',axes=n===2?['x','y']:['x','y','z'],zero=Array(n).fill(0);
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N12 Navigation '+dimension,namespace:'n12-navigation',engineVersion:'0.4.0-preview.1',preset:'empty-'+dimension});
 const put=(path,v)=>writeFileSync(join(root,path),JSON.stringify(v,null,2));
 const vec=a=>Object.fromEntries(axes.map((axis,i)=>[axis,a[i]??0]));
 const component=(id,type,data)=>({id:'instance:'+id,type,enabled:true,data});
 const material=Object.fromEntries(JSON.parse(readFileSync(resolve('schemas/native-material-component.json'),'utf8')).fields.map(f=>[f.name,f.default]));
 const cameraDefaults=Object.fromEntries(JSON.parse(readFileSync(resolve('schemas/native-camera3d-component.json'),'utf8')).fields.map(f=>[f.name,f.default]));
 const object=(name,p)=>({id:'fixture:'+name,name,parentId:null,enabled:true,visible:true,locked:false,order:0,components:[component('t','core:transform'+dimension,{position:vec(p),rotation:n===2?0:vec(zero),scale:vec(Array(n).fill(1))})]});
 const body=(name,p,size,shape,kinematic)=>{const o=object(name,p);o.components.push(component('collider','physics:collider'+dimension,{shape,size:vec(size),offset:vec(zero),isTrigger:false,layer:'default'}));if(kinematic)o.components.push(component('rigid','physics:rigidbody'+dimension,{bodyType:'kinematic',velocity:vec(zero),gravityScale:0,mass:1,linearDamping:0}));if(n===2)o.components.push(component('visual','render:shape2d',{shape:'rectangle',size:{x:size[0],y:size[1]},color:kinematic?'#49cddd':'#edbf71',layer:0}));else o.components.push(component('mesh','render:mesh3d',{primitive:'cube',mesh:'',material:''}),component('material','render:material',{...material,color:kinematic?'#49cddd':'#edbf71'}));return o;};
 const actors=[body('a',n===2?[-3,0]:[-3,.76,0],n===2?[.5,.5]:[.5,1.5,.5],n===2?'circle':'capsule',true),body('b',n===2?[3,0]:[3,.76,0],n===2?[.5,.5]:[.5,1.5,.5],n===2?'circle':'capsule',true)];
 const wall=body('wall',n===2?[0,-5]:[0,1,-5],n===2?[1,2]:[1,2,2],'box',true);
 const ground=n===3?[body('ground',[0,-.25,0],[16,.5,16],'box',false)]:[];
 const camera=object('camera',n===2?[0,0]:[0,2,14]);camera.components.push(component('camera','render:camera'+dimension,n===2?{zoom:35,primary:true,clearColor:'#102030'}:{...cameraDefaults,fieldOfView:50,clearColor:'#102030'}));
 const manifestPath=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
 const physics={version:'native-scene-physics/1',dimension,gravity:zero,capacity:16,layers:[{name:'default',collidesWith:['default']}]};
 const navigation={version:'native-navigation/3',dimension,id:'nav:room',config:{radius:.3,height:1.8,cell_size:.15,cell_height:.1,climb:.2,slope_degrees:45},avoidance:{version:1,neighbors:16,distance:4,horizon:1},agents:actors.map((o,i)=>({id:'agent:'+['a','b'][i],body:o.id,anchor_offset:n===2?[0,0]:[0,-.66,0],speed:2,arrival_distance:.15,layers:1})),obstacle_writers:['fixture:system']};
 if(n===2)navigation.map2d={version:'native-navigation-map2d/1',polygons:[{id:'region:room',layer:1,outer:[[-8,-8],[8,-8],[8,8],[-8,8]],holes:[[[-1,-6],[1,-6],[1,-4],[-1,-4]]]}]};
 else{const vertices=[],triangles=[];for(let z=0;z<=16;z++)for(let x=0;x<=16;x++)vertices.push([x-8,0,z-8]);for(let z=0;z<16;z++)for(let x=0;x<16;x++){if(x>=7&&x<9&&z>=2&&z<4)continue;const a=z*17+x;triangles.push([a,a+17,a+1],[a+1,a+17,a+18]);}navigation.geometry={vertices,triangles};}
 mkdirSync(join(root,'navigation'));put('navigation/main.json',navigation);
 Object.assign(manifest,{version:'game-project/9',physics,navigation:{version:'native-scene-navigation/2',source:'navigation/main.json'},persistence:'native-persistence-mailbox/2',rendering:{version:'native-scene-render/1'},prefabs:[],modules:[{id:'fixture:module',source:'scripts/navigation.ts'}],systems:[{id:'fixture:system',module:'fixture:module',export:'run',writable:[...actors,wall].map(o=>({object:o.id,component:'instance:t'})),object_namespace:'fixture'}],capabilities:{version:'engine-capability-requirements/1',features:[{id:'server:navigation-2d-avoidance',contract:1,fallback:'reject'}]}});
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...[...actors,wall,...ground].flatMap(o=>o.components.map(c=>c.type))])];put('scripts/runtime.json',manifest);put(manifest.scene,{schemaVersion:'2.0.0-alpha.1',id:'fixture:scene',name:'Crossing and moving obstruction',space:dimension,objects:[...actors,wall,...ground,camera]});
 const command=n===2?'navigate2d':'navigate',read=n===2?'readNavigation2d':'readNavigation',cancel=n===2?'cancelNavigation2d':'cancelNavigation',update=n===2?'updateNavigationObstacles2d':'updateNavigationObstacles',mesh=n===2?'readNavigationMap2d':'readNavigationMesh',point=(x,y)=>n===2?[x,y]:[x,.1,y],bounds=(x,y,upper)=>n===2?[x,y]:[x,upper?2:0,y];
 writeFileSync(join(root,'scripts/navigation.ts'),`import {defineSystem} from '@aigame/sdk';
 export const run=defineSystem({onFixedUpdate(ctx){
  if(!ctx.${command}||!ctx.${read}||!ctx.readNavigationAvoidance)throw Error('navigation SDK missing');
  const send=(agent:'agent:a'|'agent:b',x:number,y:number)=>ctx.${command}!({agent,target:${n===2?'[x,y]':'[x,.1,y]'}});
  const pos=(body:'fixture:a'|'fixture:b')=>ctx.readField(body,'instance:t','/position') as {x:number;y:number;z?:number};const a=pos('fixture:a'),b=pos('fixture:b');
  if(Math.hypot(a.x-b.x,${n===2?'a.y-b.y':'a.z!-b.z!'})<.499)throw Error('physical penetration');
  if(ctx.tick===0){send('agent:a',3,0);send('agent:b',-3,0);}
  for(const id of ['agent:a','agent:b'] as const){const w=ctx.readNavigationAvoidance(id);if(w&&(w.neighbors>16||w.candidates>34))throw Error('unbounded avoidance');}
  if(ctx.tick===250){if(ctx.${read}('agent:a')?.following!=='Arrived'||ctx.${read}('agent:b')?.following!=='Arrived')throw Error('cross arrival');send('agent:a',3,-3);send('agent:b',-3,-3);}
  if(ctx.tick===350){ctx.${update}!({expectedRevision:ctx.${mesh}!().revision,changes:[{op:'upsert',obstacle:{id:'obstacle:wall',min:${JSON.stringify(bounds(-.5,-3.5,false))},max:${JSON.stringify(bounds(.5,-1.5,true))}}}]});ctx.commandPhysics!({dimension:'${dimension}',commands:[{kind:'velocity',body:'fixture:wall',value:${JSON.stringify(n===2?[0,1]:[0,0,1])}}]});send('agent:a',-3,-3);}
  if(ctx.tick===500)ctx.commandPhysics!({dimension:'${dimension}',commands:[{kind:'velocity',body:'fixture:wall',value:${JSON.stringify(zero)}}]});
  if(ctx.tick===360)ctx.${cancel}!('agent:a');
  if(ctx.tick===361){if(ctx.${read}('agent:a')?.status!=='cancelled'||ctx.readNavigationAvoidance('agent:a')!==null)throw Error('cancel stale');send('agent:a',3,2);}
  if(ctx.tick===560&&ctx.${read}('agent:a')?.following!=='Arrived')throw Error('retarget arrival');
  const state=ctx.getState() as {save?:ReturnType<NonNullable<typeof ctx.requestSave>>;ack?:boolean}|null,s=state??{};
  if(ctx.tick===400)s.save=ctx.requestSave!('navigation');
  if(s.save&&!s.ack){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');s.ack=true;}}
  if(ctx.tick===600){if(!s.ack)throw Error('save not acknowledged');ctx.requestLoad!('navigation');}
  ctx.setState(s);
 }});`);
 return {dimension,physics,navigation,manifest,script:join(root,'scripts/navigation.ts')};
}
