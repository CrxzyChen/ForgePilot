"""One-shot extraction of the frozen converter; run after audio candidate acceptance.

The source guards deliberately reject a changed baseline. This is a maintenance
edit, never a runtime generator or another presentation implementation.
"""
from pathlib import Path

root=Path(__file__).resolve().parents[2]
path=root/'crates/player/src/native_player.rs'
target=root/'crates/player/src/native_display_conversion.rs'
assert not target.exists()
source=path.read_text(encoding='utf8')
start=source.index('    fn convert_profiled(')
end=source.index('    pub fn audio_snapshot(',start)
body=source[start:end]
assert body.count('self.render_revision += 1;')==1
body=body.replace('    fn convert_profiled(', '    pub(crate) fn convert(')
body=body.replace('timings:&mut crate::worker_cost_profile::StepTimings) -> Result<(), String>',
    'timings:&mut crate::worker_cost_profile::StepTimings, animation:impl FnOnce()->Result<Option<Value>,String>) -> Result<(), String>')
body=body.replace('        self.render_revision += 1;\n','')
body=body.replace('self.metadata.get(id)','self.metadata')
body=body.replace('        let empty = BTreeMap::new();\n        let values = self.components.get(id).unwrap_or(&empty);','        let values = self.values;')
assert body.count('self.transforms3d.as_ref().and_then(|m| m.get(id))')==2
body=body.replace('self.transforms3d.as_ref().and_then(|m| m.get(id))','self.matrix3d')
body=body.replace('self.transforms3d.as_ref().and_then(|m|m.get(id))','self.matrix3d')
body=body.replace('self.animation.binding(id, &self.components)?','animation()?')
body=body.replace('self.converted += 1;', '*self.converted += 1;')
old='''        let transform = if let Some(transforms) = &self.transforms {
            let matrix = transforms
                .get(id)
                .ok_or("NATIVE_PLAYER_TRANSFORM_MISSING")?;'''
assert old in body
body=body.replace(old,'''        let transform = if self.transforms2d {
            let matrix = self.matrix2d.ok_or("NATIVE_PLAYER_TRANSFORM_MISSING")?;''')
old='''            self.transforms
                .as_ref()
                .map(|m| crate::native_camera2d::inverse_basis(m[id]))
                .transpose()?'''
assert old in body
body=body.replace(old,'''            self.matrix2d.copied().map(crate::native_camera2d::inverse_basis).transpose()?''')
assert not any(word in body for word in ['self.transforms.', 'self.transforms3d', 'self.components', 'self.animation'])
header='''//! Shared detached conversion. No VM, world, scheduler, window or GPU ownership.
use crate::native_player::{color, render_id};
use ai_game_core::{Affine2D, Affine3D, ComponentData};
use serde_json::{Value, json};
use std::{collections::{BTreeMap,BTreeSet}, sync::Arc};
use crate::native_shared_presentation::Part;
fn number(value:Option<&Value>,fallback:f64)->f64{value.and_then(Value::as_f64).unwrap_or(fallback)}
fn relevant(kind:&str)->bool{kind.starts_with("render:")||matches!(kind,"core:transform2d"|"core:transform"|"core:transform3d")}

pub(crate) struct Converter<'a> {
    pub(crate) metadata:Option<&'a Value>,
    pub(crate) values:&'a BTreeMap<String,ComponentData>,
    pub(crate) matrix2d:Option<&'a Affine2D>,
    pub(crate) matrix3d:Option<&'a Affine3D>,
    pub(crate) transforms2d:bool,
    pub(crate) resources:&'a BTreeMap<String,Value>,
    pub(crate) selected_render:bool,
    pub(crate) space3d:bool,
    pub(crate) mixed:bool,
    pub(crate) parts:&'a mut BTreeMap<String,Arc<Part>>,
    pub(crate) mesh_lod:&'a mut crate::native_mesh_lod::Projection,
    pub(crate) light_parts:&'a mut BTreeMap<String,Vec<Value>>,
    pub(crate) primary_cameras3d:&'a mut BTreeSet<String>,
    pub(crate) primary_cameras2d:&'a mut BTreeSet<String>,
    pub(crate) active_2d:&'a mut BTreeSet<String>,
    pub(crate) converted:&'a mut usize,
}
impl Converter<'_> {
'''
target.write_text(header+body+'}\n',encoding='utf8')
replacement='''    fn convert_profiled(&mut self,id:&str,timings:&mut crate::worker_cost_profile::StepTimings)->Result<(),String>{
        self.render_revision+=1;
        let empty=BTreeMap::new();
        let animation=&self.animation;let components=&self.components;
        crate::native_display_conversion::Converter{
            metadata:self.metadata.get(id),values:self.components.get(id).unwrap_or(&empty),
            matrix2d:self.transforms.as_ref().and_then(|m|m.get(id)),
            matrix3d:self.transforms3d.as_ref().and_then(|m|m.get(id)),transforms2d:self.transforms.is_some(),
            resources:&self.resources,selected_render:self.selected_render,space3d:self.space3d,mixed:self.mixed,
            parts:&mut self.parts,mesh_lod:&mut self.mesh_lod,light_parts:&mut self.light_parts,
            primary_cameras3d:&mut self.primary_cameras3d,primary_cameras2d:&mut self.primary_cameras2d,
            active_2d:&mut self.active_2d,converted:&mut self.converted,
        }.convert(id,timings,||animation.binding(id,components))
    }
'''
path.write_text(source[:start]+replacement+source[end:],encoding='utf8')
main=root/'crates/player/src/main.rs';text=main.read_text(encoding='utf8')
anchor='mod native_player;'
assert text.count(anchor)==1
main.write_text(text.replace(anchor,'mod native_display_conversion;\n'+anchor),encoding='utf8')
print('Extracted shared display converter; owner wiring still required.')
