use super::*;
use crate::native_object_graph::ObjectState;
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
fn pose(i: usize, x: f32) -> PhysicsTransform {
    PhysicsTransform::Two(
        key(i),
        BodyState {
            position: [x, 2.],
            velocity: [0.; 2],
            orientation: Orientation::Angle(0.),
        },
    )
}
fn begin(world: &mut ResidentComponents<Schema>, tick: u64) {
    world.begin_tick(tick).unwrap();
    world.begin_system([key(0), key(1)].into()).unwrap();
}
#[test]
fn physics_outputs_commit_affine_delta_and_rollback_without_static_rewrites() {
    let mut world = store(false);
    let original = world.typed_snapshot();
    begin(&mut world, 0);
    let stationary = PhysicsTransform::Two(
        key(0),
        BodyState {
            position: [0.; 2],
            velocity: [0.; 2],
            orientation: Orientation::Angle(0.),
        },
    );
    assert_eq!(world.stage_physics_transforms(vec![stationary]).unwrap(), 0);
    assert_eq!(
        world.stage_physics_transforms(vec![pose(0, 3.)]).unwrap(),
        1
    );
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.components.len(), 1);
    assert_eq!(
        delta.transforms2d.unwrap(),
        vec![(key(0).object, Some([1., 0., 0., 1., 3., 2.]))]
    );
    assert_eq!(world.snapshot()[0].1["tag"], "preserved");
    let committed = world.typed_snapshot();
    begin(&mut world, 1);
    assert_eq!(
        world.stage_physics_transforms(vec![pose(0, 3.)]).unwrap(),
        0
    );
    world.end_system().unwrap();
    assert!(world.commit_delta().unwrap().components.is_empty());
    begin(&mut world, 2);
    world.stage_physics_transforms(vec![pose(0, 4.)]).unwrap();
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), committed);
    assert_ne!(committed, original);
}
#[test]
fn physics_output_batches_keep_schema_authority_and_original_error_index() {
    let mut world = store(false);
    let before = world.typed_snapshot();
    begin(&mut world, 0);
    let unchanged = PhysicsTransform::Two(
        key(0),
        BodyState {
            position: [0.; 2],
            velocity: [0.; 2],
            orientation: Orientation::Angle(0.),
        },
    );
    let error = world
        .stage_physics_transforms(vec![unchanged, pose(1, 11.)])
        .unwrap_err();
    assert_eq!(error.operation, Some(1));
    assert_eq!(world.typed_snapshot(), before);
    assert!(
        world
            .stage_physics_transforms(vec![pose(0, 2.), pose(1, 11.)])
            .is_err()
    );
    assert_eq!(world.typed_snapshot(), before);
    assert_eq!(
        world
            .stage_physics_transforms(vec![pose(0, 2.), pose(0, 3.)])
            .unwrap_err()
            .code,
        "SDK_PHYSICS_DUPLICATE"
    );
    world.rollback_tick().unwrap();
    world.begin_tick(0).unwrap();
    world.begin_system(BTreeSet::new()).unwrap();
    assert_eq!(
        world
            .stage_physics_transforms(vec![pose(0, 2.)])
            .unwrap_err()
            .code,
        "SDK_WRITE_DENIED"
    );
    assert_eq!(world.typed_snapshot(), before);
}
#[test]
fn quaternion_output_reaches_3d_affine_cache_including_gimbal_lock() {
    for q in [
        [
            0.,
            0.,
            std::f32::consts::FRAC_1_SQRT_2,
            std::f32::consts::FRAC_1_SQRT_2,
        ],
        [
            0.,
            std::f32::consts::FRAC_1_SQRT_2,
            0.,
            std::f32::consts::FRAC_1_SQRT_2,
        ],
    ] {
        let mut world = store(true);
        begin(&mut world, 0);
        world
            .stage_physics_transforms(vec![PhysicsTransform::Three(
                key(0),
                BodyState {
                    position: [3., 2., 1.],
                    velocity: [0.; 3],
                    orientation: Orientation::Quaternion(q),
                },
            )])
            .unwrap();
        world.end_system().unwrap();
        let delta = world.commit_delta().unwrap();
        let matrix = delta.transforms3d.unwrap()[0].1.unwrap();
        let expected = if q[2] != 0. {
            [0., 1., 0., -1., 0., 0., 0., 0., 1., 3., 2., 1.]
        } else {
            [0., 0., -1., 0., 1., 0., 1., 0., 0., 3., 2., 1.]
        };
        for (actual, expected) in matrix.into_iter().zip(expected) {
            assert!((actual - expected).abs() < 1e-6, "{matrix:?}");
        }
    }
}
#[test]
fn physics_output_invalid_pose_and_disabled_target_preserve_components() {
    let mut world = store(false);
    begin(&mut world, 0);
    let before = world.typed_snapshot();
    assert!(
        world
            .stage_physics_transforms(vec![pose(0, f32::NAN)])
            .is_err()
    );
    assert_eq!(world.typed_snapshot(), before);
    world.set_component_enabled(&key(0), false).unwrap();
    assert_eq!(
        world
            .stage_physics_transforms(vec![pose(0, 1.)])
            .unwrap_err()
            .code,
        "SDK_PHYSICS_TARGET_UNSUPPORTED"
    );
    world.rollback_tick().unwrap();
    assert_eq!(world.typed_snapshot(), before);
}
