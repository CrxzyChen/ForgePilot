"""One-shot pure admission extraction, after display candidate acceptance.

This edit alone does not implement background scheduling. Guard the accepted
constructor boundary and retain the existing validation order verbatim.
"""
from pathlib import Path
root=Path(__file__).resolve().parents[2]
p=root/'crates/player/src/native_player.rs';target=root/'crates/player/src/native_player_preparation.rs'
assert not target.exists()
s=p.read_text(encoding='utf8')
start=s.index('        let (value, source_index) = source_index::admit(value, scene)?;',s.index('    fn open_saved('))
end=s.index('        let execution = match checkpoint {',start)
pure=s[start:end].replace('let mut metadata = scene_metadata','let metadata = scene_metadata')
header='''//! Detached source/program admission. No live world, VM, solver or window.
use super::*;
pub(crate) struct PreparedSource {
    pub(super) value:Value,
    pub(super) scene:Value,
    pub(super) source_index:Option<std::sync::Arc<source_index::Index>>,
    pub(super) scene_catalog:Option<std::sync::Arc<scenes::Catalog>>,
    pub(super) source_revision:String,
    pub(super) bundle:Bundle,
    pub(super) resources:BTreeMap<String,Value>,
    pub(super) controller:Option<crate::native_controller_projection::Projection>,
    pub(super) selected_render:bool,
    pub(super) scene_id:String,
    pub(super) metadata:BTreeMap<String,Value>,
    pub(super) inputs:InputDeclarations,
    pub(super) mixed:bool,
}
impl NativePlayer {
    pub(crate) fn prepare_open(value:&Value,scene:&Value)->Result<PreparedSource,String>{
'''
tail='''        Ok(PreparedSource{value,scene:scene.clone(),source_index,scene_catalog,source_revision,bundle,resources,controller,selected_render,scene_id,metadata,inputs,mixed})
    }
}
#[cfg(test)]
#[test]
fn replacement_prepared_source_and_checkpoint_are_detached_send_values(){
    fn detached<T:Send+'static>(){}
    detached::<PreparedSource>();detached::<SavedExecution>();
}
'''
target.write_text(header+pure+tail,encoding='utf8')
replacement='''        Self::open_prepared(Self::prepare_open(value,scene)?,checkpoint)
    }
    fn open_prepared(prepared:preparation::PreparedSource,checkpoint:Option<SavedExecution>)->Result<Self,String>{
        let preparation::PreparedSource{value,scene,source_index,scene_catalog,source_revision,bundle,resources,controller,selected_render,scene_id,mut metadata,inputs,mixed}=prepared;
'''
s=s[:start]+replacement+s[end:]
assert s.count('source_scene: std::rc::Rc::new(scene.clone()),')==1
s=s.replace('source_scene: std::rc::Rc::new(scene.clone()),','source_scene: std::sync::Arc::new(scene),')
s=s.replace('std::rc::Rc','std::sync::Arc')
anchor='#[path = "native_player_motion.rs"]'
assert s.count(anchor)==1
s=s.replace(anchor,'#[path = "native_player_preparation.rs"]\npub(crate) mod preparation;\n'+anchor)
p.write_text(s,encoding='utf8')
for name in ['native_player_source_index.rs','native_player_scenes.rs']:
    p=root/'crates/player/src'/name;s=p.read_text(encoding='utf8')
    assert 'rc::Rc' in s
    p.write_text(s.replace('rc::Rc','sync::Arc').replace('Rc<','Arc<').replace('Rc::','Arc::'),encoding='utf8')
for name in ['native_player_source_index_test.rs','native_player_scenes_test.rs']:
    p=root/'crates/player/src'/name;s=p.read_text(encoding='utf8')
    assert 'Rc::ptr_eq' in s
    p.write_text(s.replace('Rc::ptr_eq','Arc::ptr_eq'),encoding='utf8')
print('Pure admission extracted; asynchronous replacement wiring and verification still required.')
