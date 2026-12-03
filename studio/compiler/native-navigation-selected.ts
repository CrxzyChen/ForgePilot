import { Ajv2020 } from 'ajv/dist/2020.js';
import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import schema from '../../schemas/native-navigation-selected-source.schema.json' with {type:'json'};
import type { NativeCompiledPhysics,NativeNavigationSource,NativeNavigationMap2d } from '../contracts/compiled-project.ts';
import { ProjectError } from '../contracts/project.ts';
const validate=deferredSchemaValidator(()=>new Ajv2020({allErrors:true,strict:true}).compile(schema));
function fail(detail:string):never{throw new ProjectError('NATIVE_NAVIGATION_SELECTED',detail);}
function validateMap(map:NativeNavigationMap2d){
  const rings=map.polygons.flatMap(p=>[p.outer,...p.holes]);
  if(rings.reduce((sum,r)=>sum+r.length,0)>128)fail('Map2d vertex budget is 128.');
  if(new Set(map.polygons.map(p=>p.id)).size!==map.polygons.length)fail('Duplicate map polygon.');
  const cross=(a:number[],b:number[],c:number[])=>(b[0]!-a[0]!)*(c[1]!-a[1]!)-(b[1]!-a[1]!)*(c[0]!-a[0]!);
  const edges=(r:number[][])=>r.map((a,i)=>[a,r[(i+1)%r.length]!] as const);
  const sign=(v:number)=>Math.abs(v)<1e-10?0:Math.sign(v);
  const on=(p:number[],a:number[],b:number[])=>[0,1].every(i=>p[i]!>=Math.min(a[i]!,b[i]!)&&p[i]!<=Math.max(a[i]!,b[i]!));
  const touches=(a:number[],b:number[],c:number[],d:number[])=>{const [ac,ad,ca,cb]=[cross(a,b,c),cross(a,b,d),cross(c,d,a),cross(c,d,b)].map(sign);return ac!*ad!<0&&ca!*cb!<0||ac===0&&on(c,a,b)||ad===0&&on(d,a,b)||ca===0&&on(a,c,d)||cb===0&&on(b,c,d);};
  const inside=(p:number[],r:number[][])=>{let yes=false;for(const[a,b]of edges(r))if((a[1]!>p[1]!)!==(b[1]!>p[1]!)&&p[0]!<(b[0]!-a[0]!)*(p[1]!-a[1]!)/(b[1]!-a[1]!)+a[0]!)yes=!yes;return yes;};
  for(const r of rings){const e=edges(r);if(r.some((a,i)=>Math.abs(cross(a,r[(i+1)%r.length]!,r[(i+2)%r.length]!))<1e-10))fail('Degenerate ring.');for(let i=0;i<e.length;i++)for(let j=i+1;j<e.length;j++)if(j!==i+1&&!(i===0&&j===e.length-1)&&touches(...e[i]!,...e[j]!))fail('Self-intersecting ring.');}
  for(let i=0;i<rings.length;i++)for(let j=i+1;j<rings.length;j++)if(edges(rings[i]!).some(a=>edges(rings[j]!).some(b=>touches(...a,...b))))fail('Touching or intersecting contours.');
  for(const p of map.polygons)for(const h of p.holes)if(!inside(h[0]!,p.outer)||p.holes.some(other=>other!==h&&inside(h[0]!,other)))fail('Holes must be strictly interior and disjoint.');
  for(let i=0;i<map.polygons.length;i++)for(const q of map.polygons.slice(i+1)){const p=map.polygons[i]!;if(inside(p.outer[0]!,q.outer)||inside(q.outer[0]!,p.outer))fail('Overlapping/nested polygon layers are unsupported.');}
}
export function compileSelectedNavigation(value:unknown,physics:NativeCompiledPhysics['physics']|undefined,systems:readonly string[],projectVersion:unknown,legacy:(value:unknown,physics?:NativeCompiledPhysics['physics'],systems?:readonly string[],projectVersion?:unknown)=>NativeNavigationSource):NativeNavigationSource{
  if(!validate.validate(value))fail(JSON.stringify(validate.validate.errors));
  const source=value as Extract<NativeNavigationSource,{version:'native-navigation/3'}>;
  if(!['game-project/7','game-project/8','game-project/9','game-project/10'].includes(String(projectVersion))||physics?.world.dimension!==source.dimension)fail('Explicit supported manifest and matching Physics dimension required.');
  const c=source.config;
  if(c.radius<c.cell_size||c.height<3*c.cell_height||c.climb>c.height||source.avoidance&&source.avoidance.distance<2*c.radius)fail('Inconsistent navigation dimensions.');
  if(source.obstacle_writers?.some(id=>!systems.includes(id)))fail('Unknown obstacle writer.');
  const n=source.dimension==='2d'?2:3;if(source.agents.some(a=>a.anchor_offset.length!==n))fail('Anchor coordinates must match selected dimension.');
  if(source.dimension==='3d'){
    const {dimension:_,map2d:__,avoidance:___,...base}=source;
    legacy({...base,version:source.regions?'native-navigation/2':'native-navigation/1',agents:source.agents.map(({layers:_,...a})=>a)},physics,systems,projectVersion);
  }else{
    validateMap(source.map2d!);const ids=new Set<string>(),bodies=new Set<string>();
    for(const a of source.agents){const b=physics!.world.bodies.find(b=>b.id===a.body);if(ids.has(a.id)||bodies.has(a.body)||!b||b.motion!=='kinematic'||b.sensor||b.shape.kind!=='ball'||b.collider.offset.some(v=>v!==0)||c.radius<b.shape.radius)fail('2D agent requires a unique centered kinematic circle fitting navigation radius.');ids.add(a.id);bodies.add(a.body);}
  }
  return source;
}
