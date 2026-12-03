use super::*;
use rapier2d::prelude::*;
use std::sync::Mutex;

#[derive(Default)]
struct Events(Mutex<Vec<(String, String, bool)>>);
impl EventHandler for Events {
    fn handle_soft_body_tear_event(&self, _: &SoftBodySet, _: &SoftBodyTearEvent) {
        panic!("soft bodies are outside this rigid-body probe");
    }
    fn handle_collision_event(
        &self,
        _: &RigidBodySet,
        colliders: &ColliderSet,
        event: CollisionEvent,
        _: Option<&ContactPair>,
    ) {
        let label = |handle: ColliderHandle| {
            match colliders[handle].user_data {
                1 => "floor",
                2 => "ball",
                3 => "sensor",
                _ => panic!("unknown collider"),
            }
            .to_owned()
        };
        let (a, b, started) = match event {
            CollisionEvent::Started(a, b, _) => (a, b, true),
            CollisionEvent::Stopped(a, b, _) => (a, b, false),
        };
        let mut ids = [label(a), label(b)];
        ids.sort();
        self.0
            .lock()
            .unwrap()
            .push((ids[0].clone(), ids[1].clone(), started));
    }
    fn handle_contact_force_event(
        &self,
        _: f32,
        _: &RigidBodySet,
        _: &ColliderSet,
        _: &ContactPair,
        _: f32,
    ) {
    }
}
fn bytes(world: &PhysicsWorld) -> Vec<u8> {
    let mut bytes = Vec::new();
    ciborium::into_writer(world, &mut bytes).unwrap();
    bytes
}
pub fn run(requirements: &Value) -> Value {
    let spec = &requirements["cases"]["2d"];
    let mut world = PhysicsWorld::new();
    world.integration_parameters.dt = requirements["dt"].as_f64().unwrap() as f32;
    world.gravity = Vector::new(0., -9.81);
    world.insert_collider(
        ColliderBuilder::cuboid(10., 0.1)
            .translation(Vector::new(0., -0.1))
            .user_data(1),
        None,
    );
    world.insert_collider(
        ColliderBuilder::cuboid(2., 0.1)
            .translation(Vector::new(0., 1.5))
            .sensor(true)
            .active_events(ActiveEvents::COLLISION_EVENTS)
            .user_data(3),
        None,
    );
    let (ball, _) = world.insert(
        RigidBodyBuilder::dynamic().translation(Vector::new(0., 3.)),
        ColliderBuilder::ball(0.5)
            .active_events(ActiveEvents::COLLISION_EVENTS)
            .user_data(2),
    );
    let events = Events::default();
    let mut trace = Vec::new();
    let mut restored: Option<PhysicsWorld> = None;
    let restored_events = Events::default();
    let mut snapshot_size = 0;
    for tick in 1..=spec["ticks"].as_u64().unwrap() {
        world.step_with_events(&(), &events);
        let mut current = std::mem::take(&mut *events.0.lock().unwrap());
        current.sort();
        if let Some(other) = &mut restored {
            other.step_with_events(&(), &restored_events);
            let mut copied = std::mem::take(&mut *restored_events.0.lock().unwrap());
            copied.sort();
            assert_eq!(current, copied);
            assert_eq!(world.bodies[ball].position(), other.bodies[ball].position());
            assert_eq!(world.bodies[ball].linvel(), other.bodies[ball].linvel());
        }
        for event in current {
            trace.push((tick, event));
        }
        if tick == spec["checkpointTick"].as_u64().unwrap() {
            let snapshot = bytes(&world);
            snapshot_size = snapshot.len();
            restored = Some(ciborium::from_reader(snapshot.as_slice()).unwrap());
        }
    }
    let altitude = world.bodies[ball].translation().y;
    assert!(
        altitude >= spec["restHeight"][0].as_f64().unwrap() as f32
            && altitude <= spec["restHeight"][1].as_f64().unwrap() as f32,
        "height {altitude}"
    );
    let sensors: Vec<_> = trace
        .iter()
        .filter(|(_, (a, b, _))| a == "sensor" || b == "sensor")
        .collect();
    assert_eq!(sensors.len(), 2);
    assert!(sensors[0].1.2 && !sensors[1].1.2);
    let final_bytes = bytes(&world);
    assert_eq!(final_bytes, bytes(restored.as_ref().unwrap()));
    json!({"restHeight":altitude,"events":trace,"snapshotBytes":snapshot_size,"finalHash":digest(&final_bytes),"restoredContinuationEqual":true})
}
