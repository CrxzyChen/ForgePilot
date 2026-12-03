import type {PhysicsAssembly} from '../contracts/physics-assemblies.ts';
import type {PhysicsJoint} from '../contracts/physics-constraints.ts';
import type {Body} from '../contracts/compiled-project.ts';
import {ProjectError} from '../contracts/project.ts';
function fail():never{throw new ProjectError('NATIVE_PHYSICS_ASSEMBLY_INVALID','Expected bounded, exclusive, connected 3D assembly definitions.');}
function id(v:unknown):string{if(typeof v!=='string'||v.length>128||!v.includes(':')||!v.split(':')[0]||!v.slice(v.indexOf(':')+1)||!/^[A-Za-z0-9_:./-]+$/u.test(v))fail();return v;}
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
function ids(v:unknown,min:number,max:number):string[]{if(!Array.isArray(v)||v.length<min||v.length>max)fail();const result=v.map(id);if(new Set(result).size!==result.length)fail();return result.sort(order);}
/** Syntax selection is usable by discovery; full scene closure is checked below. */
export function physicsAssemblies(v:unknown):PhysicsAssembly[]{
  if(!Array.isArray(v)||v.length>16)fail();
  const result=v.map((x):PhysicsAssembly=>{
    if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['id','kind','bodies','joints','initial_mode'].includes(k)))fail();
    if(!['ragdoll','soft_lattice'].includes(x.kind)||!['driven','simulated'].includes(x.initial_mode))fail();
    const soft=x.kind==='soft_lattice';
    if(soft&&x.initial_mode!=='simulated')fail();
    return {id:id(x.id),kind:x.kind,initial_mode:x.initial_mode,bodies:ids(x.bodies,soft?4:2,soft?64:32),joints:ids(x.joints,1,soft?256:31)};
  });
  if(new Set(result.map(x=>x.id)).size!==result.length||result.reduce((n,x)=>n+x.bodies.length,0)>512||result.reduce((n,x)=>n+x.joints.length,0)>1024)fail();
  return result.sort((a,b)=>order(a.id,b.id));
}
export function validatePhysicsAssemblies(definitions:PhysicsAssembly[],bodies:Body[],joints:PhysicsJoint[]):void{
  const byBody=new Map(bodies.map(x=>[x.id,x])),byJoint=new Map(joints.map(x=>[x.id,x]));
  const ownedBodies=new Set<string>(),ownedJoints=new Set<string>();
  for(const d of definitions){
    const soft=d.kind==='soft_lattice',members=new Set(d.bodies),edges=new Set(d.joints);
    let dynamic=false;
    for(const id of members){
      const b=byBody.get(id);
      if(!b||ownedBodies.has(id)||b.sensor||(!soft&&b.motion!=='dynamic')||(soft&&(b.shape.kind!=='ball'||b.collider?.offset.some(v=>v!==0)||!['fixed','dynamic'].includes(b.motion))))fail();
      ownedBodies.add(id);dynamic ||= b.motion==='dynamic';
    }
    if(!dynamic||(!soft&&edges.size!==members.size-1))fail();
    const graph=new Map<string,Set<string>>(),pairs=new Set<string>();
    for(const id of edges){
      const j=byJoint.get(id);
      if(!j||ownedJoints.has(id)||!members.has(j.body1)||!members.has(j.body2))fail();
      const pair=[j.body1,j.body2].sort(order).join('\0');if(pairs.has(pair))fail();pairs.add(pair);ownedJoints.add(id);
      if(soft){if(j.kind.type!=='spring'||j.contacts_enabled||[j.frame1,j.frame2].some(f=>f.position.some(v=>v!==0)||f.rotation.some((v,i)=>v!==(i===3?1:0))))fail();}
      else if(!['fixed','hinge','spherical'].includes(j.kind.type))fail();
      for(const [a,b]of [[j.body1,j.body2],[j.body2,j.body1]]){if(!graph.has(a!))graph.set(a!,new Set());graph.get(a!)!.add(b!);}
    }
    const reached=new Set<string>(),pending=[d.bodies[0]!];
    while(pending.length){const id=pending.pop()!;if(reached.has(id))continue;reached.add(id);pending.push(...(graph.get(id)??[]));}
    if(reached.size!==members.size||joints.some(j=>(members.has(j.body1)||members.has(j.body2))&&!edges.has(j.id)))fail();
  }
}
