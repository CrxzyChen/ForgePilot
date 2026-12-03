import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fontFixture} from '../fonts/fixture.mjs';
export function fixture(root){
 const f=fontFixture(root),base=f.doc.nodes[0];
 const item=(id,text,y)=>({...structuredClone(base),id,text,kind:'button',text_style:{size:16,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:1}},offsets:[24,y,480,y+48]});
 const start=item('start','Start 开始',20),disabled=item('disabled','Disabled',150);disabled.enabled=false;
 const label={...structuredClone(base),id:'languages',text:'中文 العربية עברית',offsets:[24,80,650,140]};
 const list={...structuredClone(base),id:'list',kind:'panel',text:'',text_style:null,clip_children:true,fixed_list:{row_height:40},offsets:[24,230,500,350]};
 const rows=Array.from({length:10},(_,i)=>({...item('row-'+i,'List item '+i,0),parent:'list',anchors_max:[1,0],offsets:[0,0,0,0]}));
 f.doc.nodes=[start,label,disabled,list,...rows];f.catalog.documents[0].bindings=[start,...rows].map(n=>({node:n.id,action:'input:primary-action'}));
 writeFileSync(join(root,'ui/main.json'),JSON.stringify(f.doc));writeFileSync(join(root,'ui/catalog.json'),JSON.stringify(f.catalog));
 const path=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path));manifest.capabilities.features.push({id:'platform:accessibility',contract:1,fallback:'reject'});writeFileSync(path,JSON.stringify(manifest));return f;
}
