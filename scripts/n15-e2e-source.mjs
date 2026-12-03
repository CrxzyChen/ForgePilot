import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

/** Iterate the already authored campaign without inventing another game or IDs. */
export function campaignIteration(root){
 const text=p=>readFileSync(join(root,p),'utf8'),read=p=>JSON.parse(text(p));
 const scene=read('project.aigame.json').entry.scene;
 const markers=read(scene).objects.filter(o=>/^chapter:marker\d+$/u.test(o.id)).slice(0,11);
 assert.equal(markers.length,11);const operations=[];
 for(const marker of markers)for(const delta of [{x:.1,y:0,z:0},{x:0,y:0,z:.1},{x:-.05,y:0,z:0}])
  operations.push({command:'scene.transform.move',input:{scene,objectId:marker.id,delta}});
 const write=(path,value)=>operations.push({command:'project.file.write',input:{path,content:JSON.stringify(value,null,2)+'\n',baseHash:createHash('sha256').update(text(path)).digest('hex')}});
 for(let i=1;i<=8;i++){
  const path=`scenes/chapter-${i}.game.json`,s=read(path);s.name=`Delivery chapter ${i}`;write(path,s);
  const manifest=`scripts/chapter-${i}.json`,m=read(manifest);assert(Number.isSafeInteger(m.seed));m.seed+=1;write(manifest,m);
 }
 for(let i=1;i<=14;i++){
  const path=`ui/chapter-panel-${i}.json`,ui=read(path),label=ui.nodes.find(n=>n.kind==='label');assert(label);label.text=`Chapter panel ${i}`;write(path,ui);
 }
 const prefab=read('prefabs/wave.prefab.json');prefab.name='Campaign dynamic parent and child';write('prefabs/wave.prefab.json',prefab);
 assert.equal(operations.length,64);
 return{summary:'Iterate the playable eight-room campaign, reusable UI and dynamic prefab in one reviewed transaction',operations};
}
