use super::*;

#[test]
fn verified_hash_reuse_preserves_mismatch_budget_revision_and_pressure() {
    let root = std::env::temp_dir().join(format!("animation-frame-hash-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("source.json"), b"first").unwrap();
    let expected = format!("{:x}", Sha256::digest(b"first"));
    for repeats in [1, 4, 8] {
        let frame = FrameReads::begin().unwrap();
        VERIFIED_DIGESTS.with(|c| c.set(0));
        for _ in 0..repeats {
            assert_eq!(
                crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5)
                    .unwrap(),
                b"first"
            );
        }
        assert_eq!(VERIFIED_DIGESTS.with(|c| c.get()), 1);
        assert!(
            crate::animation_snapshot::read_verified(&root, "source.json", &"0".repeat(64), 5)
                .is_err()
        );
        assert!(
            crate::animation_snapshot::read_verified(&root, "source.json", &expected, 4).is_err()
        );
        assert!(crate::animation_snapshot::read_verified(&root, "source.json", "bad", 5).is_err());
        assert_eq!(VERIFIED_DIGESTS.with(|c| c.get()), 1);
        frame.verify().unwrap();
        assert_eq!(VERIFIED_DIGESTS.with(|c| c.get()), 1);
    }
    let frame = FrameReads::begin().unwrap();
    crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5).unwrap();
    std::fs::write(root.join("source.json"), b"other").unwrap();
    assert!(frame.verify().is_err());
    let frame = FrameReads::begin().unwrap();
    assert!(crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5).is_err());
    drop(frame);
    for disabled in [false, true] {
        std::fs::write(root.join("source.json"), b"first").unwrap();
        ENABLED.with(|v| v.set(!disabled));
        let frame = FrameReads::begin().unwrap();
        if !disabled {
            CACHE.with(|s| s.borrow_mut().as_mut().unwrap().bytes = MAX_BYTES);
        }
        crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5).unwrap();
        std::fs::write(root.join("source.json"), b"other").unwrap();
        let read = crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5);
        let verify = frame.verify();
        ENABLED.with(|v| v.set(true));
        assert!(read.is_err() && verify.is_err());
    }
    assert!(crate::animation_snapshot::read_verified(&root, "source.json", &expected, 5).is_err());
    std::fs::remove_dir_all(root).unwrap();
}
