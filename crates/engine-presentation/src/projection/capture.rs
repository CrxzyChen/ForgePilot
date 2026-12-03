//! Immutable visual component snapshots. The index owns no component payloads;
//! jobs and the preparation ProjectionCache retain them under their existing byte budgets.
use super::cache::ObjectInput;
use crate::budget as budget;
use crate::read_model::ReadModel;
use ai_game_core::ComponentData;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    mem::size_of,
    ops::Deref,
    sync::{Arc, Weak},
};

struct Payload {
    values: BTreeMap<String, ComponentData>,
    bytes: Result<usize, String>,
}

#[derive(Clone)]
pub struct Values(Arc<Payload>);
impl Values {
    pub fn bytes(&self) -> Result<usize, String> {
        self.0.bytes.clone()
    }
    pub fn shared_with(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn insert(&mut self, key: String, value: ComponentData) {
        let mut values = self.0.values.clone();
        values.insert(key, value);
        *self = values.into();
    }
}
impl PartialEq for Values {
    fn eq(&self, other: &Self) -> bool {
        self.shared_with(other) || self.0.values == other.0.values
    }
}
impl Deref for Values {
    type Target = BTreeMap<String, ComponentData>;
    fn deref(&self) -> &Self::Target {
        &self.0.values
    }
}
impl From<BTreeMap<String, ComponentData>> for Values {
    fn from(values: BTreeMap<String, ComponentData>) -> Self {
        let bytes = (|| {
            let mut bytes = size_of::<Payload>() + 2 * size_of::<usize>();
            for (key, c) in &values {
                bytes += key.capacity()
                    + size_of::<ComponentData>()
                    + 128
                    + c.component_type.as_ref().map_or(0, String::capacity)
                    + budget::value_bytes(&c.value, budget::OUTPUT_BYTES)?;
                if bytes > budget::OUTPUT_BYTES {
                    return Err("NATIVE_DELIVERY_MESSAGE_BYTES".into());
                }
            }
            Ok(bytes)
        })();
        Self(Arc::new(Payload { values, bytes }))
    }
}
#[cfg(any(test, feature = "inspection"))]
impl<const N: usize> From<[(String, ComponentData); N]> for Values {
    fn from(values: [(String, ComponentData); N]) -> Self {
        BTreeMap::from(values).into()
    }
}

const INDEX_ENTRIES: usize = 2048;
const INDEX_BYTES: usize = 256 * 1024;
#[derive(Default)]
pub(super) struct Cache {
    values: BTreeMap<String, (Weak<Payload>, usize)>,
    bytes: usize,
}
impl Cache {
    pub(super) fn invalidate(&mut self, id: &str) {
        if let Some((_, bytes)) = self.values.remove(id) {
            self.bytes -= bytes;
        }
    }
    fn values(&mut self, source: &ReadModel, id: &str) -> (Values, bool) {
        if let Some(value) = self.values.get(id).and_then(|(weak, _)| weak.upgrade()) {
            return (Values(value), true);
        }
        self.invalidate(id);
        let values: Values = source
            .components
            .get(id)
            .into_iter()
            .flat_map(|m| m.iter())
            .map(|(key, c)| {
                (
                    key.clone(),
                    ComponentData {
                        enabled: c.enabled,
                        component_type: c.component_type.clone(),
                        value: if c
                            .component_type
                            .as_deref()
                            .is_some_and(|t| !super::relevant(t))
                        {
                            Value::Null
                        } else {
                            c.value.clone()
                        },
                    },
                )
            })
            .collect::<BTreeMap<_, _>>()
            .into();
        let key = id.to_owned();
        // Includes the weak allocation/control block after its payload is dropped.
        let bytes = key.capacity()
            + size_of::<(String, (Weak<Payload>, usize))>()
            + size_of::<Payload>()
            + 2 * size_of::<usize>()
            + 128;
        if source.components.contains_key(id) && bytes <= INDEX_BYTES {
            while self.values.len() >= INDEX_ENTRIES || self.bytes + bytes > INDEX_BYTES {
                let Some((_, (_, old))) = self.values.pop_first() else {
                    break;
                };
                self.bytes -= old;
            }
            self.values.insert(key, (Arc::downgrade(&values.0), bytes));
            self.bytes += bytes;
        }
        (values, false)
    }
    pub(super) fn capture(
        &mut self,
        source: &ReadModel,
        animation: &crate::projection::animation::AnimationProjection,
        id: String,
    ) -> (ObjectInput, bool) {
        let (values, reused) = self.values(source, &id);
        (
            ObjectInput {
                metadata: source.metadata.get(&id).map(
                    |m| json!({"enabled":m["enabled"],"visible":m["visible"],"order":m["order"]}),
                ),
                values,
                matrix2d: source.transforms.as_ref().and_then(|m| m.get(&id)).copied(),
                matrix3d: source
                    .transforms3d
                    .as_ref()
                    .and_then(|m| m.get(&id))
                    .copied(),
                animation: animation.capture_at(&id, &source.components, source.game_pause),
                id,
            },
            reused,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn component(kind: &str, value: Value) -> ComponentData {
        ComponentData {
            enabled: true,
            component_type: Some(kind.into()),
            value,
        }
    }
    fn source() -> ReadModel {
        ReadModel {
            game_pause: None,
            failed: false,
            metadata: [(
                "child".into(),
                json!({"enabled":true,"visible":true,"order":0}),
            )]
            .into(),
            components: [(
                "child".into(),
                [("mesh".into(), component("render:mesh3d", json!({})))].into(),
            )]
            .into(),
            transforms: None,
            transforms3d: Some(
                [(
                    "child".into(),
                    [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.],
                )]
                .into(),
            ),
        }
    }
    fn projection(source: &ReadModel) -> super::super::Projection {
        super::super::Projection::new(
            source,
            BTreeMap::new(),
            None,
            false,
            true,
            false,
            "scene".into(),
        )
        .unwrap()
    }
    fn receipt(changes: Value) -> ai_game_runtime::native_execution::TickReceipt {
        let mut world = json!({"tick":1,"components":[],"objects":[],"types":[]});
        world
            .as_object_mut()
            .unwrap()
            .extend(changes.as_object().unwrap().clone());
        serde_json::from_value(json!({"world":world,"state":{"inputs":{},"input_events":[],"random":7,"systems":{},"pending_events":[]}})).unwrap()
    }
    #[test]
    fn display_capture_matrix_delta_shares_payload_and_preserves_older_frames() {
        let mut source = source();
        let mut p = projection(&source);
        let (first, hit) = p.capture.capture(&source, &p.animation, "child".into());
        assert!(!hit);
        let old = first.values.clone();
        let mut scene = super::super::cache::ProjectionCache::new(Arc::default(), false, true, false, false);
        scene.admit_seed().unwrap();
        scene.apply(first, &mut Default::default()).unwrap();
        let old_part = scene.parts["child"].clone();
        for x in [2., -3., 0.] {
            let delta = receipt(json!({"transforms3d":[["child",[1,0,0,0,1,0,0,0,1,x,0,0]]]}));
            assert!(p.invalidated(&delta, &source).contains("child"));
            source.apply(delta).unwrap();
            let (input, hit) = p.capture.capture(&source, &p.animation, "child".into());
            assert!(hit);
            assert!(input.values.shared_with(&old));
            let mut fresh = projection(&source);
            let cold = fresh
                .capture
                .capture(&source, &fresh.animation, "child".into())
                .0;
            assert_eq!(input.values.bytes().unwrap(), cold.values.bytes().unwrap());
            let mut expected =
                super::super::cache::ProjectionCache::new(Arc::default(), false, true, false, false);
            expected.apply(cold, &mut Default::default()).unwrap();
            scene.apply(input, &mut Default::default()).unwrap();
            assert_eq!(scene.parts["child"].1, expected.parts["child"].1);
        }
        assert_eq!(old_part.1[0]["worldMatrix"][12], 0.);
        drop(old);
        scene.clear();
        assert!(
            !p.capture.capture(&source, &p.animation, "child".into()).1,
            "weak index does not retain payloads"
        );
    }
    #[test]
    fn display_capture_committed_components_invalidate_even_when_not_visual() {
        for (kind, enabled, value) in [
            ("render:mesh3d", false, json!({})),
            ("render:material", true, json!({"roughness":-1})),
            ("custom:data", true, json!({"private":"not visual"})),
        ] {
            let mut source = source();
            let mut p = projection(&source);
            let old = p
                .capture
                .capture(&source, &p.animation, "child".into())
                .0
                .values;
            let key = json!({"object":"child","component":"mesh"});
            let delta = receipt(
                json!({"components":[[key,value]],"types":[[key,kind]],"enabled":[[key,enabled]]}),
            );
            p.invalidated(&delta, &source);
            source.apply(delta).unwrap();
            let (input, hit) = p.capture.capture(&source, &p.animation, "child".into());
            assert!(!hit);
            assert!(!input.values.shared_with(&old));
            assert_eq!(old["mesh"].component_type.as_deref(), Some("render:mesh3d"));
            assert_eq!(input.values["mesh"].component_type.as_deref(), Some(kind));
            assert_eq!(input.values["mesh"].enabled, enabled);
            if kind == "custom:data" {
                assert_eq!(input.values["mesh"].value, Value::Null);
            }
            if kind == "render:material" {
                let mut scene =
                    super::super::cache::ProjectionCache::new(Arc::default(), false, true, false, false);
                assert!(
                    scene
                        .apply(input, &mut Default::default())
                        .unwrap_err()
                        .contains("roughness")
                );
            }
            let removed = receipt(json!({"objects":[["child",false]]}));
            p.invalidated(&removed, &source);
            source.apply(removed).unwrap();
            let (removed, hit) = p.capture.capture(&source, &p.animation, "child".into());
            assert!(!hit);
            assert!(removed.metadata.is_none());
            assert!(removed.values.is_empty());
        }
    }
    #[test]
    fn display_capture_index_is_bounded_and_eviction_falls_back_without_data_loss() {
        let mut source = source();
        let mut cache = Cache::default();
        let mut held = Vec::new();
        for n in 0..2100 {
            let id = format!("{n}:{}", "x".repeat(300));
            source
                .components
                .insert(id.clone(), source.components["child"].clone());
            held.push(cache.values(&source, &id).0);
            assert!(cache.bytes <= INDEX_BYTES);
            assert!(cache.values.len() <= INDEX_ENTRIES);
        }
        let id = format!("0:{}", "x".repeat(300));
        let (recaptured, hit) = cache.values(&source, &id);
        assert!(!hit);
        assert!(!recaptured.shared_with(&held[0]));
        assert!(recaptured == held[0]);
        let weak = Arc::downgrade(&recaptured.0);
        drop(recaptured);
        drop(held);
        assert!(weak.upgrade().is_none());
    }
    #[test]
    fn display_capture_immutable_charge_preserves_oversized_payload_failure() {
        let huge: Values = [(
            "mesh".into(),
            component(
                "render:mesh3d",
                json!({"mesh":"x".repeat(budget::OUTPUT_BYTES)}),
            ),
        )]
        .into();
        assert!(huge.bytes().is_err());
        assert!(huge.clone().bytes().is_err());
        let mut source = source();
        let mut p = projection(&source);
        let old = p
            .capture
            .capture(&source, &p.animation, "child".into())
            .0
            .values;
        let changed = receipt(
            json!({"components":[[{"object":"child","component":"mesh"},null]],
            "types":[[{"object":"child","component":"mesh"},null]]}),
        );
        p.invalidated(&changed, &source);
        source.apply(changed).unwrap();
        let (next, hit) = p.capture.capture(&source, &p.animation, "child".into());
        assert!(!hit);
        assert!(next.values.is_empty());
        assert!(old.contains_key("mesh"));
    }
}
