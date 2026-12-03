use crate::native_components::*;
use crate::native_object_graph::ObjectState;
use serde_json::Value;
use serde_json::json;
#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "fixture:physics-writeback/1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value["position"]["x"].as_f64().is_some_and(|x| x <= 10.) {
            Ok(())
        } else {
            Err("fixture x bound".into())
        }
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        _: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        self.validate(key, value)
    }
}
fn key(i: usize) -> ComponentKey {
    ComponentKey {
        object: format!("fixture:object{i}"),
        component: "fixture:transform".into(),
    }
}
fn store(three: bool) -> ResidentComponents<Schema> {
    let records=(0..2).map(|i| (key(i),ComponentData {
        enabled:true,component_type:Some(if three { "core:transform3d" } else { "core:transform2d" }.into()),
        value:if three { json!({"position":{"x":0,"y":0,"z":0},"rotation":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1},"tag":"preserved"}) }
        else { json!({"position":{"x":0,"y":0},"rotation":0,"scale":{"x":1,"y":1},"tag":"preserved"}) },
    })).collect();
    let metadata = (0..2)
        .map(|i| {
            (
                key(i).object,
                ObjectState {
                    name: "Body".into(),
                    parent: None,
                    enabled: true,
                    visible: true,
                    order: i as u64,
                },
            )
        })
        .collect();
    let world =
        ResidentComponents::open_typed((0..2).map(|i| key(i).object).collect(), records, Schema)
            .unwrap()
            .with_object_states(metadata)
            .unwrap();
    if three {
        world.with_transforms3d().unwrap()
    } else {
        world
    }
}

fn begin(world: &mut ResidentComponents<Schema>, tick: u64) {
    world.begin_tick(tick).unwrap();
    world.begin_system([key(0), key(1)].into()).unwrap();
}

#[test]
fn resident_solver_outputs_feed_component_transactions_for_120_ticks() {
    use ai_game_physics::{Body, Command, Motion, Shape, two};
    let mut physics = two::World::new([0., -9.81], 1).unwrap();
    physics
        .apply(&[Command::Insert(Body {
            id: key(0).object,
            motion: Motion::Dynamic,
            position: [0.; 2],
            shape: Shape::Ball { radius: 0.5 },
            density: 1.,
            restitution: 0.,
            friction: 0.5,
            sensor: false,
            memberships: 1,
            filter: 1,
        })])
        .unwrap();
    let mut components = store(false);
    for tick in 0..120 {
        begin(&mut components, tick);
        physics.step(tick).unwrap();
        let state = physics.read(&key(0).object).unwrap();
        let y = f64::from(state.position[1]);
        components
            .stage_physics_transforms(vec![PhysicsTransform::Two(key(0), state)])
            .unwrap();
        components.end_system().unwrap();
        let delta = components.commit_delta().unwrap();
        assert_eq!(delta.components.len(), 1);
        assert_eq!(delta.components[0].0, key(0));
        assert_eq!(delta.transforms2d.unwrap()[0].1.unwrap()[5], y);
        assert_eq!(components.tick(), physics.tick());
    }
    assert_eq!(physics.work().insertions, 1);
    assert_eq!(components.snapshot()[1].1["position"]["y"], 0);
}
