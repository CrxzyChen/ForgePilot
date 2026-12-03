//! Version-pinned storage preflight. This does not admit solver caches.
use crate::{Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};

type Handle = (u32, u32);
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_STORAGE_INVALID", None)
}
pub(super) fn array(v: &Value) -> Result<&[Value]> {
    v.as_array().map(Vec::as_slice).ok_or_else(invalid)
}
pub(super) fn uint(v: &Value) -> Result<u64> {
    v.as_integer()
        .and_then(|n| u64::try_from(n).ok())
        .ok_or_else(invalid)
}
pub(super) fn text(v: &Value) -> Result<&str> {
    v.as_text().ok_or_else(invalid)
}
pub(super) fn fields<'a>(v: &'a Value, names: &[&str]) -> Result<Vec<&'a Value>> {
    let map = v.as_map().ok_or_else(invalid)?;
    if map.len() != names.len() {
        return Err(invalid());
    }
    names.iter().map(|name| field(v, name)).collect()
}
pub(super) fn field<'a>(v: &'a Value, name: &str) -> Result<&'a Value> {
    let mut found = v
        .as_map()
        .ok_or_else(invalid)?
        .iter()
        .filter(|(k, _)| k.as_text() == Some(name));
    let value = &found.next().ok_or_else(invalid)?.1;
    if found.next().is_some() {
        return Err(invalid());
    }
    Ok(value)
}
fn index(v: &Value) -> Result<u32> {
    u32::try_from(uint(v)?).map_err(|_| invalid())
}
fn optional_index(v: &Value) -> Result<Option<u32>> {
    if v.is_null() {
        Ok(None)
    } else {
        index(v).map(Some)
    }
}
pub(super) fn handle(v: &Value) -> Result<Handle> {
    let f = fields(v, &["index", "generation"])?;
    Ok((index(f[0])?, index(f[1])?))
}
pub(super) fn raw_handle(v: &Value) -> Result<Handle> {
    let a = array(v)?;
    if a.len() != 2 {
        return Err(invalid());
    }
    Ok((index(&a[0])?, index(&a[1])?))
}
pub(super) fn arena(v: &Value) -> Result<BTreeMap<Handle, &Value>> {
    let f = fields(v, &["items", "generation", "free_list_head", "len"])?;
    let items = array(f[0])?;
    if items.len() > crate::MAX_BODIES {
        return Err(invalid());
    }
    let generation = index(f[1])?;
    // Backend removal increments this value. Do not admit imminent overflow.
    if generation == u32::MAX {
        return Err(invalid());
    }
    let mut head = optional_index(f[2])?;
    let mut live = BTreeMap::new();
    let mut free = BTreeMap::new();
    for (i, entry) in items.iter().enumerate() {
        let e = entry.as_map().ok_or_else(invalid)?;
        if e.len() != 1 {
            return Err(invalid());
        }
        match text(&e[0].0)? {
            "Occupied" => {
                let f = fields(&e[0].1, &["generation", "value"])?;
                let g = index(f[0])?;
                if g > generation {
                    return Err(invalid());
                }
                live.insert((i as u32, g), f[1]);
            }
            "Free" => {
                free.insert(
                    i as u32,
                    optional_index(fields(&e[0].1, &["next_free"])?[0])?,
                );
            }
            _ => return Err(invalid()),
        }
    }
    if uint(f[3])? != live.len() as u64 {
        return Err(invalid());
    }
    // Removing from the bounded map detects cycles, occupied links and out-of-range links.
    while let Some(i) = head {
        head = free.remove(&i).ok_or_else(invalid)?;
    }
    if !free.is_empty() {
        return Err(invalid());
    }
    Ok(live)
}

pub(super) fn validate(bytes: &[u8], physical_dimension: Option<u8>) -> Result<()> {
    // Caller has already completed the allocation-free byte/depth/node preflight.
    let value: Value = ciborium::from_reader(bytes).map_err(|_| invalid())?;
    validate_value(&value)?;
    if let Some(dimension) = physical_dimension {
        crate::checkpoint_numeric::validate(&value, dimension)?;
        crate::checkpoint_body_policy::validate(&value, dimension)?;
        crate::checkpoint_mass::validate(&value, dimension)?;
        crate::checkpoint_membership::validate(&value)?;
        crate::checkpoint_contact_graph::validate(&value)?;
        crate::checkpoint_solver_buckets::validate(&value)?;
        crate::checkpoint_contact_cache::validate(&value, dimension)?;
        crate::checkpoint_broad_phase::validate(&value, dimension)?;
        crate::checkpoint_state_schema::validate(&value, dimension)?;
    }
    Ok(())
}
pub(super) fn validate_value(value: &Value) -> Result<()> {
    let root = array(value)?;
    if root.len() != 6 || uint(&root[0])? > 9_007_199_254_740_991 {
        return Err(invalid());
    }
    let capacity = uint(&root[1])?;
    if capacity == 0 || capacity > crate::MAX_BODIES as u64 {
        return Err(invalid());
    }
    let backend = &root[3];
    let bodies = arena(field(field(backend, "bodies")?, "bodies")?)?;
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let ids = root[2].as_map().ok_or_else(invalid)?;
    if ids.len() != bodies.len()
        || bodies.len() > capacity as usize
        || colliders.len() != bodies.len()
    {
        return Err(invalid());
    }
    let mut body_ids = BTreeMap::new();
    let mut names = BTreeSet::new();
    for (id, entry) in ids {
        let id = text(id)?;
        let entry = array(entry)?;
        if !crate::valid_id(id) || !names.insert(id) || entry.len() != 2 {
            return Err(invalid());
        }
        let h = handle(&entry[0])?;
        let body = bodies.get(&h).ok_or_else(invalid)?;
        let expected = match text(&entry[1])? {
            "Fixed" => "Fixed",
            "Dynamic" => "Dynamic",
            "Kinematic" => "KinematicVelocityBased",
            _ => return Err(invalid()),
        };
        if text(field(body, "body_type")?)? != expected || body_ids.insert(h, id).is_some() {
            return Err(invalid());
        }
    }
    let mut collider_ids = BTreeMap::new();
    for (h, body) in &bodies {
        let links = array(field(body, "colliders")?)?;
        if links.len() != 1 {
            return Err(invalid());
        }
        let ch = handle(&links[0])?;
        let collider = colliders.get(&ch).ok_or_else(invalid)?;
        if handle(field(field(collider, "parent")?, "handle")?)? != *h
            || collider_ids.insert(ch, body_ids[h]).is_some()
        {
            return Err(invalid());
        }
    }
    let retired = array(&root[5])?;
    if retired.len() > crate::MAX_BODIES {
        return Err(invalid());
    }
    let mut retired_set = BTreeSet::new();
    for v in retired {
        let h = raw_handle(v)?;
        if colliders.contains_key(&h) || !retired_set.insert(h) {
            return Err(invalid());
        }
    }
    let names = root[4].as_map().ok_or_else(invalid)?;
    if names.len() != collider_ids.len() + retired_set.len() {
        return Err(invalid());
    }
    let mut seen = BTreeSet::new();
    for (h, id) in names {
        let h = raw_handle(h)?;
        let id = text(id)?;
        if !crate::valid_id(id) || !seen.insert(h) {
            return Err(invalid());
        }
        match collider_ids.get(&h) {
            Some(expected) if *expected == id => (),
            None if retired_set.contains(&h) => (),
            _ => return Err(invalid()),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Command, Motion, UntrustedCheckpoint, tests::body};
    fn fixture() -> Value {
        let mut world = crate::two::World::new([0., 0.], 4).unwrap();
        world
            .apply(&[
                Command::Insert(body("save:first", Motion::Dynamic, [0., 0.])),
                Command::Insert(body("save:second", Motion::Fixed, [2., 0.])),
            ])
            .unwrap();
        let saved = world.checkpoint().unwrap();
        ciborium::from_reader(saved.payload()).unwrap()
    }
    fn at<'a>(v: &'a mut Value, path: &str) -> &'a mut Value {
        let mut v = v;
        for key in path.split('/') {
            v = if let Value::Array(a) = v {
                &mut a[key.parse::<usize>().unwrap()]
            } else {
                &mut v
                    .as_map_mut()
                    .unwrap()
                    .iter_mut()
                    .find(|(k, _)| k.as_text() == Some(key))
                    .unwrap()
                    .1
            };
        }
        v
    }
    fn check(value: &Value) -> Result<()> {
        let mut bytes = Vec::new();
        ciborium::into_writer(value, &mut bytes).unwrap();
        let wire = crate::checkpoint_wire::encode(2, &bytes).unwrap();
        UntrustedCheckpoint::read(wire.as_slice())
            .unwrap()
            .validate_body_storage()
    }
    #[test]
    fn storage_rejects_resealed_arena_corruption() {
        let original = fixture();
        check(&original).unwrap();
        for prefix in ["3/bodies/bodies", "3/colliders/colliders"] {
            for (suffix, new) in [
                ("len", Value::from(0)),
                ("generation", Value::from(u32::MAX)),
                ("free_list_head", Value::from(0)),
                ("free_list_head", Value::from(999)),
                ("free_list_head", Value::Null),
                ("items/2/Free/next_free", Value::from(2)),
                ("items/2/Free/next_free", Value::from(999)),
                ("items/2/Free/next_free", Value::Null),
                ("items/0/Occupied/generation", Value::from(1)),
            ] {
                let mut value = original.clone();
                *at(&mut value, &format!("{prefix}/{suffix}")) = new;
                assert_eq!(
                    check(&value).unwrap_err().code,
                    "PHYSICS_SAVE_STORAGE_INVALID",
                    "{prefix}/{suffix}"
                );
            }
            let mut value = original.clone();
            at(&mut value, prefix)
                .as_map_mut()
                .unwrap()
                .push((Value::from("len"), Value::from(2)));
            assert!(check(&value).is_err());
        }
    }
    #[test]
    fn storage_rejects_resealed_identity_and_parent_corruption() {
        let original = fixture();
        for (path, new) in [
            ("0", Value::from(9_007_199_254_740_992_u64)),
            ("1", Value::from(1)),
            ("2/save:first/0/index", Value::from(1)),
            ("2/save:first/0/generation", Value::from(1)),
            ("2/save:first/1", Value::from("Fixed")),
            (
                "3/bodies/bodies/items/0/Occupied/value/colliders/0/index",
                Value::from(1),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/parent/handle/index",
                Value::from(1),
            ),
            (
                "5",
                Value::Array(vec![Value::Array(vec![Value::from(0), Value::from(0)])]),
            ),
        ] {
            let mut value = original.clone();
            *at(&mut value, path) = new;
            assert!(check(&value).is_err(), "{path}");
        }
        let mut value = original.clone();
        let ids = at(&mut value, "2").as_map_mut().unwrap();
        ids[1].0 = ids[0].0.clone();
        assert!(check(&value).is_err());
        let mut value = original.clone();
        at(&mut value, "4").as_map_mut().unwrap()[0].1 = Value::from("save:wrong");
        assert!(check(&value).is_err());
    }
    #[test]
    fn storage_accepts_two_and_three_dimensional_slot_reuse() {
        macro_rules! exercise {
            ($module:ident,$position:expr) => {{
                let mut world = crate::$module::World::new($position, 4).unwrap();
                for motion in [Motion::Dynamic, Motion::Kinematic, Motion::Fixed] {
                    world
                        .apply(&[Command::Insert(body("save:reused", motion, $position))])
                        .unwrap();
                    let check_world = |world: &crate::$module::World| {
                        let saved = world.checkpoint().unwrap();
                        let before = world.work();
                        UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                            .unwrap()
                            .validate_physical_state()
                            .unwrap();
                        assert_eq!(world.work(), before);
                    };
                    check_world(&world);
                    world
                        .apply(&[Command::Remove {
                            id: "save:reused".into(),
                        }])
                        .unwrap();
                    check_world(&world);
                }
                world.step(0).unwrap();
                let saved = world.checkpoint().unwrap();
                UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                    .unwrap()
                    .validate_physical_state()
                    .unwrap();
            }};
        }
        exercise!(two, [0., 0.]);
        exercise!(three, [0., 0., 0.]);
    }
    fn physical(value: &Value, dimension: u8) -> Result<()> {
        let mut bytes = Vec::new();
        ciborium::into_writer(value, &mut bytes).unwrap();
        let wire = crate::checkpoint_wire::encode(dimension, &bytes).unwrap();
        UntrustedCheckpoint::read(wire.as_slice())
            .unwrap()
            .validate_physical_state()
    }
    #[test]
    fn physical_state_rejects_resealed_solver_and_numeric_corruption() {
        let original = fixture();
        physical(&original, 2).unwrap();
        let body = "3/bodies/bodies/items/0/Occupied/value";
        let collider = "3/colliders/colliders/items/0/Occupied/value";
        let cases = vec![
            ("3/integration_parameters/dt".into(), Value::Float(0.)),
            (
                "3/integration_parameters/num_solver_iterations".into(),
                Value::from(1000000),
            ),
            ("3/gravity/0".into(), Value::Float(1001.)),
            (
                format!("{body}/additional_solver_iterations"),
                Value::from(1000000),
            ),
            (
                format!("{body}/additional_pgs_iterations"),
                Value::from(1000000),
            ),
            (format!("{body}/damping/linear_damping"), Value::Float(-1.)),
            (format!("{body}/damping/angular_damping"), Value::Float(1.)),
            (format!("{body}/forces/gravity_scale"), Value::Float(1001.)),
            (format!("{body}/pos/position/rotation/re"), Value::Float(0.)),
            (
                format!("{body}/pos/next_position/rotation/im"),
                Value::Float(1.),
            ),
            (format!("{body}/vels/linvel/0"), Value::Float(1e100)),
            (format!("{body}/vels/linvel/0"), Value::Float(0.1)),
            (format!("{body}/soft_cluster"), Value::from(0)),
            (format!("{body}/soft_body/index"), Value::from(0)),
            (format!("{collider}/shape/Ball/radius"), Value::Float(-1.)),
            (format!("{collider}/shape/Ball/radius"), Value::Float(1001.)),
            (
                format!("{collider}/shape"),
                Value::Map(vec![(Value::from("Compound"), Value::Array(vec![]))]),
            ),
            (format!("{collider}/mprops/Density"), Value::Float(0.)),
            (format!("{collider}/material/friction"), Value::Float(-1.)),
            (format!("{collider}/material/restitution"), Value::Float(2.)),
            (
                format!("{collider}/material/friction_combine_rule"),
                Value::from("Max"),
            ),
            (
                format!("{collider}/parent/pos_wrt_parent/translation/0"),
                Value::Float(1001.),
            ),
            (format!("{collider}/pos/rotation/re"), Value::Float(0.)),
            (format!("{collider}/contact_skin"), Value::Float(1.)),
        ];
        for (path, new) in cases {
            let mut value = original.clone();
            *at(&mut value, &path) = new;
            assert!(physical(&value, 2).is_err(), "{path}");
        }
        let mut value = original.clone();
        let params = at(&mut value, "3/integration_parameters")
            .as_map_mut()
            .unwrap();
        params.push(params[0].clone());
        assert!(physical(&value, 2).is_err());
        physical(&original, 2).unwrap();
    }
    #[test]
    fn physical_state_accepts_configured_shapes_and_evolved_positions() {
        macro_rules! run {
            ($module:ident,$n:literal,$zero:expr,$position:expr,$orientation:expr,$shapes:expr) => {{
                let mut world = crate::$module::World::new($zero, 4).unwrap();
                for (i, shape) in $shapes.into_iter().enumerate() {
                    let mut b = body(&format!("save:shape{i}"), Motion::Dynamic, $position);
                    b.shape = shape;
                    world
                        .apply(&[Command::InsertConfigured(crate::BodyInit {
                            body: b,
                            orientation: $orientation,
                            velocity: $zero,
                            dynamics: Some(crate::DynamicsConfig {
                                gravity_scale: -0.5,
                                linear_damping: 0.3,
                            }),
                            collider: Some(crate::ColliderConfig {
                                offset: [0.25; $n],
                                mass: Some(3.),
                            }),
                        })])
                        .unwrap();
                }
                let mut p = $zero;
                p[0] = 9999.;
                let mut velocity = $zero;
                velocity[0] = 1000.;
                world
                    .apply(&[Command::InsertConfigured(crate::BodyInit {
                        body: body("save:moving", Motion::Kinematic, p),
                        orientation: $orientation,
                        velocity,
                        dynamics: None,
                        collider: None,
                    })])
                    .unwrap();
                for tick in 0..120 {
                    world.step(tick).unwrap();
                }
                assert!(world.read("save:moving").unwrap().position[0] > 10000.);
                let saved = world.checkpoint().unwrap();
                let before = world.read("save:moving").unwrap();
                let work = world.work();
                UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                    .unwrap()
                    .validate_physical_state()
                    .unwrap();
                assert_eq!(world.read("save:moving").unwrap(), before);
                assert_eq!(world.work(), work);
            }};
        }
        run!(
            two,
            2,
            [0., 0.],
            [0., 0.],
            crate::Orientation::Angle(0.7),
            [
                crate::Shape::Ball { radius: 0.5 },
                crate::Shape::Box {
                    half_extents: [0.5, 0.4]
                },
            ]
        );
        run!(
            three,
            3,
            [0., 0., 0.],
            [0., 0., 0.],
            crate::Orientation::Quaternion([0., 0.3, 0., 0.9539392]),
            [
                crate::Shape::Ball { radius: 0.5 },
                crate::Shape::Box {
                    half_extents: [0.5, 0.4, 0.3]
                },
                crate::Shape::Capsule {
                    half_height: 0.5,
                    radius: 0.3
                },
            ]
        );
    }
    #[test]
    fn physical_state_rejects_resealed_three_dimensional_geometry() {
        let mut world = crate::three::World::new([0., 0., 0.], 2).unwrap();
        let mut b = body("save:capsule", Motion::Dynamic, [0., 0., 0.]);
        b.shape = crate::Shape::Capsule {
            half_height: 0.5,
            radius: 0.3,
        };
        world.apply(&[Command::Insert(b)]).unwrap();
        let original: Value = ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
        physical(&original, 3).unwrap();
        for (path, new) in [
            (
                "3/bodies/bodies/items/0/Occupied/value/pos/position/rotation/3",
                Value::Float(0.),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/parent/pos_wrt_parent/rotation/0",
                Value::Float(1.),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/shape/Capsule/segment/a/0",
                Value::Float(1.),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/shape/Capsule/segment/b/1",
                Value::Float(-0.5),
            ),
        ] {
            let mut value = original.clone();
            *at(&mut value, path) = new;
            assert!(physical(&value, 3).is_err(), "{path}");
        }
        assert!(physical(&original, 2).is_err());
    }
    fn perturb_float(value: &mut Value) -> bool {
        match value {
            Value::Float(f) => {
                *f = f64::from(*f as f32 + 0.125);
                true
            }
            Value::Array(v) => v.iter_mut().any(perturb_float),
            Value::Map(v) => v.iter_mut().any(|(_, v)| perturb_float(v)),
            _ => false,
        }
    }
    #[test]
    fn derived_mass_rejects_resealed_two_dimensional_tensors_and_sources() {
        let original = fixture();
        physical(&original, 2).unwrap();
        let base = "3/bodies/bodies/items/0/Occupied/value";
        for name in [
            "world_com",
            "effective_inv_mass",
            "effective_world_inv_inertia",
            "local_mprops",
            "max_extent",
        ] {
            let mut value = original.clone();
            assert!(perturb_float(at(
                &mut value,
                &format!("{base}/mprops/{name}")
            )));
            assert_eq!(
                physical(&value, 2).unwrap_err().code,
                "PHYSICS_SAVE_MASS_INVALID",
                "{name}"
            );
        }
        for (path, new) in [
            (format!("{base}/mprops/flags"), Value::from(1)),
            (
                format!("{base}/mprops/additional_local_mprops"),
                Value::Map(vec![(Value::from("Mass"), Value::Float(1.))]),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/shape/Ball/radius".into(),
                Value::Float(0.75),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/mprops/Density".into(),
                Value::Float(2.),
            ),
            (
                "3/colliders/colliders/items/0/Occupied/value/pos/translation/0".into(),
                Value::Float(2.),
            ),
        ] {
            let mut value = original.clone();
            *at(&mut value, &path) = new;
            assert_eq!(
                physical(&value, 2).unwrap_err().code,
                "PHYSICS_SAVE_MASS_INVALID",
                "{path}"
            );
        }
        // A never-stepped insertion has a zero extent only while COLLIDERS is pending.
        let mut value = original.clone();
        let changes = at(&mut value, &format!("{base}/changes"));
        *changes = Value::from(uint(changes).unwrap() & !8);
        assert_eq!(
            physical(&value, 2).unwrap_err().code,
            "PHYSICS_SAVE_MASS_INVALID"
        );
    }
    #[test]
    fn derived_mass_rejects_resealed_three_dimensional_inertia_and_mass() {
        let mut world = crate::three::World::new([0., 0., 0.], 1).unwrap();
        let mut b = body("save:mass", Motion::Dynamic, [0., 0., 0.]);
        b.shape = crate::Shape::Box {
            half_extents: [0.2, 0.7, 0.9],
        };
        world
            .apply(&[
                Command::Insert(b),
                Command::ColliderConfig {
                    id: "save:mass".into(),
                    offset: [0.3, 0.5, 0.1],
                    mass: Some(4.),
                },
            ])
            .unwrap();
        world.step(0).unwrap();
        let original: Value = ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
        physical(&original, 3).unwrap();
        for name in [
            "local_mprops/inv_mass",
            "local_mprops/inv_principal_inertia",
            "local_mprops/principal_inertia_local_frame",
            "local_mprops/local_com",
            "effective_world_inv_inertia",
            "effective_inv_mass",
            "world_com",
            "max_extent",
        ] {
            let mut value = original.clone();
            assert!(perturb_float(at(
                &mut value,
                &format!("3/bodies/bodies/items/0/Occupied/value/mprops/{name}")
            )));
            assert_eq!(
                physical(&value, 3).unwrap_err().code,
                "PHYSICS_SAVE_MASS_INVALID",
                "{name}"
            );
        }
        let mut value = original.clone();
        *at(
            &mut value,
            "3/colliders/colliders/items/0/Occupied/value/mprops/Mass",
        ) = Value::Float(8.);
        assert_eq!(
            physical(&value, 3).unwrap_err().code,
            "PHYSICS_SAVE_MASS_INVALID"
        );
    }
    #[test]
    fn derived_mass_accepts_live_configuration_and_pose_updates() {
        macro_rules! run {
            ($module:ident,$n:literal,$orientation:expr) => {{
                let mut world = crate::$module::World::new([0.; $n], 1).unwrap();
                let mut b = body("save:updates", Motion::Dynamic, [0.; $n]);
                b.sensor = true;
                world.apply(&[Command::Insert(b)]).unwrap();
                for tick in 0..12 {
                    world
                        .apply(&[
                            Command::ColliderConfig {
                                id: "save:updates".into(),
                                offset: [tick as f32 * 0.2; $n],
                                mass: Some(1. + tick as f32),
                            },
                            Command::Pose {
                                id: "save:updates".into(),
                                position: [tick as f32; $n],
                                orientation: $orientation,
                            },
                        ])
                        .unwrap();
                    for after_step in [false, true] {
                        if after_step {
                            world.step(tick).unwrap();
                        }
                        let saved = world.checkpoint().unwrap();
                        let before = world.work();
                        UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                            .unwrap()
                            .validate_physical_state()
                            .unwrap();
                        assert_eq!(world.work(), before);
                    }
                }
            }};
        }
        run!(two, 2, crate::Orientation::Angle(0.7));
        run!(
            three,
            3,
            crate::Orientation::Quaternion([0., 0.3, 0., 0.9539392])
        );
    }
    #[test]
    fn membership_rejects_resealed_queue_corruption() {
        let original = fixture();
        physical(&original, 2).unwrap();
        for name in ["3/bodies/modified_bodies", "3/colliders/modified_colliders"] {
            for mutate in 0..4 {
                let mut value = original.clone();
                let q = at(&mut value, name).as_array_mut().unwrap()[0]
                    .as_array_mut()
                    .unwrap();
                match mutate {
                    0 => q.push(q[0].clone()),
                    1 => {
                        *at(&mut q[0], "index") = Value::from(999);
                    }
                    2 => {
                        *at(&mut q[0], "generation") = Value::from(999);
                    }
                    _ => {
                        q.pop();
                    }
                }
                assert_eq!(
                    physical(&value, 2).unwrap_err().code,
                    "PHYSICS_SAVE_MEMBERSHIP_INVALID",
                    "{name}/{mutate}"
                );
            }
        }
        let mut value = original.clone();
        let h = at(&mut value, "3/colliders/modified_colliders")
            .as_array()
            .unwrap()[0]
            .as_array()
            .unwrap()[0]
            .clone();
        at(&mut value, "3/colliders/removed_colliders")
            .as_array_mut()
            .unwrap()
            .push(h);
        assert_eq!(
            physical(&value, 2).unwrap_err().code,
            "PHYSICS_SAVE_MEMBERSHIP_INVALID"
        );
    }
    fn island_fixture() -> Value {
        let mut world = crate::two::World::new([0., 0.], 2).unwrap();
        world
            .apply(&[
                Command::Insert(body("save:island0", Motion::Dynamic, [0., 0.])),
                Command::Insert(body("save:island1", Motion::Dynamic, [5., 0.])),
            ])
            .unwrap();
        world.step(0).unwrap();
        ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap()
    }
    #[test]
    fn membership_rejects_resealed_island_indices_and_free_slots() {
        let original = island_fixture();
        physical(&original, 2).unwrap();
        for (path, new) in [
            ("3/islands/islands/n", Value::from(999)),
            ("3/islands/awake_island", Value::from(999)),
            ("3/islands/free_islands", Value::Array(vec![Value::from(0)])),
            ("3/islands/islands/v/0/bodies/0/index", Value::from(999)),
            ("3/islands/persistent/islands/n", Value::from(999)),
            (
                "3/islands/persistent/free_islands",
                Value::Array(vec![Value::from(0)]),
            ),
            ("3/islands/persistent/split_island", Value::from(999)),
            (
                "3/bodies/bodies/items/0/Occupied/value/ids/active_set_id",
                Value::from(999),
            ),
            (
                "3/bodies/bodies/items/0/Occupied/value/ids/active_island_id",
                Value::from(999),
            ),
            (
                "3/bodies/bodies/items/0/Occupied/value/ids/island_index",
                Value::from(999),
            ),
            (
                "3/bodies/bodies/items/0/Occupied/value/ids/island_id",
                Value::from(999),
            ),
        ] {
            let mut value = original.clone();
            *at(&mut value, path) = new;
            assert_eq!(
                physical(&value, 2).unwrap_err().code,
                "PHYSICS_SAVE_MEMBERSHIP_INVALID",
                "{path}"
            );
        }
        for base in [
            "3/islands/islands/v/0/bodies",
            "3/islands/persistent/islands/v/0/bodies",
        ] {
            let mut value = original.clone();
            let members = at(&mut value, base).as_array_mut().unwrap();
            members.push(members[0].clone());
            assert_eq!(
                physical(&value, 2).unwrap_err().code,
                "PHYSICS_SAVE_MEMBERSHIP_INVALID"
            );
        }
        let mut value = original.clone();
        *at(
            &mut value,
            "3/bodies/bodies/items/0/Occupied/value/ids/island_id",
        ) = Value::from(u32::MAX);
        *at(
            &mut value,
            "3/bodies/bodies/items/0/Occupied/value/ids/island_index",
        ) = Value::from(u32::MAX);
        // Removing the reverse reference cannot hide an occupied membership.
        assert_eq!(
            physical(&value, 2).unwrap_err().code,
            "PHYSICS_SAVE_MEMBERSHIP_INVALID"
        );
    }
    #[test]
    fn membership_accepts_sleep_wake_removal_and_slot_reuse() {
        macro_rules! run {
            ($module:ident,$n:literal) => {{
                let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
                world
                    .apply(&[
                        Command::Insert(body("save:first", Motion::Dynamic, [0.; $n])),
                        Command::Insert(body("save:second", Motion::Dynamic, [5.; $n])),
                    ])
                    .unwrap();
                let check = |w: &crate::$module::World| {
                    let saved = w.checkpoint().unwrap();
                    let before = w.work();
                    UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                        .unwrap()
                        .validate_physical_state()
                        .unwrap();
                    assert_eq!(w.work(), before);
                };
                check(&world);
                for tick in 0..240 {
                    world.step(tick).unwrap();
                }
                let value: Value =
                    ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
                let backend = &array(&value).unwrap()[3];
                for body in arena(field(field(backend, "bodies").unwrap(), "bodies").unwrap())
                    .unwrap()
                    .values()
                {
                    assert_eq!(
                        field(field(body, "activation").unwrap(), "sleeping")
                            .unwrap()
                            .as_bool(),
                        Some(true)
                    );
                }
                check(&world);
                world
                    .apply(&[Command::Impulse {
                        id: "save:first".into(),
                        value: [1.; $n],
                    }])
                    .unwrap();
                check(&world);
                world
                    .apply(&[Command::Remove {
                        id: "save:second".into(),
                    }])
                    .unwrap();
                check(&world);
                world
                    .apply(&[Command::Insert(body(
                        "save:second",
                        Motion::Dynamic,
                        [5.; $n],
                    ))])
                    .unwrap();
                check(&world);
                world.step(240).unwrap();
                check(&world);
                // Remove an already-contacting pair before a step as well.
                world
                    .apply(&[Command::Pose {
                        id: "save:second".into(),
                        position: [0.; $n],
                        orientation: if $n == 2 {
                            crate::Orientation::Angle(0.)
                        } else {
                            crate::Orientation::Quaternion([0., 0., 0., 1.])
                        },
                    }])
                    .unwrap();
                world.step(241).unwrap();
                check(&world);
                world
                    .apply(&[Command::Remove {
                        id: "save:first".into(),
                    }])
                    .unwrap();
                check(&world);
                world.step(242).unwrap();
                check(&world);
            }};
        }
        run!(two, 2);
        run!(three, 3);
    }
}
