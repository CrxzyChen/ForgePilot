import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const roots=['third-party/accesskit-windows','third-party/accesskit-atspi-common','third-party/accesskit-macos'];
const driver='crates/platform/drivers/src/accessibility.rs';
const compact=(s:string)=>s.replace(/\/\/[^\r\n]*/gu,'').replace(/\s+/gu,'');
export function validateAccessibleTextContract(get=read){
 const code=compact(get(driver));
 const entry=code.match(/fntext_entry\(value:&str\)->Node\{([^}]+)\}/u)?.[1];
 assert(entry,'accessible text constructor');
 assert(entry.includes('node.set_read_only();'),'accessible text is read-only');
 assert(entry.includes('node.add_action(Action::Focus);'),'accessible text retains focus');
 assert(!/node\.(?:unset_read_only|add_action\(Action::(?:SetValue|SetTextSelection))/u.test(entry),'accessible text cannot advertise writes');
 assert(code.includes('letmutnode=text_entry(&t.value);'),'ordinary text consumes the contract');
 const patches=[];
 for(const root of roots){
  const upstream=JSON.parse(get(root+'/UPSTREAM.json'));
  const patch=JSON.parse(get(root+'/LOCAL-PATCHES.json'));
  assert.equal(patch.version,'ca01-accesskit-read-only-patches/1');
  for(const[path,hash]of Object.entries(upstream.files)){
   let original=get(root+'/'+path);
   for(const edit of [...patch.edits].reverse())if(edit.path===path){
    assert.equal(original.split(edit.addition).length-1,edit.count,root+'/'+path+' missing native admission');
    original=original.split(edit.addition).join('');
   }
   assert.equal(sha(original),hash,root+'/'+path+' changed outside the recorded additions');
  }
  for(const[path,hash]of Object.entries(patch.newFiles??{}))assert.equal(sha(get(root+'/'+path)),hash,root+'/'+path+' regression source');
  const name=upstream.crate;
  assert(get('Cargo.toml').includes(`${name} = { path = "${root}" }`),'native adapter patch is selected');
  patches.push({crate:name,version:upstream.version,edits:patch.edits.length,upstreamFiles:Object.keys(upstream.files).length});
 }
 return {contract:'read and focus only; ordinary keyboard/IME edits retain their owner',patches,externalMacAX:'NOT_RUN'};
}
export function accessibleTextControls(){
 const rows:string[]=[];
 for(const[name,change]of [
  ['read-only',(s:string)=>s.replace('node.set_read_only();','')],
  ['ordinary-consumer',(s:string)=>s.replace('let mut node=text_entry(&t.value);','let mut node=Node::new(Role::TextInput);')],
  ['write-advertisement',(s:string)=>s.replace('node.set_read_only();','node.set_read_only();node.add_action(Action::SetValue);')],
  ['selection-advertisement',(s:string)=>s.replace('node.set_read_only();','node.set_read_only();node.add_action(Action::SetTextSelection);')],
 ] as const){assert.throws(()=>validateAccessibleTextContract(p=>p===driver?change(read(p)):read(p)));rows.push('accessible-text-'+name);}
 for(const root of roots){
  const patch=JSON.parse(read(root+'/LOCAL-PATCHES.json'));
  for(const [index,edit]of patch.edits.entries())if(!edit.path.startsWith('src/tests/')){
   const p=root+'/'+edit.path;
   assert.throws(()=>validateAccessibleTextContract(f=>f===p?read(f).split(edit.addition).join(''):read(f)));
   rows.push('accessible-text-native-admission-'+root+'-'+index);
  }
  const name=JSON.parse(read(root+'/UPSTREAM.json')).crate;
  const declaration=`${name} = { path = "${root}" }`;
  assert.throws(()=>validateAccessibleTextContract(p=>p==='Cargo.toml'?read(p).replace(declaration,''):read(p)));
  rows.push('accessible-text-patch-selection-'+name);
 }
 return rows;
}
