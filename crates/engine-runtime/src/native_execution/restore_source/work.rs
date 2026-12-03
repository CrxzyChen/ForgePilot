//! Bounded, explicit source payload accounting. Never claimed as allocator/RSS.
use super::*;
use std::io::{self,Write};

#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct RestoreSourceWork {
    pub version:&'static str,
    pub revision:String,
    pub module_count:usize,
    pub module_code_utf8_bytes:usize,
    pub module_identity_utf8_bytes:usize,
    pub system_count:usize,
    pub system_permission_entries:usize,
    pub physical_component_records:usize,
    pub physical_component_value_charge_bytes:usize,
    pub physical_bindings:usize,
    pub physical_binding_utf8_bytes:usize,
    pub physical_identity_bytes:usize,
    pub physical_prefab_bodies:usize,
    pub navigation_declaration_json_bytes:usize,
    pub animation_declaration_json_bytes:usize,
    pub audio_declaration_json_bytes:usize,
    pub activity_declaration_json_bytes:usize,
    pub qualification:&'static str,
    pub exclusions:&'static [&'static str],
}
struct Counter(usize);
impl Write for Counter {
    fn write(&mut self,bytes:&[u8])->io::Result<usize>{self.0=self.0.checked_add(bytes.len()).ok_or_else(||io::Error::other("source accounting overflow"))?;Ok(bytes.len())}
    fn flush(&mut self)->io::Result<()>{Ok(())}
}
pub(crate) fn encoded<T:Serialize>(value:&T)->Result<usize,ExecutionError>{
    let mut counter=Counter(0);serde_json::to_writer(&mut counter,value).map_err(|e|failure("SDK_RESTORE_SOURCE_OBSERVATION",e))?;Ok(counter.0)
}
impl<V:ComponentValidator+'static> Definition<V> {
    pub(crate) fn retained_work(&self)->Result<RestoreSourceWork,ExecutionError>{
        let (records,charge)=self.physical_components.retained_charge();
        let (bindings,ids,identities,prefabs)=self.physics.retained_counts();
        Ok(RestoreSourceWork{version:"native-restore-source-work/1",revision:self.revision.clone(),
            module_count:self.modules.len(),module_code_utf8_bytes:self.modules.iter().map(|m|m.code.len()).sum(),
            module_identity_utf8_bytes:self.modules.iter().map(|m|m.id.len()+m.source.len()).sum(),system_count:self.systems.len(),
            system_permission_entries:self.systems.iter().map(|s|s.writable.len()).sum(),physical_component_records:records,
            physical_component_value_charge_bytes:charge,physical_bindings:bindings,physical_binding_utf8_bytes:ids,physical_identity_bytes:identities,physical_prefab_bodies:prefabs,
            navigation_declaration_json_bytes:self.navigation.as_ref().map(|s|s.declaration_bytes()).transpose()?.unwrap_or(0),
            animation_declaration_json_bytes:self.policies.animation.as_ref().map(|s|encoded(s.as_ref())).transpose()?.unwrap_or(0),
            audio_declaration_json_bytes:self.policies.audio.as_ref().map(|s|encoded(s.as_ref())).transpose()?.unwrap_or(0),
            activity_declaration_json_bytes:self.policies.activity.as_ref().map(|s|encoded(s.as_ref())).transpose()?.unwrap_or(0),
            qualification:"EXACT_NAMED_PAYLOADS_NOT_TOTAL_HEAP",exclusions:&["allocator and collection node overhead","shared compiled schema and residency/shape payloads","compiled prefab/animation/audio indexes","running VM, World and solver"]})
    }
}
