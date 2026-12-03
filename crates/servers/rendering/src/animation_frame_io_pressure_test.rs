use super::*;
use serde_json::json;

#[test]
#[ignore = "requires isolated pressure fixture output directory"]
fn frame_read_pressure_and_inventory_are_fail_closed() {
    let output = PathBuf::from(std::env::var("AIGAME_FRAME_PRESSURE_OUTPUT").unwrap());
    let root = output.join("fixture");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("full.bin"), vec![7; MAX_BYTES]).unwrap();
    std::fs::write(root.join("spill.bin"), b"first").unwrap();
    let mut records = Vec::new();
    for mode in ["unchanged", "changed", "missing", "reread-changed"] {
        let frame = FrameReads::begin().unwrap();
        assert_eq!(read(&root, "full.bin", MAX_BYTES).unwrap().len(), MAX_BYTES);
        assert_eq!(read(&root, "spill.bin", 5).unwrap(), b"first");
        let (retained, entries) = CACHE.with(|slot| {
            let cache = slot.borrow();
            let cache = cache.as_ref().unwrap();
            (cache.bytes, cache.files.len())
        });
        assert!(retained <= MAX_BYTES && entries <= MAX_FILES);
        let mut repeat_rejected = false;
        match mode {
            "changed" | "reread-changed" => {
                std::fs::write(root.join("spill.bin"), b"other").unwrap()
            }
            "missing" => {
                std::fs::rename(root.join("spill.bin"), root.join("spill.withheld")).unwrap()
            }
            _ => assert_eq!(read(&root, "spill.bin", 5).unwrap(), b"first"),
        }
        if mode == "reread-changed" {
            repeat_rejected = read(&root, "spill.bin", 5).is_err();
        }
        let result = frame.verify();
        if mode == "missing" {
            std::fs::rename(root.join("spill.withheld"), root.join("spill.bin")).unwrap();
        } else {
            std::fs::write(root.join("spill.bin"), b"first").unwrap();
        }
        let passed = if mode == "unchanged" {
            result.is_ok()
        } else {
            result.is_err() && (mode != "reread-changed" || repeat_rejected)
        };
        records.push(json!({"case":mode,"passed":passed,"verifyError":result.err(),"repeatRejected":repeat_rejected,"retainedBytes":retained,"inventoryEntries":entries}));
        assert!(CACHE.with(|slot| slot.borrow().is_none()));
    }
    for index in 0..=MAX_FILES {
        std::fs::write(root.join(format!("file-{index}.bin")), b"a").unwrap();
    }
    for overflow in [false, true] {
        let frame = FrameReads::begin().unwrap();
        for index in 0..MAX_FILES {
            assert_eq!(read(&root, &format!("file-{index}.bin"), 1).unwrap(), b"a");
        }
        assert_eq!(read(&root, "file-0.bin", 1).unwrap(), b"a");
        let extra = if overflow {
            read(&root, &format!("file-{MAX_FILES}.bin"), 1).err()
        } else {
            None
        };
        let entries = CACHE.with(|slot| slot.borrow().as_ref().unwrap().files.len());
        assert_eq!(entries, MAX_FILES);
        let result = frame.verify();
        let expected = "ANIMATION_FRAME_DEPENDENCY_BUDGET_EXCEEDED";
        let passed = if overflow {
            extra.as_deref() == Some(expected)
                && result.as_ref().err().map(String::as_str) == Some(expected)
        } else {
            result.is_ok()
        };
        records.push(json!({"case":if overflow {"entry-overflow"} else {"entry-boundary"},"passed":passed,"readError":extra,"verifyError":result.err(),"inventoryEntries":entries}));
    }
    let frame = FrameReads::begin().unwrap();
    read(&root, &format!("file-{MAX_FILES}.bin"), 1).unwrap();
    drop(frame);
    assert!(CACHE.with(|slot| slot.borrow().is_none()));
    let frame = FrameReads::begin().unwrap();
    read(&root, &format!("file-{MAX_FILES}.bin"), 1).unwrap();
    frame.verify().unwrap();
    std::fs::write(
        output.join("pressure.json"),
        serde_json::to_vec_pretty(&records).unwrap(),
    )
    .unwrap();
    assert!(
        records.iter().all(|r| r["passed"] == true),
        "Pressure allowed an unverified dependency; see pressure.json"
    );
}
