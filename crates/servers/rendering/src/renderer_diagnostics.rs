//! On-demand, post-submission resource observations. No window-side pipe I/O.
use crate::{Renderer, visual::draw::RenderItem};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, SyncSender},
    },
    time::{Duration, Instant},
};

const MAX_RECORDS: usize = 256;
const MAX_BYTES: usize = 524288;
const MAX_ITEMS: usize = 8192;
const MAX_ALIASES: usize = 32;
pub struct Request {
    deadline: Instant,
    active: Arc<AtomicBool>,
    reply: SyncSender<Result<Value, String>>,
    slot: Arc<AtomicBool>,
}
#[derive(Debug, Clone)]
pub struct Activity {
    deadline: Instant,
    active: Arc<AtomicBool>,
}
impl Activity {
    pub fn active(&self) -> bool {
        self.active.load(Ordering::Acquire) && Instant::now() < self.deadline
    }
}
impl Drop for Request {
    fn drop(&mut self) {
        self.slot.store(false, Ordering::Release);
    }
}
#[derive(Default)]
pub struct Port {
    slot: Arc<AtomicBool>,
}
impl Port {
    pub fn request(
        &self,
        dispatch: impl FnOnce(Request) -> Result<(), ()>,
    ) -> Result<Value, String> {
        self.request_with_timeout(dispatch, Duration::from_secs(2))
    }
    fn request_with_timeout(
        &self,
        dispatch: impl FnOnce(Request) -> Result<(), ()>,
        timeout: Duration,
    ) -> Result<Value, String> {
        if self.slot.swap(true, Ordering::AcqRel) {
            return Err("PLAYER_CONTROL_RENDERER_BUSY".into());
        }
        request_with_slot(dispatch, timeout, self.slot.clone())
    }
}
impl Request {
    pub fn activity(&self) -> Activity {
        Activity {
            deadline: self.deadline,
            active: self.active.clone(),
        }
    }
    pub fn active(&self) -> bool {
        self.active.load(Ordering::Acquire) && Instant::now() < self.deadline
    }
    pub fn fulfill(self, sample: impl FnOnce() -> Result<Value, String>) {
        if !self.active() {
            return;
        }
        let value = sample();
        if self.active() {
            let _ = self.reply.try_send(value);
        }
    }
}
fn request_with_slot(
    dispatch: impl FnOnce(Request) -> Result<(), ()>,
    timeout: Duration,
    slot: Arc<AtomicBool>,
) -> Result<Value, String> {
    let (reply, receive) = mpsc::sync_channel(1);
    let active = Arc::new(AtomicBool::new(true));
    let deadline = Instant::now() + timeout;
    let sent = dispatch(Request {
        deadline,
        active: active.clone(),
        reply,
        slot,
    });
    let result = if sent.is_err() {
        Err("PLAYER_CONTROL_EVENT_LOOP_CLOSED".into())
    } else {
        receive
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|e| {
                match e {
                    mpsc::RecvTimeoutError::Timeout => "PLAYER_CONTROL_RENDERER_TIMEOUT",
                    mpsc::RecvTimeoutError::Disconnected => "PLAYER_CONTROL_RENDERER_UNAVAILABLE",
                }
                .to_owned()
            })
            .and_then(|v| v)
    };
    active.store(false, Ordering::Release);
    // A reply received after the deadline cannot establish timely observation.
    if Instant::now() >= deadline {
        Err("PLAYER_CONTROL_RENDERER_TIMEOUT".into())
    } else {
        result
    }
}
pub fn accept(pending: &mut Option<Request>, incoming: Request) {
    if pending.as_ref().is_some_and(Request::active) {
        incoming.fulfill(|| Err("PLAYER_CONTROL_RENDERER_BUSY".into()));
    } else {
        *pending = Some(incoming);
    }
}
fn valid_source(path: &str, hash: &str) -> bool {
    !path.is_empty()
        && path.len() <= 1024
        && !path.contains(['\\', ':'])
        && !path.chars().any(char::is_control)
        && !path
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == "..")
        && hash.len() == 64
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
#[derive(Default)]
struct Records {
    rows: Vec<Value>,
    charged: usize,
    dropped: usize,
    alias_truncated: bool,
    unattributed: usize,
}
impl Records {
    fn push<'a>(
        &mut self,
        kind: &str,
        bytes: u64,
        sources: impl Iterator<Item = (&'a str, &'a str)>,
    ) {
        let mut aliases = BTreeSet::new();
        for (path, hash) in sources {
            if !valid_source(path, hash) {
                continue;
            }
            if aliases.contains(&(path, hash)) {
                continue;
            }
            if aliases.len() == MAX_ALIASES {
                self.alias_truncated = true;
                break;
            }
            aliases.insert((path, hash));
        }
        let charge = 256
            + aliases
                .iter()
                .map(|(p, h)| 128 + 6 * (p.len() + h.len()))
                .sum::<usize>();
        if self.rows.len() == MAX_RECORDS || 16384 + self.charged + charge > MAX_BYTES {
            self.dropped += 1;
            return;
        }
        self.charged += charge;
        if aliases.is_empty() {
            self.unattributed += 1;
        }
        self.rows.push(json!({"kind":kind,"payloadBytes":bytes,"sources":aliases.into_iter().map(|(path,sha256)|json!({"path":path,"sha256":sha256})).collect::<Vec<_>>() }));
    }
}
pub fn snapshot(
    renderer: &Renderer,
    items: &[RenderItem],
    tick: u64,
    frame: u64,
    source: Option<&Value>,
) -> Result<Value, String> {
    let mut meshes: BTreeMap<&str, Vec<(&str, &str)>> = BTreeMap::new();
    let mut textures: BTreeMap<String, Vec<(&str, &str)>> = BTreeMap::new();
    // References only: no copy of source documents or authoritative world state.
    for item in items.iter().take(MAX_ITEMS) {
        match item {
            RenderItem::Sprite(sprite) => {
                if let Some(hash) = &sprite.expected_hash {
                    textures
                        .entry(sprite.cache_key.clone())
                        .or_default()
                        .push((&sprite.project_path, hash));
                }
            }
            RenderItem::Mesh3D(mesh) => {
                if let (Some(path), Some(hash)) = (
                    &mesh.project_path,
                    mesh.expected_hash
                        .as_deref()
                        .or_else(|| mesh.animation.as_ref().map(|a| a.mesh_hash.as_str())),
                ) {
                    meshes
                        .entry(&mesh.cache_key)
                        .or_default()
                        .push((path, hash));
                }
                if let (Some(key), Some(path), Some(hash)) = (
                    &mesh.texture_cache_key,
                    &mesh.texture_project_path,
                    &mesh.texture_expected_hash,
                ) {
                    textures.entry(key.clone()).or_default().push((path, hash));
                }
                for (key, path, hash) in crate::native_material_images::references(mesh) {
                    textures.entry(key).or_default().push((path, hash));
                }
            }
            _ => {}
        }
    }
    // Group by private allocation identity, never expose that identity in the protocol.
    let mut allocations = BTreeMap::<_, (u64, Vec<(&str, &str)>)>::new();
    for (key, binding) in renderer
        .scene
        .resources
        .gpu
        .mesh_cache
        .iter()
        .chain(renderer.scene.resources.gpu.animation_gpu.bindings.iter())
    {
        for (allocation, bytes) in binding.payload_allocations() {
            add_allocation(
                &mut allocations,
                allocation,
                bytes,
                meshes.get(key.as_str()).into_iter().flatten().copied(),
            );
        }
    }
    let mut records = Records::default();
    for (bytes, sources) in allocations.values() {
        records.push("mesh-static-payload", *bytes, sources.iter().copied());
    }
    for (key, binding) in &renderer.scene.resources.gpu.texture_cache {
        records.push(
            "standalone-texture-payload",
            u64::from(binding.dimensions[0]) * u64::from(binding.dimensions[1]) * 4,
            textures.get(key.as_str()).into_iter().flatten().copied(),
        );
    }
    // Version 1 explicitly excludes sprite instances. Preserve its original
    // aggregate equation while the internal admission budget counts them.
    let legacy_owned_bytes = renderer
        .scene
        .owned_resource_gpu_payload_bytes()?
        .checked_sub(renderer.scene.sprite_instances.payload_bytes())
        .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?;
    let value = json!({"format":"native-player-renderer-resources/1","tick":tick,"sourceTick":source.and_then(|s|s["tick"].as_u64()),
        "sourceSession":source.and_then(|s|s["sessionId"].as_str()),"sourceGeneration":source.and_then(|s|s["generation"].as_u64()),
        "frame":frame,"deviceGeneration":renderer.graphics.device_generation,"backend":format!("{:?}",renderer.graphics.adapter_info.backend),
        "complete":records.dropped == 0 && !records.alias_truncated && items.len() <= MAX_ITEMS,
        "droppedRecords":records.dropped,"sourceAliasesTruncated":records.alias_truncated,"unattributedRecords":records.unattributed,
        "drawItemsTruncated":items.len().saturating_sub(MAX_ITEMS),"maxRecords":MAX_RECORDS,"maxReturnedBytes":MAX_BYTES,
        "records":records.rows,"meshWork":renderer.scene.resources.gpu.static_resource_work,"textureWork":renderer.scene.resources.gpu.static_texture_work,
        "staticAssetPayloadBytes":renderer.scene.static_gpu_payload_bytes()?,"ownedResourcePayloadBytes":legacy_owned_bytes,
        "dynamicPayloadBytes":{"meshInstances":renderer.scene.mesh_instances.payload_bytes(),"primitiveInstances":renderer.scene.primitive_instances.payload_bytes(),
            "materialBindings":renderer.scene.material_images.payload_bytes(),"selectedAnimationOutputs":renderer.scene.selected_animation_output_bytes()?,"controller":renderer.scene.controller_gpu_payload_bytes},
        "scope":"Post-submission live payload tracked by the renderer resource budget, not GPU execution duration or physical VRAM. Work counters are cumulative for this device generation; observation Tick is not upload Tick.",
        "counterScope":"meshWork and textureWork are existing static-loader counters; controller, animation and internal uploads are not included.",
        "dynamicPayloadAttribution":"Aggregate ownership groups only; shared dynamic payload is not apportioned to individual resources or actors.",
        "unaccountedCategories":["sprite-instance-buffers","other-ui-glyph-caches","transient-skinning-scratch","frame-targets","pipelines","driver-overhead"],
        "qualification":"NOT_EVALUATED"});
    Ok(value)
}
pub fn snapshot_with_sprites(
    renderer: &Renderer,
    items: &[RenderItem],
    tick: u64,
    frame: u64,
    source: Option<&Value>,
) -> Result<Value, String> {
    let mut value = snapshot(renderer, items, tick, frame, source)?;
    value["format"] = json!("native-player-renderer-resources/2");
    value["dynamicPayloadBytes"]["spriteInstances"] =
        json!(renderer.scene.sprite_instances.payload_bytes());
    value["ownedResourcePayloadBytes"] = json!(renderer.scene.owned_resource_gpu_payload_bytes()?);
    value["spriteWork"] = json!(renderer.scene.sprite_instances.work);
    value["unaccountedCategories"]
        .as_array_mut()
        .unwrap()
        .retain(|v| v != "sprite-instance-buffers");
    value["counterScope"] = json!(
        "meshWork and textureWork are static-loader counters; spriteWork counts actual sprite instance/affine buffers and cumulative uploads. Controller, animation and other internal uploads are excluded."
    );
    Ok(value)
}
pub fn snapshot_with_frame_targets(
    renderer: &Renderer,
    items: &[RenderItem],
    tick: u64,
    frame: u64,
    source: Option<&Value>,
) -> Result<Value, String> {
    let mut value = snapshot_with_sprites(renderer, items, tick, frame, source)?;
    crate::renderer_frame_targets::append(renderer, &mut value)?;
    Ok(value)
}
fn add_allocation<'a>(
    groups: &mut BTreeMap<*const (), (u64, Vec<(&'a str, &'a str)>)>,
    allocation: &Arc<()>,
    bytes: u64,
    sources: impl Iterator<Item = (&'a str, &'a str)>,
) {
    groups
        .entry(Arc::as_ptr(allocation))
        .or_insert((bytes, Vec::new()))
        .1
        .extend(sources);
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(dispatch: impl FnOnce(Request) -> Result<(), ()>) -> Result<Value, String> {
        Port::default().request(dispatch)
    }
    fn request_with_timeout(
        dispatch: impl FnOnce(Request) -> Result<(), ()>,
        timeout: Duration,
    ) -> Result<Value, String> {
        Port::default().request_with_timeout(dispatch, timeout)
    }
    #[test]
    fn deadline_cancels_late_work_and_closed_dispatch_is_explicit() {
        let mut late = None;
        assert_eq!(
            request_with_timeout(
                |r| {
                    late = Some(r);
                    Ok(())
                },
                Duration::from_millis(1)
            )
            .unwrap_err(),
            "PLAYER_CONTROL_RENDERER_TIMEOUT"
        );
        late.unwrap()
            .fulfill(|| panic!("expired request must not walk renderer"));
        assert_eq!(
            request(|_| Err(())).unwrap_err(),
            "PLAYER_CONTROL_EVENT_LOOP_CLOSED"
        );
        assert_eq!(
            request(|_| Ok(())).unwrap_err(),
            "PLAYER_CONTROL_RENDERER_UNAVAILABLE"
        );
    }
    #[test]
    fn one_shot_observation_and_source_bounds() {
        assert_eq!(
            request(|r| {
                r.fulfill(|| Ok(json!({"actual":7})));
                Ok(())
            })
            .unwrap(),
            json!({"actual":7})
        );
        let h = "a".repeat(64);
        assert!(valid_source("assets/a.glb", &h));
        for path in ["../a", "a/../b", "a\\b", "/a", "a//b", "C:/a", ""] {
            assert!(!valid_source(path, &h));
        }
        assert!(!valid_source("a", &"A".repeat(64)));
    }
    #[test]
    fn bounded_records_aliases_and_wire_size() {
        let h = "b".repeat(64);
        let paths = (0..100)
            .map(|i| format!("{}-{i}.glb", "a".repeat(1000)))
            .collect::<Vec<_>>();
        let mut records = Records::default();
        for _ in 0..300 {
            records.push(
                "mesh-static-payload",
                123,
                paths.iter().map(|p| (p.as_str(), h.as_str())),
            );
        }
        assert!(records.alias_truncated && records.dropped > 0 && records.rows.len() <= 256);
        assert!(serde_json::to_vec(&records.rows).unwrap().len() + 16384 < MAX_BYTES);
        let mut small = Records::default();
        for _ in 0..300 {
            small.push("standalone-texture-payload", 4, std::iter::empty());
        }
        assert_eq!(small.rows.len(), 256);
        assert_eq!(small.dropped, 44);
        assert_eq!(small.unattributed, 256);
        let mut shared = Records::default();
        shared.push(
            "mesh-static-payload",
            42,
            [("a.glb", h.as_str()), ("a.glb", h.as_str())].into_iter(),
        );
        assert_eq!(shared.rows[0]["sources"].as_array().unwrap().len(), 1);
    }
    #[test]
    fn shared_static_allocation_is_charged_once_with_both_sources() {
        let allocation = Arc::new(());
        let alias = allocation.clone();
        let separate = Arc::new(());
        let mut groups = BTreeMap::new();
        add_allocation(&mut groups, &allocation, 64, [("a", "hash")].into_iter());
        add_allocation(&mut groups, &alias, 64, [("b", "hash")].into_iter());
        add_allocation(&mut groups, &separate, 32, std::iter::empty());
        assert_eq!(groups.len(), 2);
        assert_eq!(groups.values().map(|v| v.0).sum::<u64>(), 96);
        assert_eq!(
            groups[&Arc::as_ptr(&allocation)].1,
            vec![("a", "hash"), ("b", "hash")]
        );
    }
    #[test]
    fn only_one_live_window_observation_is_pending() {
        let (tx, rx) = mpsc::sync_channel(1);
        let first = Request {
            deadline: Instant::now() + Duration::from_secs(1),
            active: Arc::new(AtomicBool::new(true)),
            reply: tx,
            slot: Arc::new(AtomicBool::new(true)),
        };
        let mut pending = Some(first);
        assert_eq!(
            request(|r| {
                accept(&mut pending, r);
                Ok(())
            })
            .unwrap_err(),
            "PLAYER_CONTROL_RENDERER_BUSY"
        );
        pending.take().unwrap().fulfill(|| Ok(json!(true)));
        assert_eq!(rx.recv().unwrap().unwrap(), json!(true));
    }
    #[test]
    fn timed_out_queued_event_cannot_accumulate_more_window_requests() {
        let port = Port::default();
        let mut queued = None;
        assert_eq!(
            port.request_with_timeout(
                |r| {
                    queued = Some(r);
                    Ok(())
                },
                Duration::from_millis(1)
            )
            .unwrap_err(),
            "PLAYER_CONTROL_RENDERER_TIMEOUT"
        );
        for _ in 0..100 {
            assert_eq!(
                port.request(|_| panic!("must not enqueue")).unwrap_err(),
                "PLAYER_CONTROL_RENDERER_BUSY"
            );
        }
        queued
            .take()
            .unwrap()
            .fulfill(|| panic!("must not sample expired event"));
        assert_eq!(
            port.request(|r| {
                r.fulfill(|| Ok(json!(7)));
                Ok(())
            })
            .unwrap(),
            json!(7)
        );
    }
}

#[cfg(test)]
mod upload_activity_tests {
    use super::*;
    #[test]
    fn expired_and_cancelled_upload_activity_releases_request_slot_without_reply() {
        for expired in [false, true] {
            let active = Arc::new(AtomicBool::new(true));
            let slot = Arc::new(AtomicBool::new(true));
            let (tx, rx) = mpsc::sync_channel(1);
            let request = Request {
                deadline: Instant::now() + Duration::from_secs(1),
                active: active.clone(),
                reply: tx,
                slot: slot.clone(),
            };
            let mut activity = request.activity();
            let mut trace =
                crate::sprite_upload_events::Capture::new(None, 1, 1, Some(activity.clone()));
            trace.record(None, "buffer-write", "sprite-affine", &["basis"], 16);
            if expired {
                activity.deadline = Instant::now() - Duration::from_millis(1);
                let elapsed = crate::sprite_upload_events::Capture::new(None, 1, 2, Some(activity));
                assert_eq!(
                    elapsed.finish(&Ok(true)).unwrap_err(),
                    "PLAYER_CONTROL_RENDERER_TIMEOUT"
                );
            }
            active.store(false, Ordering::Release);
            trace.record(None, "buffer-write", "sprite-affine", &["basis"], 16);
            assert_eq!(
                trace.finish(&Ok(true)).unwrap_err(),
                "PLAYER_CONTROL_RENDERER_TIMEOUT"
            );
            request.fulfill(|| panic!("cancelled observer must not sample"));
            assert!(rx.try_recv().is_err());
            assert!(!slot.load(Ordering::Acquire));
        }
    }
}

#[cfg(test)]
mod static_upload_activity_tests {
    use super::*;
    #[test]
    fn static_upload_cancelled_or_expired_activity_never_fulfills_and_releases_slot() {
        for expired in [false, true] {
            let active = Arc::new(AtomicBool::new(true));
            let slot = Arc::new(AtomicBool::new(true));
            let (tx, rx) = mpsc::sync_channel(1);
            let request = Request {
                deadline: Instant::now() + Duration::from_secs(1),
                active: active.clone(),
                reply: tx,
                slot: slot.clone(),
            };
            let mut activity = request.activity();
            if expired {
                activity.deadline = Instant::now() - Duration::from_millis(1);
            }
            let mut trace = crate::static_upload_events::Capture::new(None, 1, 1, Some(activity));
            let resource = crate::static_upload_events::Resource {
                path: "a.obj",
                hash: None,
            };
            trace.vertices(resource, 96);
            active.store(false, Ordering::Release);
            trace.material(resource, 16);
            assert_eq!(
                trace.finish(&Ok(true)).unwrap_err(),
                "PLAYER_CONTROL_RENDERER_TIMEOUT"
            );
            request.fulfill(|| panic!("cancelled static capture must not sample"));
            assert!(rx.try_recv().is_err());
            assert!(!slot.load(Ordering::Acquire));
        }
    }
}
