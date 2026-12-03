import assert from 'node:assert/strict';
import test from 'node:test';
import {addUiNode,copyUiSubtree,deleteUiSubtree,moveUiNode,uiDraftText,uiListLocks,type UiAuthoringDocument} from './native-ui-authoring-edits.ts';

const fixture=()=>{
  let doc:UiAuthoringDocument={version:'native-ui-document/2',font:{face:'font:noto-sans-sc'},nodes:[]};
  doc=addUiNode(doc,'panel','panel',null);
  doc=addUiNode(doc,'button','button','panel');
  doc=addUiNode(doc,'label','label','button');
  doc.nodes[0]!.style='frame';return doc;
};
void test('subtree copy preserves styles, parent topology and immutable source with unique IDs',()=>{
  const doc=fixture(),before=JSON.stringify(doc),copied=copyUiSubtree(doc,'panel');
  assert.equal(JSON.stringify(doc),before);assert.equal(copied.selected,'panel-copy');
  assert.deepEqual(copied.document.nodes.slice(3).map(n=>[n.id,n.parent]),[['panel-copy',null],['button-copy','panel-copy'],['label-copy','button-copy']]);
  assert.equal(copied.document.nodes[3]!.style,'frame');
  assert.deepEqual(copied.document.nodes[3]!.offsets,doc.nodes[0]!.offsets.map(v=>v+12));
  assert.deepEqual(copied.document.nodes[4]!.offsets,doc.nodes[1]!.offsets);
  assert.equal(copyUiSubtree(copied.document,'panel').selected,'panel-copy-2');
});
void test('deletion rejects references anywhere in subtree and preserves unrelated nodes',()=>{
  const doc=addUiNode(fixture(),'outside','label',null);
  assert.throws(()=>deleteUiSubtree(doc,'panel',['label']),/绑定引用/u);
  const next=deleteUiSubtree(doc,'panel',[]);assert.deepEqual(next.nodes.map(n=>n.id),['outside']);
  assert.equal(doc.nodes.length,4);
});
void test('movement translates four offsets without changing anchors, parent, styles or children',()=>{
  const doc=fixture();doc.nodes[0]!.anchors_max=[1,1];
  const next=moveUiNode(doc,'panel',23,-15);
  assert.deepEqual(next.nodes[0]!.offsets,[39,1,359,181]);
  assert.deepEqual(next.nodes[0]!.anchors_max,[1,1]);
  assert.deepEqual(next.nodes.slice(1),doc.nodes.slice(1));
  assert.throws(()=>moveUiNode(doc,'panel',Infinity,0),/位移无效/u);
  assert.throws(()=>moveUiNode(doc,'panel',1e9,0),/容量/u);
});
void test('virtual-list ownership locks nested source operations',()=>{
  const doc=fixture();doc.nodes[0]!.fixed_list={row_height:32};
  assert.deepEqual([...uiListLocks(doc)],['panel','button','label']);
  assert.throws(()=>moveUiNode(doc,'label',1,0),/列表/u);
  assert.throws(()=>copyUiSubtree(doc,'button'),/列表/u);
  assert.throws(()=>deleteUiSubtree(doc,'panel',[]),/列表/u);
  assert.throws(()=>addUiNode(doc,'new','label','label'),/列表/u);
});
void test('IDs and node/source budgets are checked before draft delivery',()=>{
  const doc=fixture();assert.throws(()=>addUiNode(doc,'button','label',null),/唯一/u);
  assert.throws(()=>addUiNode(doc,'bad\nnode','label',null),/唯一/u);
  const full={...doc,nodes:Array.from({length:4096},(_,i)=>({...doc.nodes[0]!,id:'n'+i,parent:null}))};
  assert.throws(()=>addUiNode(full,'overflow','label',null),/4096/u);
  assert.throws(()=>copyUiSubtree(full,'n0'),/4096/u);
  assert.throws(()=>uiDraftText({...doc,padding:'x'.repeat(4194304)}),/4 MiB/u);
});
