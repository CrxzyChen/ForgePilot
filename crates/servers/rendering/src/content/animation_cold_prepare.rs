//! Versioned immutable preparation on the existing bounded resource pool.
use super::*;
use crate::{animation_frame_hierarchy::FrameHierarchyCache, visual::draw::RenderItem};
#[cfg(test)]
#[path = "animation_cold_prepare_tests.rs"]
mod tests;

struct Row {
    source_key: Key,
    model_key: Key,
    source: Arc<Source>,
    model: Arc<Model>,
}
pub(super) struct Prepared {
    rows: Vec<Row>,
    bindings: crate::animation_binding_cache::Cache,
    work: Work,
}
struct Request {
    source: Key,
    model: Key,
    skin: String,
    mesh: String,
    playback: Arc<crate::animation_instance::Instance>,
    tick: u64,
}
/// Hits borrow admitted playback/part identities. The resident maps still use
/// their existing validated owned tuple keys; only a miss owns a worker request.
struct RequestView<'a> {
    source: Key,
    model: Key,
    skin: &'a str,
    mesh: &'a str,
    playback: &'a Arc<crate::animation_instance::Instance>,
    tick: u64,
}
impl<'a> RequestView<'a> {
    fn identity(&self) -> Result<String, String> {
        serde_json::to_string(&(&self.source, &self.model, &self.skin, &self.mesh))
            .map_err(|e| e.to_string())
    }
    fn read(root: &Path, item: &'a RenderItem) -> Result<Option<Self>, String> {
        let RenderItem::Mesh3D(draw) = item else {
            return Ok(None);
        };
        let Some(input) = &draw.animation else {
            return Ok(None);
        };
        if !input.binding.is_selected() {
            return Ok(None);
        }
        let binding = crate::animation_draw::selected_input(input)?;
        Ok(Some(Self {
            source: key(root, binding.source_path, binding.source_hash)?,
            model: key(
                root,
                draw.project_path
                    .as_deref()
                    .ok_or("NATIVE_ANIMATION_MODEL_PATH_INVALID")?,
                &input.mesh_hash,
            )?,
            skin: binding.skin_id,
            mesh: &input.mesh_id,
            playback: binding.state,
            tick: input.tick,
        }))
    }
    fn into_request(self) -> Request {
        Request {
            source: self.source,
            model: self.model,
            skin: self.skin.into(),
            mesh: self.mesh.into(),
            playback: Arc::clone(self.playback),
            tick: self.tick,
        }
    }
}
impl Resources {
    pub fn enable_background(&mut self) {
        self.cold = Some(crate::content::ReadLane::default());
        self.bindings.require_prepared();
    }
    pub fn set_wake(&mut self, wake: Arc<dyn Fn() + Send + Sync>) {
        if let Some(lane) = &mut self.cold {
            lane.wake = Some(wake);
        }
    }
    pub fn cancel_preparation(&mut self) {
        if let Some(lane) = &mut self.cold {
            lane.cancel();
        }
    }
    pub fn prepare(&mut self, root: &Path, items: &[RenderItem]) -> Result<bool, String> {
        if self.cold.is_none() {
            return Ok(true);
        } // Explicit offscreen observation.
        let mut missing = BTreeMap::new();
        for item in items {
            let Some(request) = RequestView::read(root, item)? else {
                continue;
            };
            let source = self.sources.get(&request.source);
            let model = self.models.get(&request.model);
            if let (Some(source), Some(model)) = (source, model) {
                if self
                    .bindings
                    .prepared_for(source, model, request.skin, request.mesh)?
                {
                    continue;
                }
            }
            missing
                .entry(request.identity()?)
                .or_insert_with(|| (request.into_request(), source.cloned(), model.cloned()));
        }
        if missing.is_empty() {
            self.cancel_preparation();
            return Ok(true);
        }
        let identity = serde_json::to_string(&missing.keys().collect::<Vec<_>>())
            .map_err(|e| e.to_string())?;
        self.cold
            .as_mut()
            .unwrap()
            .retain(&[identity.as_str()].into_iter().collect());
        // Count resident allocations against the original budgets before reading
        // and packing more. Arc clones share bytes; no full mesh copy is made.
        let mut cache = Resources {
            limits: self.limits,
            sources: self.sources.clone(),
            models: self.models.clone(),
            source_bytes: self.source_bytes,
            source_heap_bytes: self.source_heap_bytes,
            model_bytes: self.model_bytes,
            decoded_bytes: self.decoded_bytes,
            bindings: self.bindings.preparation_fork(),
            ..Resources::default()
        };
        let Some(prepared) = self.cold.as_mut().unwrap().poll(&identity, move || {
            let mut rows = Vec::new();
            for (_, (request, source, model)) in missing {
                let source = match source {
                    Some(v) => v,
                    None => {
                        cache.source(&request.source.0, &request.source.1, &request.source.2)?
                    }
                };
                let model = match model {
                    Some(v) => v,
                    None => cache.model(&request.model.0, &request.model.1, &request.model.2)?,
                };
                let poses = source
                    .resource()
                    .sample_typed(&request.playback, request.tick)?;
                let mut hierarchy = FrameHierarchyCache::default();
                let part_id = source.resource().skin_part_id(&request.skin)?;
                for (index, part) in model.resource().parts.iter().enumerate() {
                    if part
                        .vertex_mapping
                        .as_ref()
                        .is_some_and(|mapping| mapping.source_part_id == part_id)
                    {
                        cache.bindings.bind(
                            &source,
                            &model,
                            &request.skin,
                            &request.mesh,
                            index,
                            &poses,
                            &mut hierarchy,
                        )?;
                    }
                }
                if !cache
                    .bindings
                    .prepared_for(&source, &model, &request.skin, &request.mesh)?
                {
                    return Err("NATIVE_ANIMATION_BINDING_PREPARE_BUDGET_EXCEEDED".into());
                }
                rows.push(Row {
                    source_key: request.source,
                    model_key: request.model,
                    source,
                    model,
                });
            }
            // The budget fork may also hold unrelated resident versions. They
            // must not be resurrected if the owner retired them during this job.
            cache.bindings.retain(
                &rows
                    .iter()
                    .map(|r| Arc::as_ptr(&r.source) as usize)
                    .collect(),
                &rows
                    .iter()
                    .map(|r| Arc::as_ptr(&r.model) as usize)
                    .collect(),
            );
            Ok(Prepared {
                rows,
                bindings: cache.bindings,
                work: cache.work,
            })
        })?
        else {
            return Ok(false);
        };
        self.install_prepared(prepared)?;
        Ok(true)
    }
    /// Query only admitted immutable identities; never starts synchronous I/O.
    pub fn item_ready(&self, root: &Path, item: &RenderItem) -> Result<bool, String> {
        if self.cold.is_none() {
            return Ok(true);
        }
        let Some(request) = RequestView::read(root, item)? else {
            return Ok(true);
        };
        let (Some(source), Some(model)) = (
            self.sources.get(&request.source),
            self.models.get(&request.model),
        ) else {
            return Ok(false);
        };
        self.bindings
            .prepared_for(source, model, request.skin, request.mesh)
    }
    fn install_prepared(&mut self, p: Prepared) -> Result<(), String> {
        let mut sources = BTreeMap::new();
        let mut models = BTreeMap::new();
        for row in p.rows {
            if !self.sources.contains_key(&row.source_key) {
                sources.insert(row.source_key, row.source);
            }
            if !self.models.contains_key(&row.model_key) {
                models.insert(row.model_key, row.model);
            }
        }
        let source_bytes = sources.values().map(|v| v.bytes.len()).sum::<usize>();
        let source_heap_bytes = sources.values().map(|v| v.heap_bytes).sum::<usize>();
        let model_bytes = models.values().map(|v| v.bytes.len()).sum::<usize>();
        let decoded_bytes = models.values().map(|v| v.decoded_bytes).sum::<usize>();
        if sources.len().saturating_add(self.sources.len()) > self.limits.animation_source_entries.unwrap_or(SOURCE_ENTRIES)
            || source_bytes.saturating_add(source_heap_bytes)
                > self
                    .limits
                    .animation_source_resident_bytes
                    .saturating_sub(self.source_bytes)
                    .saturating_sub(self.source_heap_bytes)
        {
            return Err("NATIVE_ANIMATION_SOURCE_PREPARE_BUDGET_EXCEEDED".into());
        }
        if models.len() > MODEL_ENTRIES - self.models.len()
            || model_bytes
                > self
                    .limits
                    .animation_model_resident_bytes
                    .saturating_sub(self.model_bytes)
            || decoded_bytes
                > self
                    .limits
                    .animation_decoded_resident_bytes
                    .saturating_sub(self.decoded_bytes)
        {
            return Err("NATIVE_ANIMATION_MODEL_PREPARE_BUDGET_EXCEEDED".into());
        }
        self.bindings.merge_prepared(p.bindings)?;
        self.source_bytes += source_bytes;
        self.source_heap_bytes += source_heap_bytes;
        self.sources.extend(sources);
        self.model_bytes += model_bytes;
        self.decoded_bytes += decoded_bytes;
        self.models.extend(models);
        self.work.source_reads += p.work.source_reads;
        self.work.source_read_bytes += p.work.source_read_bytes;
        self.work.source_parses += p.work.source_parses;
        self.work.mesh_reads += p.work.mesh_reads;
        self.work.mesh_read_bytes += p.work.mesh_read_bytes;
        self.work.mesh_decodes += p.work.mesh_decodes;
        Ok(())
    }
}
