"""One-shot ownership extraction; preserves existing load/scene admission checks."""
from pathlib import Path
p=Path(__file__).resolve().parents[2]/'crates/player/src'
save=p/'native_player_save.rs'
s=save.read_text(encoding='utf-8')
start=s.index('        let request =\n',s.index('    pub(super) fn load_with_origin('))
decode_end=s.index('        candidate.scene_catalog =',start)
decode=s[start:decode_end]
decode=decode.replace('self.tick()', 'self.tick').replace('super::source_index','source_index').replace('super::scenes','scenes')
decode=decode.replace('return Ok(receipt);','return Ok(PreparedReplacement::Receipt(receipt));')
decode=decode.replace('let mut candidate = if version == 4 {','let checkpoint = if version == 4 {')
decode=decode.replace('''            Self::open_saved(
                target_program,
                target_scene,
                Some(super::SavedExecution::Physics(saved)),
            )?''','''            SavedExecution::Physics(saved)''')
decode=decode.replace('            Self::open_checkpoint(target_program, target_scene, Some(checkpoint))?','            SavedExecution::Components(checkpoint)')
tail=s[decode_end:s.index('\n    }\n}',decode_end)]
# Shared atomic installation remains on the simulation owner.
tail=tail.replace('candidate.scene_catalog = self.scene_catalog.clone();','candidate.scene_catalog = source.scene_catalog.clone();').replace('candidate.source_index = self.source_index.clone();','candidate.source_index = source.source_index.clone();')
tail=tail.replace('candidate.source_revision = target_revision;','candidate.source_revision = revision;').replace('candidate.source_scene_key = scene_key;','candidate.source_scene_key = key;')
tail=tail.replace('Some(r.id.as_str()) != sdk_request','Some(r.id.as_str()) != sdk_request')
tail=tail.replace('        if !cancelled.is_empty() {','        if scene_switch || !cancelled.is_empty() {')
new='''//! Detached storage/source preparation. Live VM/world creation stays on its owner.
use super::*;
use ai_game_runtime::native_execution::NativeCheckpoint;
use std::{path::{Path,PathBuf},sync::Arc};
#[derive(Clone)]
pub(crate) struct Source {
    program:Arc<Value>, scene:Arc<Value>,
    scene_catalog:Option<Arc<scenes::Catalog>>, source_index:Option<Arc<source_index::Index>>,
    source_revision:String,source_scene_key:Option<String>,tick:u64,
}
pub(crate) enum PreparedReplacement {
    Receipt(Value),
    Candidate { prepared:preparation::PreparedSource,checkpoint:Option<SavedExecution>,
        revision:String,key:Option<String>,receipt:Value,scene_switch:bool },
}
impl Source {
    fn load(&self,root:&Path,game:&str,slot:&str,request_id:&str,program:&Value,scene:&Value)->Result<PreparedReplacement,String>{
'''+decode+'''
        let prepared=NativePlayer::prepare_open(target_program,target_scene)?;
        receipt.as_object_mut().expect("store receipt object").remove("data");
        receipt.as_object_mut().expect("store receipt object").remove("dataVersion");
        Ok(PreparedReplacement::Candidate{prepared,checkpoint:Some(checkpoint),revision:target_revision,key:scene_key,receipt,scene_switch:false})
    }
    fn scene(&self,id:&str,request_id:&str)->Result<PreparedReplacement,String>{
        let catalog=self.scene_catalog.as_ref().ok_or("NATIVE_SCENE_DISPATCH_UNSUPPORTED")?;
        let source=catalog.entries.get(id).ok_or("NATIVE_SCENE_UNKNOWN")?;
        let prepared=NativePlayer::prepare_open(&source.native,&source.scene)?;
        if let Some(index)=&self.source_index { index.lookup(Some(id),&prepared.scene_id)?; }
        let revision=scenes::source_revision(&source.native,&source.scene,Some(catalog),self.source_index.as_deref())?;
        Ok(PreparedReplacement::Candidate{prepared,checkpoint:None,revision,key:Some(id.into()),
            receipt:json!({"requestId":request_id,"scene":id,"status":"switched","tick":0}),scene_switch:true})
    }
}
impl NativePlayer {
    fn replacement_source(&self)->Source { Source {program:self.source_program.clone(),scene:self.source_scene.clone(),
        scene_catalog:self.scene_catalog.clone(),source_index:self.source_index.clone(),source_revision:self.source_revision.clone(),
        source_scene_key:self.source_scene_key.clone(),tick:self.tick()} }
    fn install_replacement(&mut self,source:&Source,prepared:PreparedReplacement,sdk_request:Option<&str>)->Result<Value,String>{
        let PreparedReplacement::Candidate{prepared,checkpoint,revision,key,mut receipt,scene_switch}=prepared
            else {let PreparedReplacement::Receipt(receipt)=prepared else {unreachable!()};return Ok(receipt);};
        let mut candidate=Self::open_prepared(prepared,checkpoint)?;
        if self.cancellation_handle().is_cancelled(){return Err("SDK_EXECUTION_CANCELLED".into());}
'''+tail+'''
    }
}
'''
target=p/'native_player_replacement_preparation.rs'
assert not target.exists()
target.write_text(new,encoding='utf-8')
s=s[:start]+'''        let source=self.replacement_source();
        let prepared=source.load(root,game,slot,request_id,program,scene)?;
        self.install_replacement(&source,prepared,sdk_request)'''+s[s.index('\n    }\n}',decode_end):]
s=s.replace('use ai_game_runtime::native_execution::NativeCheckpoint;','#[cfg(test)]\nuse ai_game_runtime::native_execution::NativeCheckpoint;')
save.write_text(s,encoding='utf-8')
sc=p/'native_player_scenes.rs';s=sc.read_text(encoding='utf-8');a=s.index('        let catalog =',s.index('pub(super) fn replace_scene('));b=s.index('\n    }\n}',a)
s=s[:a]+'''        let source=self.replacement_source();
        let prepared=source.scene(id,request_id)?;
        self.install_replacement(&source,prepared,Some(request_id))'''+s[b:];sc.write_text(s,encoding='utf-8')
player=p/'native_player.rs';s=player.read_text(encoding='utf-8');s=s.replace('pub(crate) mod preparation;','pub(crate) mod preparation;\n#[path="native_player_replacement_preparation.rs"]\npub(crate) mod replacement_preparation;');player.write_text(s,encoding='utf-8')
# Sibling modules share helpers via their NativePlayer parent.
s=target.read_text(encoding='utf-8').replace('    fn load(', '    pub(super) fn load(').replace('    fn scene(', '    pub(super) fn scene(').replace('    fn replacement_source(', '    pub(super) fn replacement_source(').replace('    fn install_replacement(', '    pub(super) fn install_replacement(')
target.write_text(s,encoding='utf-8')
print(target)
