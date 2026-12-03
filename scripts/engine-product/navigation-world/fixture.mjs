import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {navigationFixture} from '../navigation/fixture.mjs';
export function regionalFixture(root){
 navigationFixture(root,3);
 const put=(path,value)=>writeFileSync(join(root,path),JSON.stringify(value,null,2));
 const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'))),scene=JSON.parse(readFileSync(join(root,manifest.scene)));
 scene.objects=scene.objects.filter(o=>!['fixture:b','fixture:wall'].includes(o.id));
 const actor=scene.objects.find(o=>o.id==='fixture:a');actor.components[0].data.position.x=0;
 const ground=scene.objects.find(o=>o.id==='fixture:ground');ground.components.find(c=>c.type==='physics:collider3d').data.size={x:2000,y:.5,z:12};
 const n=96,navigation={version:'native-navigation/4',id:'nav:graph',config:{radius:.3,height:1.8,cell_size:.15,cell_height:.1,climb:.2,slope_degrees:45},agents:[{id:'agent:a',body:'fixture:a',anchor_offset:[0,-.66,0],speed:100,arrival_distance:.15}],regions:{version:'native-navigation-regions/2',max_resident:1,regions:Array.from({length:n},(_,i)=>({id:`region:${String(i).padStart(3,'0')}`,geometry:{vertices:[[i*10-2,0,-3],[i*10-2,0,3],[i*10+10,0,-3],[i*10+10,0,3]],triangles:[[0,1,2],[2,1,3]]}})),portals:Array.from({length:n-1},(_,i)=>({id:`portal:${String(i).padStart(3,'0')}`,regions:[`region:${String(i).padStart(3,'0')}`,`region:${String(i+1).padStart(3,'0')}`],position:[i*10+9,.1,0]}))}};
 manifest.navigation={version:'native-scene-navigation/3',source:'navigation/main.json'};
 manifest.systems[0].writable=['fixture:a','fixture:camera'].map(object=>({object,component:'instance:t'}));
 manifest.capabilities.features=[{id:'server:navigation-region-graph',contract:1,fallback:'reject'}];
 put('scripts/runtime.json',manifest);put(manifest.scene,scene);put('navigation/main.json',navigation);
 const script=join(root,'scripts/navigation.ts');writeFileSync(script,`import {defineSystem,type GameNavigationRegionChanges} from '@aigame/sdk';
 export const run=defineSystem({onFixedUpdate(ctx){
  if(!ctx.updateNavigationRegions||!ctx.readNavigationRegions||!ctx.navigate||!ctx.readNavigation)throw Error('regional SDK absent');
  const r=ctx.readNavigationRegions(),send=(changes:GameNavigationRegionChanges['changes'])=>ctx.updateNavigationRegions!({version:'navigation-region-update/1',expectedRevision:r.revision,changes});
  if(r.regions!==96||r.maxResident!==1||r.resident>1)throw Error('residency budget');
  const x=ctx.readField('fixture:a','instance:t','/position/x') as number;
  ctx.writeField('fixture:camera','instance:t','/position/x',x);
  if(ctx.tick===0)ctx.navigate({agent:'agent:a',target:[958,.1,0]});
  if(ctx.tick===2){send([{op:'move_portal',id:'portal:003',position:[39,.1,1]}]);if(ctx.readNavigationRegions().revision!==r.revision)throw Error('premature commit');}
  if(ctx.tick===4)send([{op:'availability',id:'region:003',available:false}]);
  if(ctx.tick===5){if(ctx.readNavigation('agent:a')?.error!=='NAV_ROUTE_UNAVAILABLE')throw Error('unavailable');send([{op:'availability',id:'region:003',available:true}]);}
  if(ctx.tick===8)ctx.cancelNavigation!('agent:a');
  if(ctx.tick===9){if(ctx.readNavigation('agent:a')?.status!=='cancelled')throw Error('cancel');ctx.navigate({agent:'agent:a',target:[958,.1,0]});}
  const state=ctx.getState() as {save?:ReturnType<NonNullable<typeof ctx.requestSave>>;ack?:boolean}|null,s=state??{};
  if(ctx.tick===2500){if(ctx.readNavigation('agent:a')?.following!=='Arrived'||Math.abs(x-958)>.15)throw Error('physical arrival '+x+' '+JSON.stringify(ctx.readNavigation('agent:a')));s.save=ctx.requestSave!('navigation');}
  if(s.save&&!s.ack){const result=ctx.takePersistenceResult!(s.save);if(result){if(result.outcome.status!=='saved')throw Error('save failed');s.ack=true;}}
  if(ctx.tick===2530)send([{op:'remove_portal',id:'portal:003'}]);
  if(ctx.tick===2531){if(r.links!==94)throw Error('link not removed');ctx.navigate({agent:'agent:a',target:[0,.1,0]});}
  if(ctx.tick===2532){if(ctx.readNavigation('agent:a')?.error!=='NAV_ROUTE_UNAVAILABLE')throw Error('deleted link reachable');ctx.cancelNavigation!('agent:a');}
  if(ctx.tick===2600){if(!s.ack)throw Error('save not acknowledged');ctx.requestLoad!('navigation');}
  ctx.setState(s);
 }});`);
 return {script,navigation,manifest};
}
