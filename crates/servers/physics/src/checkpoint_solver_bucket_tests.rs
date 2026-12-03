use crate::checkpoint_storage::{array, field, uint};
use crate::{Command, Motion, UntrustedCheckpoint, tests::body};
use ciborium::Value;

fn erase_graph(v: &mut Value) {
    for bucket in at(v, "3/narrow_phase/solver_contact_graph/buckets")
        .as_array_mut()
        .unwrap()
    {
        bucket.as_array_mut().unwrap().clear();
    }
    for kind in ["manifolds", "solver_clusters"] {
        for m in at(
            v,
            &format!("3/narrow_phase/contact_graph/graph/edges/0/weight/contacts/Rigid/{kind}"),
        )
        .as_array_mut()
        .unwrap()
        {
            *at(m, "data/graph_pos") = Value::from(u32::MAX);
        }
    }
}

#[test]
fn invalidated_solver_hints_reject_nonzero_count_without_dynamic_bit() {
    for dim in [2, 3] {
        for field in [
            "solver_graph_valid",
            "solver_graph_epoch",
            "solver_graph_mb_epoch",
        ] {
            let mut v = fixture(dim, false);
            let target = at(&mut v, &format!("3/narrow_phase/{field}"));
            *target = if field == "solver_graph_valid" {
                Value::Bool(false)
            } else {
                Value::from(uint(target).unwrap() as u32 ^ 1)
            };
            *at(&mut v, "3/narrow_phase/pair_solver_hints/0") = Value::from(1);
            erase_graph(&mut v);
            assert_eq!(
                check(&v, dim).unwrap_err().code,
                "PHYSICS_SAVE_SOLVER_BUCKET_INVALID",
                "{dim}: {field}"
            );
        }
    }
}

#[test]
fn invalidated_solver_hints_preserve_internal_continuation() {
    macro_rules! run {
        ($module:ident, $dim:literal) => {{
            for zero_count in [false, true] {
                let original = fixture($dim, false);
                let mut v = original.clone();
                *at(&mut v, "3/narrow_phase/solver_graph_valid") = Value::Bool(false);
                if zero_count {
                    *at(&mut v, "3/narrow_phase/pair_solver_hints/0") = Value::from(0);
                    erase_graph(&mut v);
                }
                check(&v, $dim).unwrap();
                let mut actual =
                    crate::$module::World::restore(&crate::checkpoint::capture($dim, &v).unwrap())
                        .unwrap();
                let mut reference = crate::$module::World::restore(
                    &crate::checkpoint::capture($dim, &original).unwrap(),
                )
                .unwrap();
                for tick in 1..33 {
                    assert_eq!(actual.step(tick).unwrap(), reference.step(tick).unwrap());
                    for id in ["bucket:a", "bucket:b"] {
                        assert_eq!(actual.read(id).unwrap(), reference.read(id).unwrap());
                    }
                    check(
                        &ciborium::from_reader(actual.checkpoint().unwrap().payload()).unwrap(),
                        $dim,
                    )
                    .unwrap();
                }
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

pub(super) fn at<'a>(mut v: &'a mut Value, path: &str) -> &'a mut Value {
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
pub(super) fn check(value: &Value, dim: u8) -> crate::Result<()> {
    let mut bytes = Vec::new();
    ciborium::into_writer(value, &mut bytes).unwrap();
    let wire = crate::checkpoint_wire::encode(dim, &bytes).unwrap();
    UntrustedCheckpoint::read(wire.as_slice())
        .unwrap()
        .validate_physical_state()
}
pub(super) fn fixture(dim: u8, fixed: bool) -> Value {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
            let mut p = [0.; $n];
            p[0] = 0.8;
            world
                .apply(&[
                    Command::Insert(body("bucket:a", Motion::Dynamic, [0.; $n])),
                    Command::Insert(body(
                        "bucket:b",
                        if fixed {
                            Motion::Fixed
                        } else {
                            Motion::Dynamic
                        },
                        p,
                    )),
                ])
                .unwrap();
            world.step(0).unwrap();
            ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap()
        }};
    }
    if dim == 2 {
        run!(two, 2)
    } else {
        run!(three, 3)
    }
}

#[test]
fn solver_buckets_reject_resealed_references_masks_and_missing_constraints() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        check(&original, dim).unwrap();
        let mut probe = original.clone();
        let buckets = at(&mut probe, "3/narrow_phase/solver_contact_graph/buckets")
            .as_array()
            .unwrap();
        let color = buckets
            .iter()
            .position(|b| !b.as_array().unwrap().is_empty())
            .unwrap();
        let entry = &buckets[color].as_array().unwrap()[0];
        let edge = uint(field(entry, "edge").unwrap()).unwrap();
        let ordinal = uint(field(entry, "manifold").unwrap()).unwrap();
        let pair = format!("3/narrow_phase/contact_graph/graph/edges/{edge}/weight/contacts/Rigid");
        let kind = if array(field(at(&mut probe, &pair), "solver_clusters").unwrap())
            .unwrap()
            .is_empty()
        {
            "manifolds"
        } else {
            "solver_clusters"
        };
        let data = format!("{pair}/{kind}/{ordinal}/data");
        let bucket = format!("3/narrow_phase/solver_contact_graph/buckets/{color}");
        for (path, value) in [
            (format!("{bucket}/0/edge"), Value::from(999)),
            (format!("{bucket}/0/manifold"), Value::from(999)),
            (format!("{data}/graph_pos"), Value::from(999)),
            (format!("{data}/solver_color"), Value::from(128)),
            (format!("{data}/solver_body_ids/0"), Value::from(8191)),
            (
                "3/narrow_phase/body_solver_color_masks/0".into(),
                Value::from(0),
            ),
            ("3/narrow_phase/force_event_pos/0".into(), Value::from(999)),
        ] {
            let mut v = original.clone();
            *at(&mut v, &path) = value;
            assert_eq!(
                check(&v, dim).unwrap_err().code,
                "PHYSICS_SAVE_SOLVER_BUCKET_INVALID",
                "{dim}: {path}"
            );
        }
        let mut v = original.clone();
        at(&mut v, "3/narrow_phase/solver_contact_graph/buckets")
            .as_array_mut()
            .unwrap()
            .pop();
        assert!(check(&v, dim).is_err());
        let mut v = original.clone();
        let b = at(&mut v, &bucket).as_array_mut().unwrap();
        b.push(b[0].clone());
        assert!(check(&v, dim).is_err());
        let mut v = original.clone();
        at(&mut v, &bucket).as_array_mut().unwrap().clear();
        *at(&mut v, &format!("{data}/graph_pos")) = Value::from(u32::MAX);
        assert_eq!(
            check(&v, dim).unwrap_err().code,
            "PHYSICS_SAVE_SOLVER_BUCKET_INVALID",
            "{dim}: mutually erased constraint"
        );
    }
}

#[test]
fn solver_buckets_accept_high_bit_static_contact_masks() {
    for dim in [2, 3] {
        let mut v = fixture(dim, true);
        check(&v, dim).unwrap();
        let masks = at(&mut v, "3/narrow_phase/body_solver_color_masks")
            .as_array()
            .unwrap();
        assert!(masks.iter().any(|m| matches!(m, Value::Tag(2, _))));
        let index = masks
            .iter()
            .position(|m| matches!(m, Value::Tag(2, _)))
            .unwrap();
        // A positive u128 bignum with the wrong high bit still has a valid checksum.
        let mut bytes = vec![0; 16];
        bytes[0] = 0x40;
        *at(
            &mut v,
            &format!("3/narrow_phase/body_solver_color_masks/{index}"),
        ) = Value::Tag(2, Box::new(Value::Bytes(bytes)));
        assert_eq!(
            check(&v, dim).unwrap_err().code,
            "PHYSICS_SAVE_SOLVER_BUCKET_INVALID"
        );
    }
}

#[test]
fn solver_hints_reject_joint_erasure_of_hint_and_bucket_membership() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        for hint in [0u32, 1, 0x8000] {
            let mut v = original.clone();
            *at(&mut v, "3/narrow_phase/pair_solver_hints/0") = Value::from(hint);
            for bucket in at(&mut v, "3/narrow_phase/solver_contact_graph/buckets")
                .as_array_mut()
                .unwrap()
            {
                bucket.as_array_mut().unwrap().clear();
            }
            for kind in ["manifolds", "solver_clusters"] {
                let path = format!(
                    "3/narrow_phase/contact_graph/graph/edges/0/weight/contacts/Rigid/{kind}"
                );
                for m in at(&mut v, &path).as_array_mut().unwrap() {
                    *at(m, "data/graph_pos") = Value::from(u32::MAX);
                }
            }
            assert_eq!(
                check(&v, dim).unwrap_err().code,
                "PHYSICS_SAVE_SOLVER_BUCKET_INVALID",
                "{dim}: hint={hint}"
            );
        }
    }
}

#[test]
fn solver_colors_reject_coherent_ownership_transfer_to_unrelated_body() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 3).unwrap();
            let mut near = [0.; $n]; near[0] = 0.8;
            let mut far = [0.; $n]; far[0] = 10.;
            world.apply(&[
                Command::Insert(body("owner:a", Motion::Dynamic, [0.; $n])),
                Command::Insert(body("owner:b", Motion::Dynamic, near)),
                Command::Insert(body("owner:unrelated", Motion::Dynamic, far)),
            ]).unwrap();
            world.step(0).unwrap();
            let mut v: Value = ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
            check(&v, $n).unwrap();
            let owner = "3/narrow_phase/contact_graph/graph/edges/0/weight/contacts/Rigid/solver_color_bodies/0";
            let old = uint(at(&mut v, owner)).unwrap() as usize;
            let masks = at(&mut v, "3/narrow_phase/body_solver_color_masks").as_array_mut().unwrap();
            let bit = masks[old].clone();
            masks.resize(3, Value::from(0)); masks[2] = bit; masks[old] = Value::from(0);
            *at(&mut v, owner) = Value::from(2);
            assert_eq!(check(&v, $n).unwrap_err().code, "PHYSICS_SAVE_SOLVER_BUCKET_INVALID");
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
