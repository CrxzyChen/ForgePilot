use crate::checkpoint_solver_bucket_tests::{at, fixture};
use crate::{Command, Motion, UntrustedCheckpoint, tests::body};
use ciborium::Value;
use sha2::{Digest, Sha256};

#[test]
fn external_restore_preserves_full_world_across_contact_and_slot_reuse() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut live = crate::$module::World::new([0.; $n], 3).unwrap();
            let mut p = [0.; $n];
            p[0] = 0.8;
            let fixed = body("candidate:wall", Motion::Fixed, p);
            live.apply(&[
                Command::Insert(body("candidate:ball", Motion::Dynamic, [0.; $n])),
                Command::Insert(fixed.clone()),
            ])
            .unwrap();
            for tick in 0..64 {
                if tick % 16 == 8 {
                    live.apply(&[Command::Remove {
                        id: "candidate:wall".into(),
                    }])
                    .unwrap();
                }
                if tick % 16 == 9 {
                    live.apply(&[Command::Insert(fixed.clone())]).unwrap();
                }
                let before = live.checkpoint().unwrap();
                let bytes = before.encode_untrusted().unwrap();
                assert_eq!(&bytes[..8], b"AIGPHYS2");
                let input = UntrustedCheckpoint::read(bytes.as_slice()).unwrap();
                let mut restored = crate::$module::World::restore_untrusted(&input).unwrap();
                assert_eq!(restored.checkpoint().unwrap(), before);
                assert_eq!(live.checkpoint().unwrap(), before);
                assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
                assert_eq!(
                    live.read("candidate:ball").unwrap(),
                    restored.read("candidate:ball").unwrap()
                );
                assert_eq!(live.checkpoint().unwrap(), restored.checkpoint().unwrap());
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

#[test]
fn external_restore_rejects_legacy_dimension_corruption_and_noncanonical_state() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        let saved = crate::checkpoint::capture(dim, &original).unwrap();
        let mut legacy = saved.encode_untrusted().unwrap();
        legacy[7] = b'1';
        let mut old_digest = Sha256::new();
        old_digest.update(b"native-physics-save/1;rapier/0.36.0");
        old_digest.update([dim]);
        old_digest.update(saved.payload());
        legacy[13..45].copy_from_slice(&old_digest.finalize());
        assert!(UntrustedCheckpoint::read(legacy.as_slice()).is_err());
        let encoded = saved.encode_untrusted().unwrap();
        let input = UntrustedCheckpoint::read(encoded.as_slice()).unwrap();
        let wrong = if dim == 2 {
            crate::three::World::restore_untrusted(&input).err()
        } else {
            crate::two::World::restore_untrusted(&input).err()
        };
        assert_eq!(wrong.unwrap().code, "PHYSICS_CHECKPOINT_DIMENSION");
        for noncanonical in [false, true] {
            let mut value = original.clone();
            if noncanonical {
                at(&mut value, "3").as_map_mut().unwrap().reverse();
            } else {
                *at(&mut value, "3/islands/active_set_epoch") = Value::from(u64::MAX);
            }
            let mut payload = Vec::new();
            ciborium::into_writer(&value, &mut payload).unwrap();
            let bytes = crate::checkpoint_wire::encode(dim, &payload).unwrap();
            let input = UntrustedCheckpoint::read(bytes.as_slice()).unwrap();
            if noncanonical {
                input.validate_physical_state().unwrap();
            }
            let err = if dim == 2 {
                crate::two::World::restore_untrusted(&input).err()
            } else {
                crate::three::World::restore_untrusted(&input).err()
            }
            .unwrap();
            if noncanonical {
                assert_eq!(err.code, "PHYSICS_SAVE_NONCANONICAL");
            }
        }
    }
}
