import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {composeProject} from '../../../studio/project/template-composer.ts';
/** Source-authored neutral physical bones and tetrahedral nodal elastic body. */
export function assemblyFixture(root){
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N13 Physical Assemblies',namespace:'n13-assemblies',engineVersion:'0.4.0-preview.1',preset:'empty-3d'});
 const put=(path,v)=>writeFileSync(join(root,path),JSON.stringify(v,null,2)),vec=a=>({x:a[0],y:a[1],z:a[2]});
 const component=(id,type,data)=>({id:'instance:'+id,type,enabled:true,data});
 const defaults=path=>Object.fromEntries(JSON.parse(readFileSync(resolve(path),'utf8')).fields.map(f=>[f.name,f.default]));
 const material=defaults('schemas/native-material-component.json'),cameraDefaults=defaults('schemas/native-camera3d-component.json');
 const object=(name,p,scale=[1,1,1])=>({id:'fixture:'+name,name,parentId:null,enabled:true,visible:true,locked:false,order:0,components:[component('t','core:transform3d',{position:vec(p),rotation:vec([0,0,0]),scale:vec(scale)})]});
 const bonePositions=[[-2,3,0],[-2,3.9,0],[-2,4.7,0],[-2.7,3.9,0],[-1.3,3.9,0],[-2.35,2.2,0],[-1.65,2.2,0]];
 const nodePositions=[[2,3,0],[3,3,0],[2,4,0],[2,3,1]];
 const makeBody=(name,p,dynamic,scale=[.4,.4,.4],color='#49cddd',sphere=true)=>{
  const o=object(name,p,scale);o.components.push(component('collider','physics:collider3d',{shape:sphere?'sphere':'box',size:vec([1,1,1]),offset:vec([0,0,0]),isTrigger:false,layer:'default'}));
  if(dynamic)o.components.push(component('rigid','physics:rigidbody3d',{bodyType:'dynamic',velocity:vec([0,0,0]),gravityScale:1,mass:1,linearDamping:.25}));
  o.components.push(component('mesh','render:mesh3d',{primitive:'cube',mesh:'',material:''}),component('material','render:material',{...material,color}));return o;
 };
 const bones=bonePositions.map((p,i)=>makeBody('bone-'+i,p,true));
 const nodes=nodePositions.map((p,i)=>makeBody('node-'+i,p,i!==0,[.3,.3,.3],i?'#edbf71':'#e46d78'));
 const floor=makeBody('floor',[0,-.3,0],false,[14,.6,8],'#3d5263',false);
 const camera=object('camera',[0,3,16]);camera.components.push(component('camera','render:camera3d',{...cameraDefaults,fieldOfView:50,clearColor:'#102030'}));
 const frame=p=>({position:p,rotation:[0,0,0,1]});
 const joints=[];
 for(const [a,b]of [[0,1],[1,2],[1,3],[1,4],[0,5],[0,6]]){
  const delta=bonePositions[b].map((v,i)=>(v-bonePositions[a][i])/2);
  joints.push({id:`joint:bone-${a}-${b}`,body1:bones[a].id,body2:bones[b].id,frame1:frame(delta),frame2:frame(delta.map(v=>-v)),kind:{type:'spherical'},contacts_enabled:false});
 }
 const boneJoints=joints.map(j=>j.id);
 for(let a=0;a<4;a++)for(let b=a+1;b<4;b++)joints.push({id:`joint:spring-${a}-${b}`,body1:nodes[a].id,body2:nodes[b].id,frame1:frame([0,0,0]),frame2:frame([0,0,0]),kind:{type:'spring',length:Math.hypot(...nodePositions[a].map((v,i)=>v-nodePositions[b][i])),stiffness:120,damping:6},contacts_enabled:false});
 const physics={version:'native-scene-physics/4',dimension:'3d',gravity:[0,-9.81,0],capacity:32,layers:[{name:'default',collidesWith:['default'],restitution:0}],compounds:[],joints,assemblies:[
  {id:'ragdoll:actor',kind:'ragdoll',bodies:bones.map(b=>b.id),joints:boneJoints,initial_mode:'driven'},
  {id:'soft:tetrahedron',kind:'soft_lattice',bodies:nodes.map(b=>b.id),joints:joints.slice(boneJoints.length).map(j=>j.id),initial_mode:'simulated'},
 ]};
 const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8')),bodies=[...bones,...nodes,floor];
 Object.assign(manifest,{version:'game-project/9',physics,persistence:'native-persistence-mailbox/2',rendering:{version:'native-scene-render/1'},prefabs:[],modules:[{id:'fixture:module',source:'scripts/assemblies.ts'}],systems:[{id:'fixture:system',module:'fixture:module',export:'run',writable:bodies.map(o=>({object:o.id,component:'instance:t'})),object_namespace:'fixture'}],capabilities:{version:'engine-capability-requirements/1',features:[{id:'server:physics-assemblies',contract:1,fallback:'reject'}]}});
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...bodies.flatMap(o=>o.components.map(c=>c.type))])];put('scripts/runtime.json',manifest);
 put(manifest.scene,{schemaVersion:'2.0.0-alpha.1',id:'fixture:scene',name:'Physical bones and elastic nodes',space:'3d',objects:[...bodies,camera]});
 const poses=bones.map((b,i)=>({body:b.id,position:bonePositions[i].map((v,j)=>v+(j===1?.5:0)),rotation:[0,0,0,1]}));
 writeFileSync(join(root,'scripts/assemblies.ts'),`import {defineSystem, type GamePhysicsAssemblyPose} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.commandPhysicsAssemblies||!ctx.getPhysicsAssemblyMode||!ctx.destroyPhysicsAssembly)throw Error('assembly SDK missing');
 const send=(mode:'driven'|'simulated')=>ctx.commandPhysicsAssemblies!({version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'mode',assembly:'ragdoll:actor',mode}]});
 const expected=ctx.tick<=20||ctx.tick>=91?'driven':'simulated';if(ctx.getPhysicsAssemblyMode('ragdoll:actor')!==expected)throw Error('mode visibility');
 const y=ctx.readField('fixture:bone-0','instance:t','/position/y');if(typeof y!=='number'||!Number.isFinite(y)||y<.12)throw Error('ragdoll floor penetration');
 if(ctx.tick===10)ctx.commandPhysicsAssemblies({version:'physics-assemblies/1',dimension:'3d',commands:[{kind:'drive',assembly:'ragdoll:actor',poses:${JSON.stringify(poses)} as GamePhysicsAssemblyPose[]}]});
 if(ctx.tick>10&&ctx.tick<=20&&Math.abs(y-3.5)>.00001)throw Error('driven pose drift');
 if(ctx.tick===20)send('simulated');if(ctx.tick===90)send('driven');
 if(ctx.tick===40)ctx.commandPhysics!({dimension:'3d',commands:[{kind:'impulse',body:'fixture:node-1',value:[3,1,0]}]});
 if(ctx.tick>45&&ctx.tick<100){const pin=ctx.readField('fixture:node-0','instance:t','/position/y'),x=ctx.readField('fixture:node-1','instance:t','/position/x');if(pin!==3||typeof x!=='number'||Math.abs(x-3)<.00001||Math.abs(x-3)>3)throw Error('soft response/pin');}
 if(ctx.tick===100)ctx.destroyPhysicsAssembly('soft:tetrahedron');
 if(ctx.tick>100){let rejected=false;try{ctx.getPhysicsAssemblyMode('soft:tetrahedron');}catch(e){rejected=true;}if(!rejected)throw Error('retained group');}
 const s=(ctx.getState() as {save?:ReturnType<NonNullable<typeof ctx.requestSave>>;ack?:boolean;held?:number}|null)??{};
 if(ctx.tick===91)s.held=y;if(ctx.tick>91&&Math.abs(y-s.held!)>.00001)throw Error('reacquired drift');
 if(ctx.tick===60)s.save=ctx.requestSave!('advanced-physics');
 if(s.save&&!s.ack){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');s.ack=true;}}
 if(ctx.tick===120){if(!s.ack)throw Error('save not acknowledged');ctx.requestLoad!('advanced-physics');}
 ctx.setState(s);
}});`);
 return {dimension:'3d',physics,manifest,script:join(root,'scripts/assemblies.ts')};
}
