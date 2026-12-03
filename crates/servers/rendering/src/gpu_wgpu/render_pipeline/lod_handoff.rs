//! Presentation-only handoff for the two exact versions of a static resource LOD.
//! The publisher still selects the requested version and owns its distance contract.
use crate::gpu_wgpu::mesh_resources::MeshBindings;
use crate::visual::draw::{DrawInput, InputIdentity, MeshDraw, RenderItem};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::{Arc, Weak};
use std::time::Instant;

type Replacements = BTreeMap<usize, (RenderItem, Option<RenderItem>)>;

#[derive(Debug)]
struct Transition {
    // Fraction of the second key, independent of which side the camera approaches.
    second: f32,
    requested: usize,
    dwell: f32,
}

impl Transition {
    fn new(level: usize) -> Self {
        Self {
            second: level as f32,
            requested: level,
            dwell: 0.,
        }
    }

    fn advance(&mut self, requested: usize, ready: [bool; 2], elapsed: f32) -> Option<u8> {
        if self.requested != requested {
            self.requested = requested;
            self.dwell = 0.;
        } else {
            self.dwell += elapsed;
        }

        match ready {
            [false, false] => return None,
            [true, false] => self.second = 0.,
            [false, true] => self.second = 1.,
            [true, true] if self.dwell >= 0.075 => {
                // A slow frame must not skip the entire handoff.
                let step = (elapsed / 0.28).min(0.25);
                self.second += (requested as f32 - self.second).clamp(-step, step);
            }
            [true, true] => {}
        }
        Some((self.second * 64.).round() as u8)
    }
}

#[derive(Debug)]
struct Object {
    sources: [Option<Arc<MeshDraw>>; 2],
    transition: Transition,
    seen: u64,
}

#[derive(Debug, Default)]
pub(crate) struct Handoffs {
    objects: HashMap<String, Object>,
    input: Option<Weak<InputIdentity>>,
    last: Option<Instant>,
    generation: u64,
    pub(crate) held: usize,
    pub(crate) blending: usize,
}

impl Handoffs {
    pub(crate) fn active(&self) -> bool {
        self.held != 0 || self.blending != 0
    }

    pub(crate) fn prepare(
        &mut self,
        input: DrawInput<'_>,
        meshes: &MeshBindings,
        deferred: &mut BTreeSet<usize>,
        waiting: &BTreeSet<usize>,
        exact: bool,
        now: Instant,
    ) -> Replacements {
        let elapsed = self
            .last
            .replace(now)
            .map_or(0., |last| now.duration_since(last).as_secs_f32());
        let identity = input.identity();
        let mut changed = BTreeMap::new();
        if deferred.is_empty()
            && !self.active()
            && self
                .input
                .as_ref()
                .zip(identity.as_ref())
                .is_some_and(|(a, b)| a.ptr_eq(b))
        {
            return changed;
        }

        self.input = if deferred.is_empty() { identity } else { None };
        self.held = 0;
        self.blending = 0;
        self.generation += 1;
        for (slot, item) in input.items().iter().enumerate() {
            let RenderItem::Mesh3D(mesh) = item else {
                continue;
            };
            let [first, second] = mesh.lod_mesh_keys.as_slice() else {
                continue;
            };
            if mesh.terrain.is_some()
                || mesh.animation.is_some()
                || mesh.sprite_surface.is_some()
                || first == second
                || (deferred.contains(&slot) && !waiting.contains(&slot))
            {
                continue;
            }
            let Some(id) = mesh.semantic_id.as_deref() else {
                continue;
            };
            let requested = if first == &mesh.cache_key {
                0
            } else if second == &mesh.cache_key {
                1
            } else {
                continue;
            };
            let object = if let Some(o) = self.objects.get_mut(id) {
                o
            } else {
                self.objects.entry(id.to_owned()).or_insert_with(|| Object {
                    sources: [None, None],
                    transition: Transition::new(requested),
                    seen: 0,
                })
            };
            object.seen = self.generation;
            if !deferred.contains(&slot)
                && object.transition.requested == requested
                && object.transition.second == requested as f32
                && object.sources[requested]
                    .as_ref()
                    .is_some_and(|prior| Arc::ptr_eq(prior, mesh))
            {
                continue;
            }
            if object
                .sources
                .iter()
                .flatten()
                .any(|src| src.lod_mesh_keys != mesh.lod_mesh_keys)
            {
                object.sources = [None, None];
                object.transition = Transition::new(requested);
            }
            object.sources[requested] = Some(Arc::clone(mesh));
            if exact {
                object.transition = Transition::new(requested);
                continue;
            }
            let ready = [0, 1].map(|level| {
                object.sources[level].is_some() && meshes.contains_key(&mesh.lod_mesh_keys[level])
            });
            let Some(mut amount) = object.transition.advance(requested, ready, elapsed) else {
                continue;
            };
            // Water/graph use their own rendering programs. Keep the old surface until ready.
            if amount > 0
                && amount < 64
                && [first, second].iter().any(|key| {
                    meshes[*key]
                        .parts
                        .iter()
                        .any(|part| part.water.is_some() || part.graph.is_some())
                })
            {
                amount = 64 * requested as u8;
                object.transition = Transition::new(requested);
            }
            if waiting.contains(&slot) {
                deferred.remove(&slot);
            }
            let emit = |level: usize, coverage: i8| {
                if level == requested && coverage == 0 {
                    return item.clone();
                }
                let source = object.sources[level].as_ref().expect("ready version");
                let mut draw = mesh.as_ref().clone();
                draw.cache_key.clone_from(&source.cache_key);
                draw.expected_hash.clone_from(&source.expected_hash);
                draw.project_path.clone_from(&source.project_path);
                draw.lod_coverage = coverage;
                RenderItem::Mesh3D(Arc::new(draw))
            };
            match amount {
                0 | 64 if usize::from(amount / 64) != requested => {
                    self.held += 1;
                    changed.insert(slot, (emit(1 - requested, 0), None));
                }
                0 | 64 => {}
                n => {
                    self.blending += 1;
                    changed.insert(slot, (emit(0, -(64 - n as i8)), Some(emit(1, n as i8))));
                }
            }
        }
        self.objects
            .retain(|_, object| object.seen == self.generation);
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_geometry_uses_an_admitted_version_and_the_current_transform() {
        use crate::gpu_wgpu::drawing::MeshBinding;
        use crate::visual::snapshot::snapshot_render_items;
        use serde_json::json;
        let fixture = json!({"payload":{"drawables":[{
            "id":"fixture:lod","objectId":"fixture:tree","space":"3d","primitive":"mesh3d",
            "visible":true,"transform3d":{"position":[0,0,0.5],"rotation":[0,0,0,1],"scale":[1,1,1]}
        }]}});
        let make = |key: &str, pair: [&str; 2], x: f32| {
            let mut items = snapshot_render_items(&fixture).unwrap();
            let RenderItem::Mesh3D(m) = &mut items[0] else {
                panic!("missing fixture mesh")
            };
            let mesh = Arc::make_mut(m);
            mesh.cache_key = key.into();
            mesh.project_path = Some(format!("{key}.glb"));
            mesh.lod_mesh_keys = pair.map(String::from).to_vec();
            mesh.gpu.model[3][0] = x;
            items
        };
        let mut meshes = MeshBindings::default();
        meshes.insert(
            "low".into(),
            MeshBinding {
                gpu_bytes: 0,
                static_allocation: Arc::new(()),
                shared_allocations: vec![],
                parts: vec![],
                textures: vec![],
            },
        );
        let low = make("low", ["low", "high"], 0.);
        let high = make("high", ["low", "high"], 8.);
        let mut handoffs = Handoffs::default();
        let mut deferred = BTreeSet::new();
        let waiting = BTreeSet::from([0]);
        let now = Instant::now();
        assert!(
            handoffs
                .prepare(
                    low.as_slice().into(),
                    &meshes,
                    &mut deferred,
                    &waiting,
                    false,
                    now
                )
                .is_empty()
        );
        deferred.insert(0);
        let held = handoffs.prepare(
            high.as_slice().into(),
            &meshes,
            &mut deferred,
            &waiting,
            false,
            now,
        );
        let (RenderItem::Mesh3D(actual), None) = &held[&0] else {
            panic!("missing old mesh")
        };
        assert_eq!(actual.project_path.as_deref(), Some("low.glb"));
        assert_eq!(actual.gpu.model[3][0], 8.);
        assert_eq!(actual.lod_coverage, 0);
        assert!(deferred.is_empty());
        // An unrelated texture wait cannot be disguised as drawable. A different
        // revision of the resource pair cannot inherit the previous geometry.
        deferred.insert(0);
        assert!(
            handoffs
                .prepare(
                    high.as_slice().into(),
                    &meshes,
                    &mut deferred,
                    &BTreeSet::new(),
                    false,
                    now
                )
                .is_empty()
        );
        assert!(deferred.contains(&0));
        let replacement = make("new-high", ["new-low", "new-high"], 9.);
        deferred.clear();
        handoffs.prepare(
            low.as_slice().into(),
            &meshes,
            &mut deferred,
            &waiting,
            false,
            now,
        );
        deferred.insert(0);
        assert!(
            handoffs
                .prepare(
                    replacement.as_slice().into(),
                    &meshes,
                    &mut deferred,
                    &waiting,
                    false,
                    now
                )
                .is_empty()
        );
        assert!(deferred.contains(&0));
    }

    #[test]
    fn cold_and_warm_handoffs_reverse_without_a_blank_or_popping() {
        for initial in [0, 1] {
            let incoming = 1 - initial;
            let mut t = Transition::new(initial);
            let old = 64 * initial as u8;
            let one = [initial == 0, initial == 1];
            for _ in 0..8 {
                assert_eq!(t.advance(incoming, one, 0.016), Some(old));
            }
            let mut before = old;
            for _ in 0..4 {
                let after = t.advance(incoming, [true, true], 0.016).unwrap();
                assert!((1..64).contains(&after));
                assert!((i16::from(after) - i16::from(before)).abs() <= 4);
                before = after;
            }
            assert_eq!(t.advance(initial, [true, true], 0.016), Some(before));
            for _ in 0..30 {
                t.advance(initial, [true, true], 0.016);
            }
            assert_eq!(t.advance(initial, [true, true], 0.016), Some(old));
            for _ in 0..30 {
                for request in [incoming, initial] {
                    assert_eq!(t.advance(request, [true, true], 0.016), Some(old));
                }
            }
            assert_eq!(t.advance(incoming, [false, false], 0.016), None);
        }
    }
}
