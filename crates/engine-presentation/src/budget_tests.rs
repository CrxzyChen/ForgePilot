use super::*;
#[test]
fn player_delivery_error_bound_preserves_large_commit_receipt() {
    let error = json!({"version":"player-delivery-rejection/1","simulationCommitted":true,
        "identity":{"tick":1},"persistenceReceipt":{"detail":"x".repeat(16384)}})
    .to_string();
    assert!(error.len() > 16 * 1024);
    assert_eq!(bound_error(error.clone()), error);
    assert!(bound_error("x".repeat(32768)).len() < 8192);
}
#[test]
fn player_delivery_charge_counts_reserved_value_capacity_and_exact_boundary() {
    let mut array = Vec::with_capacity(128);
    array.push(json!(1));
    let value = Value::Array(array);
    let mut charge = Charge::new(OUTPUT_BYTES);
    charge.value(&value, 0).unwrap();
    assert!(charge.bytes >= 128 * size_of::<Value>());
    let mut exact = Charge::new(charge.bytes);
    exact.value(&value, 0).unwrap();
    assert!(Charge::new(charge.bytes - 1).value(&value, 0).is_err());
    let oversized = json!("x".repeat(OUTPUT_BYTES + 1));
    assert!(Charge::new(OUTPUT_BYTES).value(&oversized, 0).is_err());
}
#[test]
fn expanded_frame_capacity_is_scoped_and_preserves_backpressure() {
    assert_eq!(frame_limit(), OUTPUT_BYTES);
    let bytes = 16 * 1024 * 1024;
    let payload = Value::String("p".repeat(OUTPUT_BYTES));
    assert!(initial_bytes(&payload, None, &Value::Null, None).is_err());
    {
        let _capacity = enter_frame_limit(bytes);
        assert!(initial_bytes(&payload, None, &Value::Null, None).is_ok());
        assert!(std::thread::spawn(frame_limit).join().unwrap() == OUTPUT_BYTES);
        let queue = queue_limit_for(bytes);
        let fixed = TERMINAL_BYTES + 2 * INPUT_BYTES;
        assert!(3 * reservation() + fixed <= queue);
        assert!(4 * reservation() + fixed > queue);
        assert!(initial_bytes(&Value::String("x".repeat(bytes)), None, &Value::Null, None).is_err());
    }
    assert_eq!(frame_limit(), OUTPUT_BYTES);
}
#[test]
fn player_delivery_reservation_prevents_overcommit_and_keeps_terminal_space() {
    let fixed = TERMINAL_BYTES + 2 * INPUT_BYTES;
    let fits = (QUEUE_BYTES - fixed) / RESERVATION;
    assert!(fits > 0 && fits < 7);
    assert!(fits * RESERVATION + fixed <= QUEUE_BYTES);
    assert!((fits + 1) * RESERVATION + fixed > QUEUE_BYTES);
    let mut nested = json!(0);
    for _ in 0..130 {
        nested = json!([nested]);
    }
    assert_eq!(
        Charge::new(OUTPUT_BYTES).value(&nested, 0).unwrap_err(),
        "NATIVE_DELIVERY_CHARGE_LIMIT"
    );
}
