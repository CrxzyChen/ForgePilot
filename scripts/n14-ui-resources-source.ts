/** Source recipe used through the ordinary editor. It does not mutate a project. */
export function uiResourcesSource(manifest:any,scene:any,font:any):Record<string,string> {
  const next=structuredClone(manifest),world=structuredClone(scene);
  if(!world.objects.some((o:any)=>o.name==='Game HUD'))world.objects.push({id:'game:menu',name:'Game HUD',enabled:true,visible:true,parentId:null,order:1,components:[
    {id:'game:hud',type:'ui:state',enabled:true,data:{schemaVersion:'native-ui-state/1',text:'Collected 0',visible:true,enabled:true}},
  ]});
  const menu=world.objects.find((o:any)=>o.name==='Game HUD');
  const hud=menu.components.find((c:any)=>c.type==='ui:state');
  const stateKey={object:menu.id,component:hud.id};
  next.modules=[{id:'game:ui',source:'scripts/ui.ts'}];
  next.systems=[{id:'game:ui',module:'game:ui',export:'gameUi',object_namespace:null,writable:[stateKey]}];
  next.input_actions={'input:primary-action':'number'};
  next.ui={version:'native-ui-catalog/6',source:'ui/catalog.json'};
  const node=(id:string,kind:string,text:string,y:number)=>({id,parent:'panel',kind,anchors_min:[0,0],anchors_max:[1,0],offsets:[20,y,-20,y+70],visible:true,enabled:true,clip_children:false,text,
    text_style:kind==='panel'?null:{size:24,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:2}},image:null,fixed_list:null});
  const panel={...node('panel','panel','',0),parent:null,anchors_max:[1,1],offsets:[20,20,-20,-20]};
  const document={version:'native-ui-document/2',font:{face:font.id,missingFace:'reject',missingGlyph:'replacement'},nodes:[panel,
    node('caption','label','中文 English · office ffi á',20),node('bidi','label','abc العربية 123 עברית',100),
    {...node('collect','button','Collect / 收集',190),anchors_max:[0,0],offsets:[20,190,300,250]},
    node('hud','label','Collected 0',270)]};
  const catalog={version:'native-ui-catalog/6',entry:'ui:main',font,documents:[{id:'ui:main',source:'ui/main.json',bindings:[{node:'collect',action:'input:primary-action'}],stateBindings:[{node:'hud',key:stateKey,maxTextBytes:256}]}]};
  const files:Record<string,string>={};const put=(path:string,value:unknown)=>{files[path]=JSON.stringify(value,null,2)+'\n';};
  put(manifest.scene,world);put('scripts/runtime.json',next);put('ui/main.json',document);put('ui/catalog.json',catalog);
  put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'input:primary-action',bindings:[]}]});
  files['scripts/ui.ts']=`import {defineSystem} from '@aigame/sdk';
export const gameUi=defineSystem({onFixedUpdate(ctx){
 const state=(ctx.getState()??{coins:0}) as {coins:number};
 for(const event of ctx.inputEvents())if(event.action==='input:primary-action'&&Number(event.value)===1)state.coins++;
 ctx.writeField(${JSON.stringify(menu.id)},${JSON.stringify(hud.id)},'/text','Collected '+state.coins);ctx.setState(state);
}});\n`;
  return files;
}
