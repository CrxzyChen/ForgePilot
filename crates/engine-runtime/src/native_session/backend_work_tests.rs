use super::*;

#[test]
fn backend_work_is_optional_retry_stable_and_not_authoritative() {
    for fail in [false, true] {
        let mut plain = session(fail);
        let mut observed = session(fail).with_sdk_access_work(true);
        let command = request(&plain, 0, 8);
        let a = plain.advance(command.clone()).unwrap();
        let b = observed.advance(command.clone()).unwrap();
        assert!(a.backend_work.is_none());
        assert!(
            serde_json::to_value(a.as_ref())
                .unwrap()
                .get("backend_work")
                .is_none()
        );
        let work = b.backend_work.unwrap();
        assert_eq!(work.version, "native-backend-work/1");
        assert!(work.physics.is_none());
        assert!(work.navigation.is_none());
        assert_eq!(a.ticks, b.ticks);
        assert_eq!(plain.checkpoint().unwrap(), observed.checkpoint().unwrap());
        let retry = observed.advance(command).unwrap();
        assert!(Rc::ptr_eq(&b, &retry));
        assert_eq!(retry.backend_work, b.backend_work);
    }
}

#[test]
fn backend_work_samples_actual_resident_solver_without_capture() {
    let value: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    let program: crate::admission::NativeProgram = serde_json::from_value(value).unwrap();
    let execution = program.open(Duration::from_millis(100)).unwrap();
    let mut observed = NativeSession::new("session:fixture".into(), execution)
        .unwrap()
        .with_sdk_access_work(true);
    // Query the source revision without creating a solver checkpoint.
    let execution = observed.execution.as_ref().unwrap();
    let cold_captures = execution.physics_work().unwrap().cold_checkpoint_captures;
    let command = AdvanceRequest {
        persistence_boundary: None,
        persistence_inputs: vec![],
        protocol: PROTOCOL.into(),
        session: "session:fixture".into(),
        revision: execution.revision().into(),
        sequence: 0,
        expected_tick: 0,
        ticks: 8,
        inputs: vec![vec![]; 8],
    };
    let reply = observed.advance(command.clone()).unwrap();
    assert!(reply.failure.is_none());
    let backend = reply.backend_work.unwrap();
    let physics = backend.physics.unwrap();
    assert_eq!(physics.steps, 8);
    assert_eq!(physics.cold_checkpoint_captures, cold_captures);
    assert_eq!(physics.insertions, 2);
    assert!(backend.navigation.is_none());
    assert_eq!(
        observed.advance(command).unwrap().backend_work,
        reply.backend_work
    );
    assert_eq!(
        observed.execution.as_ref().unwrap().physics_work(),
        Some(physics)
    );
    observed.close();
    assert!(observed.execution.is_none());
}
