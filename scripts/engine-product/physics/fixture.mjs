import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {composeProject} from '../../../studio/project/template-composer.ts';
export function physicsFixture(root,n){
 const dimension=n===2?'2d':'3d',axes=n===2?['x','y']:['x','y','z'],zero=Array(n).fill(0),rotation=n===2?[0]:[0,0,0,1];
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N12 Compound Joints '+dimension,namespace:'n12-physics',engineVersion:'0.4.0-preview.1',preset:'empty-'+dimension});
 const put=(path,v)=>writeFileSync(join(root,path),JSON.stringify(v,null,2));
 const vec=a=>Object.fromEntries(axes.map((axis,i)=>[axis,a[i]??0]));
 const component=(id,type,data)=>({id:'instance:'+id,type,enabled:true,data});
 const materialDefaults=Object.fromEntries(JSON.parse(readFileSync(resolve('schemas/native-material-component.json'),'utf8')).fields.map(f=>[f.name,f.default]));
 const cameraDefaults=Object.fromEntries(JSON.parse(readFileSync(resolve('schemas/native-camera3d-component.json'),'utf8')).fields.map(f=>[f.name,f.default]));
 const object=(name,p)=>({id:'fixture:'+name,name,parentId:null,enabled:true,visible:true,locked:false,order:0,components:[component('t','core:transform'+dimension,{position:vec(p),rotation:n===2?0:vec(zero),scale:vec(Array(n).fill(1))})]});
 const bodies=[['anchor-door',[-3,2],false],['door',[-3,1],true],['anchor-fixed',[3,2],false],['fixed',[3,1],true],['anchor-chain',[0,2],false],['chain-a',[0,1],true],['chain-b',[0,0],true],['compound',[0,-4],false],['probe',[-.6,-3],true]].map(([name,p,dynamic])=>{
  const o=object(name,p);o.components.push(component('collider','physics:collider'+dimension,{shape:name==='compound'?'compound':'box',size:vec(Array(n).fill(name==='compound'?1:.4)),offset:vec(zero),isTrigger:false,layer:'default'}));
  if(dynamic)o.components.push(component('rigid','physics:rigidbody'+dimension,{bodyType:'dynamic',velocity:vec(zero),gravityScale:1,mass:1,linearDamping:0}));
  if(n===2)o.components.push(component('visual','render:shape2d',{shape:'rectangle',size:{x:.4,y:.4},color:dynamic?'#49cddd':'#edbf71',layer:0}));
  else o.components.push(component('mesh','render:mesh3d',{primitive:'cube',mesh:'',material:''}),component('material','render:material',{...materialDefaults,color:dynamic?'#49cddd':'#edbf71'}));
  return o;
 });
 const camera=object('camera',n===2?[0,0]:[0,1,14]);camera.components.push(component('camera','render:camera'+dimension,n===2?{zoom:1,primary:true,clearColor:'#102030'}:{...cameraDefaults,fieldOfView:50,clearColor:'#102030'}));
 const frame=p=>({position:axes.map((_,i)=>p[i]??0),rotation});
 const joint=(id,a,b,kind,p1=zero,p2=zero)=>({id:'joint:'+id,body1:'fixture:'+a,body2:'fixture:'+b,frame1:frame(p1),frame2:frame(p2),kind,contacts_enabled:false});
 const physics={version:'native-scene-physics/3',dimension,gravity:axes.map((_,i)=>i===1?-3:0),capacity:16,layers:[{name:'default',collidesWith:['default'],restitution:0}],compounds:[{body:'fixture:compound',parts:[-.6,.6].map((x,i)=>({id:'shape:'+i,position:axes.map((_,j)=>j===0?x:0),orientation:n===2?{kind:'angle',radians:0}:{kind:'quaternion',xyzw:rotation},shape:i===0?{kind:'box',half_extents:Array(n).fill(.25)}:{kind:'ball',radius:.25}}))}],joints:[joint('door','anchor-door','door',{type:'hinge',limits:[-.4,.4]},zero,[0,1]),joint('fixed','anchor-fixed','fixed',{type:'fixed'},[0,-1]),joint('chain-a','anchor-chain','chain-a',{type:'distance',length:1}),joint('chain-b','chain-a','chain-b',{type:'distance',length:1})]};
 const path=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path,'utf8'));
 Object.assign(manifest,{version:'game-project/9',physics,persistence:'native-persistence-mailbox/2',rendering:{version:'native-scene-render/1'},prefabs:[],modules:[{id:'fixture:module',source:'scripts/physics.ts'}],systems:[{id:'fixture:system',module:'fixture:module',export:'run',writable:bodies.map(o=>({object:o.id,component:'instance:t'})),object_namespace:'fixture'}],capabilities:{version:'engine-capability-requirements/1',features:[{id:'server:physics-compound-joints',contract:1,fallback:'reject'}]}});
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...bodies.flatMap(o=>o.components.map(c=>c.type))])];put('scripts/runtime.json',manifest);
 put(manifest.scene,{schemaVersion:'2.0.0-alpha.1',id:'fixture:scene',name:'Door fixed linkage and chain',space:dimension,objects:[...bodies,camera]});
 writeFileSync(join(root,'scripts/physics.ts'),`import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.commandPhysicsJoints||!ctx.isPhysicsJointConnected||!ctx.queryPhysicsSnapshot)throw Error('joint SDK missing');
 const send=(connected:boolean)=>ctx.commandPhysicsJoints!({version:'physics-joints/1',dimension:'${dimension}',commands:[{joint:'joint:door',connected}]});
 const expected=ctx.tick<=20||ctx.tick>=31;if(ctx.isPhysicsJointConnected('joint:door')!==expected)throw Error('connection visibility');
 if(ctx.tick===20)send(false);if(ctx.tick===30)send(true);
 if(ctx.tick>3){const y=ctx.readField('fixture:fixed','instance:t','/position/y');if(typeof y!=='number'||Math.abs(y-1)>.03)throw Error('fixed joint drift');}
 if(ctx.tick>50){const y=ctx.readField('fixture:probe','instance:t','/position/y');if(typeof y!=='number'||Math.abs(y+3.55)>.035)throw Error('compound collision support');}
 if(ctx.tick>3&&ctx.tick<100){const a=ctx.readField('fixture:chain-a','instance:t','/position/y'),b=ctx.readField('fixture:chain-b','instance:t','/position/y');if(typeof a!=='number'||typeof b!=='number'||Math.abs(a-b-1)>.08)throw Error('chain length');}
 const hits=ctx.queryPhysicsSnapshot({kind:'ray',dimension:'${dimension}',origin:${JSON.stringify(axes.map((_,i)=>i===0?-2:i===1?-4:0))},direction:${JSON.stringify(axes.map((_,i)=>i===0?1:0))},distance:4,limit:16}).hits;
 if(!hits.some(h=>h.body==='fixture:compound'&&Math.abs(h.distance-1.15)<.0001))throw Error('compound query');
 if(ctx.tick===100)ctx.destroyPhysicsObject!('fixture:chain-b');
 if(ctx.tick>100){let rejected=false;try{ctx.isPhysicsJointConnected('joint:chain-b');}catch(e){rejected=true;}if(!rejected)throw Error('deleted joint retained');}
 const state=ctx.getState() as {save?:ReturnType<NonNullable<typeof ctx.requestSave>>;ack?:boolean}|null;const s=state??{};
 if(ctx.tick===60)s.save=ctx.requestSave!('compound-joints');
 if(s.save&&!s.ack){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');s.ack=true;}}
 if(ctx.tick===120){if(!s.ack)throw Error('save not acknowledged');ctx.requestLoad!('compound-joints');}
 ctx.setState(s);
}});`);
 return {dimension,physics,manifest,script:join(root,'scripts/physics.ts')};
}
