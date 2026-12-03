/// Events from one completed fixed tick. IDs are stable engine identifiers.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct ContactEvent {
    pub a: String,
    pub b: String,
    pub started: bool,
    pub sensor: bool,
    pub removed: bool,
}
pub const MAX_EVENTS: usize = 4096;

/// Process-local attempted traversal and successful output work, never saved
/// authoritative state or a promise that a later runtime Tick will commit.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct ContactWork {
    pub active_contact_scans: u64,
    pub contact_pair_candidates: u64,
    pub intersection_pair_candidates: u64,
    pub active_contacts_returned: u64,
    pub changed_events_returned: u64,
}

/// Detached semantic identities from the committed resident contact graph.
/// Candidate graph traversal is not a constant-cost query.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct ActiveContact {
    pub a: String,
    pub b: String,
    pub sensor: bool,
}

macro_rules! collision_collector {
    ($backend:ident) => {
        use $backend::prelude as physics;
        struct Collector<'a> {
            names: &'a BTreeMap<(u32, u32), String>,
            result: std::sync::Mutex<(Vec<ContactEvent>, Option<&'static str>)>,
        }
        impl physics::EventHandler for Collector<'_> {
            fn handle_collision_event(
                &self,
                _: &physics::RigidBodySet,
                _: &physics::ColliderSet,
                event: physics::CollisionEvent,
                _: Option<&physics::ContactPair>,
            ) {
                let mut result = self.result.lock().expect("single-threaded physics events");
                if result.1.is_some() {
                    return;
                }
                if result.0.len() == MAX_EVENTS {
                    result.1 = Some("PHYSICS_EVENT_LIMIT");
                    return;
                }
                let Some(a) = self.names.get(&event.collider1().into_raw_parts()) else {
                    result.1 = Some("PHYSICS_EVENT_IDENTITY");
                    return;
                };
                let Some(b) = self.names.get(&event.collider2().into_raw_parts()) else {
                    result.1 = Some("PHYSICS_EVENT_IDENTITY");
                    return;
                };
                let (a, b) = if a <= b { (a, b) } else { (b, a) };
                result.0.push(ContactEvent {
                    a: a.clone(),
                    b: b.clone(),
                    started: event.started(),
                    sensor: event.sensor(),
                    removed: event.removed(),
                });
            }
            fn handle_contact_force_event(
                &self,
                _: f32,
                _: &physics::RigidBodySet,
                _: &physics::ColliderSet,
                _: &physics::ContactPair,
                _: f32,
            ) {
            }
            fn handle_soft_body_tear_event(
                &self,
                _: &physics::SoftBodySet,
                _: &physics::SoftBodyTearEvent,
            ) {
                self.result
                    .lock()
                    .expect("single-threaded physics events")
                    .1 = Some("PHYSICS_EVENT_UNSUPPORTED");
            }
        }
    };
}
pub(crate) use collision_collector;
