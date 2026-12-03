import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nativeUiStyles} from '../resource-validation/native-ui-styles.ts';
import {prepareNativeUiLayoutSourceV2} from './native-ui-prepared-source-v2.ts';
import {copyNativeUiNodeV2,sameNativeUiStyle} from '../resource-validation/native-ui-publication-v2.ts';
const colors={background:[.02,.04,.08,1],text:[.8,.7,.5,1],border:[.2,.1,.05,1]};
const rule={normal:colors,border_width:1,padding:[2,8,2,8]};
const sheet={version:'native-ui-styles/1',rules:{'ui:primary':rule}};
const node={id:'button',kind:'button',text:'交易',text_style:{size:16,align:'left'},image:null};
await test('native shared styles bind source descriptors and reject invalid rules/references',()=>{
  const document={version:'native-ui-document/2',styles:sheet,nodes:[{...node,style:'ui:primary'}]};
  const prepare=(d:unknown)=>{const text=JSON.stringify(d);return prepareNativeUiLayoutSourceV2(text,createHash('sha256').update(text).digest('hex'));};
  const p=prepare(document);assert.equal(p.nodes[0]!.style!.border_width,1);assert.deepEqual(p.nodes[0]!.style!.padding,[2,8,2,8]);
  for(const styles of [{...sheet,version:'native-ui-styles/2'},{...sheet,extra:1},{...sheet,rules:{'ui:primary':{...rule,border_width:9}}},{...sheet,rules:{'ui:primary':{...rule,padding:[0,-1,0,0]}}},{...sheet,rules:{'ui:primary':{...rule,normal:{...colors,text:[1,1,1,2]}}}}])assert.throws(()=>nativeUiStyles({styles}));
  assert.throws(()=>prepare({...document,nodes:[{...node,style:'ui:unknown'}]}));
  const tooMany={version:sheet.version,rules:Object.fromEntries(Array.from({length:129},(_,i)=>['ui:rule-'+i,rule]))};assert.throws(()=>nativeUiStyles({styles:tooMany}));
});
await test('published style values are copied, bounded, and compared against source identity',()=>{
  const style=nativeUiStyles({styles:sheet}).get('ui:primary')!;
  const value={...node,bounds:{x:0,y:0,width:200,height:40},clipped:{x:0,y:0,width:200,height:40},visible:true,enabled:true,style};
  const copy=copyNativeUiNodeV2(value);assert(sameNativeUiStyle(style,copy.style));assert(Object.isFrozen(copy.style!.normal.text));
  assert(!sameNativeUiStyle(style,{...style,border_width:2}));assert(!sameNativeUiStyle(style,undefined));
  assert.throws(()=>copyNativeUiNodeV2({...value,style:{...style,extra:1}}));
  const legacy={...value};delete (legacy as {style?:unknown}).style;assert.equal(copyNativeUiNodeV2(legacy).style,undefined);
});
