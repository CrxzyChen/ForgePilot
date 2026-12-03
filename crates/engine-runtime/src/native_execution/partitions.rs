//! Cold persistence ownership. No Tick activity, residency or filesystem state.
use super::*;
use crate::native_components::{ComponentData, semantic_id};
use crate::native_object_graph::ObjectRecord;
use base64::Engine;
use super::physics_checkpoint::CANONICAL_BASE64 as STANDARD;
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PersistenceRegions {
    pub version: String,
    pub regions: Vec<PersistenceRegion>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PersistenceRegion {
    pub id: String,
    pub roots: Vec<String>,
    pub requires: Vec<String>,
}
fn invalid(detail: impl ToString) -> ExecutionError {
    failure("SDK_PARTITION_SAVE_INVALID", detail)
}
impl PersistenceRegions {
    pub(crate) fn validate(&self, objects: Option<&[String]>) -> Result<(), ExecutionError> {
        let ids: BTreeSet<_> = self.regions.iter().map(|r| r.id.as_str()).collect();
        let mut roots = BTreeSet::new();
        let source_objects = objects.map(|o| o.iter().map(String::as_str).collect::<BTreeSet<_>>());
        if self.version != "native-persistence-regions/1" || self.regions.is_empty()
            || self.regions.len() > 256 || ids.len() != self.regions.len()
            || self.regions.iter().any(|r| !semantic_id(&r.id) || r.roots.is_empty()
                || r.roots.iter().any(|o| !semantic_id(o) || !roots.insert(o)
                    || source_objects.as_ref().is_some_and(|all| !all.contains(o.as_str())))
                || r.requires.len() > 32 || r.requires.iter().collect::<BTreeSet<_>>().len() != r.requires.len()
                || r.requires.iter().any(|d| d == &r.id || !ids.contains(d.as_str())))
            || roots.len() > 4096 {
            return Err(failure("SDK_PERSISTENCE_REGIONS_INVALID", "Invalid regions, roots or dependencies"));
        }
        Ok(())
    }
    pub(crate) fn revision(source: Option<&Self>, prior: &str) -> Result<String, ExecutionError> {
        source.map_or_else(|| Ok(prior.into()), |s| {
            serde_json::to_vec(&(prior, s)).map(|b| format!("{:x}", Sha256::digest(b))).map_err(invalid)
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PartRef {
    pub id: String,
    pub sha256: String,
    pub bytes: usize,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Part {
    pub id: String,
    pub base64: String,
}
#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct RegionState {
    objects: Vec<String>,
    components: Vec<(ComponentKey, ComponentData)>,
    metadata: BTreeMap<String, ObjectRecord>,
}

fn ownership(saved: &NativeCheckpoint) -> Result<BTreeMap<String, Option<String>>, ExecutionError> {
    let source = saved.persistence_regions.as_ref().ok_or_else(|| invalid("Missing partition source"))?;
    source.validate(None)?;
    let roots: BTreeMap<_, _> = source.regions.iter().flat_map(|r| r.roots.iter().map(move |o| (o.as_str(), r.id.as_str()))).collect();
    let objects: BTreeSet<_> = saved.objects.iter().map(String::as_str).collect();
    if objects.len() != saved.objects.len() || objects.len() > 65536 { return Err(invalid("Duplicate or excessive objects")); }
    if saved.object_metadata.as_ref().is_some_and(|m| m.len() != objects.len() || m.keys().any(|id| !objects.contains(id.as_str()))) {
        return Err(invalid("Incomplete object metadata"));
    }
    let mut owners = BTreeMap::<String, Option<String>>::new();
    for id in &saved.objects {
        let mut current = id.as_str();
        let mut path = BTreeSet::new();
        let region = loop {
            if !objects.contains(current) || !path.insert(current) { return Err(invalid("Invalid object ancestry")); }
            if let Some(region) = owners.get(current) { break region.clone(); }
            if let Some(region) = roots.get(current) { break Some((*region).to_owned()); }
            match saved.object_metadata.as_ref().and_then(|m| m.get(current)).and_then(|m| m.local.parent.as_deref()) {
                Some(parent) => current = parent,
                None => break None,
            }
        };
        for object in path { owners.insert(object.to_owned(), region.clone()); }
    }
    let mut keys = BTreeSet::new();
    if saved.components.len() > crate::native_components::MAX_COMPONENTS
        || saved.components.iter().any(|(k,_)| !objects.contains(k.object.as_str()) || !keys.insert(k)) {
        return Err(invalid("Duplicate or orphan component"));
    }
    Ok(owners)
}

/// Move captured values into region payloads. Region hashes exclude the Tick;
/// the root envelope binds every payload to one complete committed generation.
pub(crate) fn split(mut saved: NativeCheckpoint) -> Result<(NativeCheckpoint, Vec<PartRef>, Vec<Part>), ExecutionError> {
    let owners = ownership(&saved)?;
    let mut states: BTreeMap<_, RegionState> = saved.persistence_regions.as_ref().unwrap().regions.iter()
        .map(|r| (r.id.clone(), RegionState::default())).collect();
    let objects = std::mem::take(&mut saved.objects);
    for id in objects {
        if let Some(region) = &owners[&id] { states.get_mut(region).unwrap().objects.push(id); }
        else { saved.objects.push(id); }
    }
    let components = std::mem::take(&mut saved.components);
    for (key,data) in components {
        if let Some(region) = &owners[&key.object] { states.get_mut(region).unwrap().components.push((key,data)); }
        else { saved.components.push((key,data)); }
    }
    if let Some(metadata) = &mut saved.object_metadata {
        for (id, record) in std::mem::take(metadata) {
            if let Some(region) = &owners[&id] { states.get_mut(region).unwrap().metadata.insert(id,record); }
            else { metadata.insert(id,record); }
        }
    }
    let mut refs = Vec::new(); let mut parts = Vec::new();
    for (id,mut state) in states {
        state.objects.sort(); state.components.sort_by(|a,b| a.0.cmp(&b.0));
        let bytes = serde_json::to_vec(&state).map_err(invalid)?;
        refs.push(PartRef { id:id.clone(), sha256:format!("{:x}",Sha256::digest(&bytes)), bytes:bytes.len() });
        parts.push(Part { id, base64:STANDARD.encode(bytes) });
    }
    Ok((saved,refs,parts))
}

#[cfg(test)]
fn join(saved: NativeCheckpoint,refs:&[PartRef],parts:Vec<Part>)->Result<NativeCheckpoint,ExecutionError>{
    join_observed(saved,refs,parts,&mut |_|{})
}
pub(crate) fn join_observed(mut saved: NativeCheckpoint, refs: &[PartRef], parts: Vec<Part>, observed:&mut dyn FnMut(&'static str)) -> Result<NativeCheckpoint, ExecutionError> {
    if refs.is_empty() || refs.len() > 256 || refs.len() != parts.len() { return Err(invalid("Missing partition dependencies")); }
    let mut expected = BTreeMap::new();
    for (reference,part) in refs.iter().zip(parts) {
        if reference.id != part.id || expected.contains_key(&part.id) || reference.bytes > 64*1024*1024 {
            return Err(invalid("Duplicate, reordered or excessive partition"));
        }
        let bytes = STANDARD.decode(&part.base64).map_err(invalid)?;
        // The shared decoder already rejects all noncanonical Base64 aliases.
        if bytes.len() != reference.bytes || format!("{:x}",Sha256::digest(&bytes)) != reference.sha256 {
            return Err(invalid("Partition integrity differs"));
        }
        observed("checkpoint-part-base64-and-hash");
        let state: RegionState = serde_json::from_slice(&bytes).map_err(invalid)?;
        observed("checkpoint-part-json-decode");
        if serde_json::to_vec(&state).map_err(invalid)? != bytes { return Err(invalid("Noncanonical partition")); }
        observed("checkpoint-part-json-canonical");
        let ids: BTreeSet<_> = state.objects.iter().map(String::as_str).collect();
        if ids.len() != state.objects.len() || state.components.iter().any(|(k,_)| !ids.contains(k.object.as_str()))
            || state.metadata.keys().any(|id| !ids.contains(id.as_str())) {
            return Err(invalid("Partition contains foreign or repeated state"));
        }
        expected.insert(part.id, state.objects.clone());
        observed("checkpoint-part-local-validation");
        saved.objects.extend(state.objects); saved.components.extend(state.components);
        match &mut saved.object_metadata {
            Some(metadata) => for (id,m) in state.metadata { if metadata.insert(id,m).is_some() { return Err(invalid("Duplicate object metadata")); } },
            None if !state.metadata.is_empty() => return Err(invalid("Unexpected object metadata")),
            None => {},
        }
        observed("checkpoint-part-state-merge");
    }
    let owners = ownership(&saved)?;
    observed("checkpoint-part-ownership");
    let mut actual: BTreeMap<String, Vec<String>> = saved.persistence_regions.as_ref().unwrap().regions.iter().map(|r| (r.id.clone(),Vec::new())).collect();
    for (id,region) in owners { if let Some(region) = region { actual.get_mut(&region).unwrap().push(id); } }
    // Also reject a regional object smuggled into the global root.
    if actual != expected { return Err(invalid("Partition membership differs from source roots")); }
    saved.objects.sort(); saved.components.sort_by(|a,b| a.0.cmp(&b.0));
    observed("checkpoint-part-membership-sort");
    Ok(saved)
}

#[cfg(test)]
mod tests;

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_persistence_regions(&mut self, source: Option<PersistenceRegions>) {
        self.persistence_regions = source;
    }
}
