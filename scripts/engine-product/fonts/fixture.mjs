import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {composeProject} from '../../../studio/project/template-composer.ts';
export const texts=['中文 English','abc العربية 123 עברית','a\u0301 office ffi','שלום','office 中文\r\nالعربية שלום combining a\u0301','missing \u{10ffff}'];
export function fontFixture(root){
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N12 Project Fonts',namespace:'n12-fonts',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
 mkdirSync(join(root,'ui'));mkdirSync(join(root,'fonts'));
 const fonts=[['latin','fixtures/engine/text/notosans.ttf'],['arabic','fixtures/engine/text/notosansarabic.ttf'],['hebrew','fixtures/engine/text/notosanshebrew.ttf'],['cjk','third-party/ai-game-sans-sc/AIGameSansSC.ttf']].map(([id,path])=>{
  const bytes=readFileSync(path),target=`fonts/${id}.ttf`;copyFileSync(path,join(root,target));
  return {id:'font:'+id,path:target,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,index:0,variations:{wght:400}};
 });
 const font={version:'text-font-set/1',id:'fonts:main',fonts,fallback:fonts.map(f=>f.id),language:'und',direction:'auto',features:{}};
 const nodes=texts.map((text,i)=>({id:'text-'+i,parent:null,kind:'label',anchors_min:[0,0],anchors_max:[0,0],offsets:[24,24+i*100,650,115+i*100],visible:true,enabled:true,clip_children:false,text,text_style:{size:24,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:3}},image:null,fixed_list:null}));
 const doc={version:'native-ui-document/2',font:{face:font.id,missingFace:'reject',missingGlyph:'replacement'},nodes};
 const catalog={version:'native-ui-catalog/6',entry:'ui:main',font,documents:[{id:'ui:main',source:'ui/main.json',bindings:[],stateBindings:[]}]};
 writeFileSync(join(root,'ui/main.json'),JSON.stringify(doc));writeFileSync(join(root,'ui/catalog.json'),JSON.stringify(catalog));
 const manifestPath=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
 manifest.version='game-project/10';manifest.ui={version:catalog.version,source:'ui/catalog.json'};
 manifest.rendering={version:'native-scene-render/1'};
 const scenePath=join(root,manifest.scene),scene=JSON.parse(readFileSync(scenePath,'utf8'));
 scene.objects.push({id:'fixture:camera',name:'Camera',enabled:true,visible:true,parentId:null,order:0,components:[
  {id:'fixture:transform',type:'core:transform2d',enabled:true,data:{position:{x:0,y:0},rotation:0,scale:{x:1,y:1}}},
  {id:'fixture:camera',type:'render:camera2d',enabled:true,data:{zoom:1,primary:true,clearColor:'#102030'}},
 ]});writeFileSync(scenePath,JSON.stringify(scene));
 manifest.capabilities={version:'engine-capability-requirements/1',features:[{id:'server:text-project',contract:1,fallback:'reject'}]};
 writeFileSync(manifestPath,JSON.stringify(manifest));return {font,doc,catalog};
}
