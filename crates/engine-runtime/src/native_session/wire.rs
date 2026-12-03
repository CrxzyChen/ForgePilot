//! Lossless process-only layout. Player and execution retain the typed WorldDelta.
use crate::native_components::WorldDelta;
use crate::native_execution::{StateDelta, TickReceipt};
use serde::ser::{Error, SerializeMap, SerializeSeq};
use serde::{Serialize, Serializer};

struct Records<'a>(&'a WorldDelta);
impl Serialize for Records<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let world = self.0;
        if world.components.len() != world.types.len()
            || world.components.len() != world.enabled.len()
        {
            return Err(S::Error::custom("Incomplete component record metadata"));
        }
        let mut seq = serializer.serialize_seq(Some(world.components.len()))?;
        for ((key, value), ((type_key, kind), (enabled_key, enabled))) in world
            .components
            .iter()
            .zip(world.types.iter().zip(world.enabled.iter()))
        {
            if key != type_key || key != enabled_key {
                return Err(S::Error::custom("Mismatched component record keys"));
            }
            seq.serialize_element(&(&key.object, &key.component, kind, enabled, value))?;
        }
        seq.end()
    }
}

struct World<'a>(&'a WorldDelta);
impl Serialize for World<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        // Exhaustive destructuring makes new internal fields require a wire decision.
        let WorldDelta {
            tick,
            components: _,
            types: _,
            enabled: _,
            objects,
            transforms2d,
            transforms3d,
            transform3d_computations,
            transform_computations,
            object_metadata,
        } = self.0;
        let mut map = serializer.serialize_map(None)?;
        map.serialize_entry("component_format", "component-records/1")?;
        map.serialize_entry("tick", tick)?;
        map.serialize_entry("components", &Records(self.0))?;
        map.serialize_entry("objects", objects)?;
        if let Some(value) = transforms2d {
            map.serialize_entry("transforms2d", value)?;
        }
        if let Some(value) = transforms3d {
            map.serialize_entry("transforms3d", value)?;
        }
        if let Some(value) = transform3d_computations {
            map.serialize_entry("transform3d_computations", value)?;
        }
        if let Some(value) = transform_computations {
            map.serialize_entry("transform_computations", value)?;
        }
        if let Some(value) = object_metadata {
            map.serialize_entry("object_metadata", value)?;
        }
        map.end()
    }
}

#[derive(Serialize)]
struct Tick<'a> {
    world: World<'a>,
    state: &'a StateDelta,
}

pub(super) fn serialize_ticks<S: Serializer>(
    ticks: &[TickReceipt],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let mut seq = serializer.serialize_seq(Some(ticks.len()))?;
    for TickReceipt { world, state } in ticks {
        seq.serialize_element(&Tick {
            world: World(world),
            state,
        })?;
    }
    seq.end()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_components::ComponentKey;
    use serde_json::{Value, json};

    fn delta() -> WorldDelta {
        let key = ComponentKey {
            object: "fixture:object".into(),
            component: "instance:state".into(),
        };
        WorldDelta {
            transforms3d: Some(vec![(
                "fixture:object".into(),
                Some([1., 0., 0., 0., 1., 0., 0., 0., 1., 2., 3., 4.]),
            )]),
            transform3d_computations: Some(1),
            tick: 7,
            components: vec![(key.clone(), Some(json!({"n": -0.0, "text": "中文😀"})))],
            types: vec![(key.clone(), Some("fixture:state".into()))],
            enabled: vec![(key, Some(false))],
            objects: vec![("fixture:object".into(), true)],
            transforms2d: Some(vec![]),
            transform_computations: Some(0),
            object_metadata: Some(vec![]),
        }
    }
    fn expand(mut value: Value) -> Value {
        assert_eq!(value["component_format"], "component-records/1");
        value.as_object_mut().unwrap().remove("component_format");
        let rows = value["components"].take();
        let rows = rows.as_array().unwrap();
        for (field, column) in [("components", 4), ("types", 2), ("enabled", 3)] {
            if field == "enabled" && rows.is_empty() {
                continue;
            }
            value[field] = Value::Array(
                rows.iter()
                    .map(|row| {
                        json!([
                            {"object": row[0], "component": row[1]}, row[column]
                        ])
                    })
                    .collect(),
            );
        }
        value
    }
    #[test]
    fn records_preserve_complete_delta_and_negative_zero() {
        let mut world = delta();
        let text = serde_json::to_string(&World(&world)).unwrap();
        assert!(text.contains("-0.0"));
        assert_eq!(
            expand(serde_json::from_str(&text).unwrap()),
            serde_json::to_value(&world).unwrap()
        );
        world.components[0].1 = None;
        world.types[0].1 = None;
        world.enabled[0].1 = None;
        assert_eq!(
            expand(serde_json::to_value(World(&world)).unwrap()),
            serde_json::to_value(&world).unwrap()
        );
        world.components.clear();
        world.types.clear();
        world.enabled.clear();
        assert_eq!(
            expand(serde_json::to_value(World(&world)).unwrap()),
            serde_json::to_value(&world).unwrap()
        );
    }
    #[test]
    fn incomplete_or_misaligned_internal_metadata_is_not_silently_dropped() {
        let mut world = delta();
        world.types[0].0.component = "instance:wrong".into();
        assert!(serde_json::to_value(World(&world)).is_err());
        world = delta();
        world.enabled.clear();
        assert!(serde_json::to_value(World(&world)).is_err());
    }
}
