import {readFileSync} from 'node:fs';
import {join} from 'node:path';
/** A chapter of eight playable rooms, static markers and reusable UI layouts.
 * Always made through the existing semantic commands; no final scene fixture. */
export function authoringCapacityWorkload(root,{markers=14,layouts=14}={}){
 const scene=JSON.parse(readFileSync(join(root,'project.aigame.json'))).entry.scene;
 const operations=[];
 for(let i=1;i<=markers;i++){
  const id=`chapter:marker${i}`;
  operations.push({command:'scene.object.create',input:{scene,id,name:`Chapter marker ${i}`}},
   {command:'scene.component.add',input:{scene,objectId:id,type:'render:mesh3d',data:{primitive:'cube',mesh:'',material:''}}},
   {command:'scene.transform.move',input:{scene,objectId:id,delta:{x:(i%7-3)*3,y:0,z:-6-Math.floor(i/7)*3}}});
 }
 for(let i=1;i<=8;i++)operations.push({command:'scene.duplicate',input:{scene,path:`scenes/chapter-${i}.game.json`,name:`Chapter room ${i}`,runtime:{version:'native-scene-source/1',sceneId:`chapter:room${i}`,manifest:`scripts/chapter-${i}.json`}}});
 const ui=readFileSync(join(root,'ui/main.json'),'utf8');
 for(let i=1;i<=layouts;i++)operations.push({command:'project.file.create',input:{path:`ui/chapter-panel-${i}.json`,content:ui}});
 return {summary:'Build one eight-room chapter with character resources, scenery and reusable UI panels',operations};
}
