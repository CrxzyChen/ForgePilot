use super::*;

fn active() -> Value {
    json!({"status":"PENDING_READBACK"})
}
fn pair(start: u64, end: u64) -> Vec<u8> {
    [start.to_le_bytes(), end.to_le_bytes()].concat()
}

#[test]
fn dense_compute_slots_ignore_manual_dropped_and_unwired_frames_through_capacity() {
    let mut c = Capture::default();
    let mut rows = Vec::new();
    for slot in 0..4200 {
        // A dropped command encoder must not reserve a query pair.
        c.pending.set(3);
        c.reset_pending();
        assert_eq!(c.slots, slot);
        let mut manual = json!({"status":"NOT_ACTIVE"});
        c.submitted(&mut manual);
        assert_eq!(manual["computeDuration"]["status"], "NOT_ACTIVE");
        assert_eq!(c.slots, slot);
        let mut incomplete = active();
        c.pending.set(1);
        c.submitted(&mut incomplete);
        assert_eq!(incomplete["computeDuration"]["status"], "NOT_CAPTURED");
        assert_eq!(c.slots, slot);
        let mut automatic = active();
        c.pending.set(3);
        c.submitted(&mut automatic);
        assert_eq!(automatic["computeDuration"]["slot"], slot);
        assert_eq!(c.slots, slot + 1);
        automatic["status"] = json!("MEASURED");
        rows.extend([json!({"exposure":manual}), json!({"exposure":automatic})]);
    }
    let bytes = pair(u64::MAX - 100, u64::MAX - 50).repeat(4200);
    decode(Some(&bytes), 2., &mut rows, 4200).unwrap();
    assert_eq!(rows[8193]["exposure"]["computeDuration"]["slot"], 4096);
    assert_eq!(
        rows[8399]["exposure"]["computeDuration"]["rawStart"],
        (u64::MAX - 100).to_string()
    );
    assert_eq!(
        rows[8399]["exposure"]["computeDuration"]["computePassSpanMs"],
        0.0001
    );
    let report = c.report(&rows, "MEASURED", 4200, 67200);
    assert_eq!(report["measured"], 4200);
    assert_eq!(report["inactive"], 4200);
    assert_eq!(report["queryPairs"], 4200);
    assert_eq!(report["resolveBytes"], 67200);
    assert_eq!(report["readbackBytes"], 67200);
    assert_eq!(timestamp_slot(4096), (2, 0));
}

#[test]
fn compute_decode_rejects_missing_duplicate_reordered_unwritten_and_bad_timestamps() {
    let mut c = Capture::default();
    let mut source = active();
    c.pending.set(3);
    c.submitted(&mut source);
    source["status"] = json!("MEASURED");
    let row = json!({"exposure":source});
    let bytes = pair(10, 20);
    for period in [0., -1., f64::NAN, f64::INFINITY] {
        assert!(decode(Some(&bytes), period, &mut [row.clone()], 1).is_err());
    }
    assert!(decode(None, 1., &mut [row.clone()], 1).is_err());
    assert!(decode(Some(&bytes[..15]), 1., &mut [row.clone()], 1).is_err());
    assert!(decode(Some(&pair(20, 10)), 1., &mut [row.clone()], 1).is_err());
    assert!(
        decode(
            Some(&bytes.repeat(2)),
            1.,
            &mut [row.clone(), row.clone()],
            2
        )
        .is_err()
    );
    for slot in [1, u64::MAX] {
        let mut wrong = row.clone();
        wrong["exposure"]["computeDuration"]["slot"] = json!(slot);
        assert!(decode(Some(&bytes), 1., &mut [wrong], 1).is_err());
    }
    let mut inactive = row.clone();
    inactive["exposure"]["status"] = json!("NOT_ACTIVE");
    assert!(decode(Some(&bytes), 1., &mut [inactive], 1).is_err());
    let mut skipped = vec![
        json!({"exposure":{"status":"NOT_ACTIVE","computeDuration":{"status":"NOT_ACTIVE"}}}),
        json!({"exposure":{"status":"MEASURED","computeDuration":{"status":"NOT_CAPTURED"}}}),
    ];
    decode(None, 1., &mut skipped, 0).unwrap();
    assert_eq!(
        Capture::default().report(&skipped, "MEASURED", 8, 0)["status"],
        "NOT_CAPTURED"
    );
    assert!(decode(Some(&bytes), 1., &mut skipped, 1).is_err());
    assert!(remaining(Instant::now() - std::time::Duration::from_millis(1)).is_err());
}
