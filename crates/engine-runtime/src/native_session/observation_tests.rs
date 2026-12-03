use super::*;

#[test]
fn native_object_observation_preserves_retry_and_rejects_stale_identity() {
    let mut s = session(false);
    let mut query = ObjectObservationRequest {
        version: "native-object-observation/1".into(),
        session: "session:fixture".into(),
        revision: s.checkpoint().unwrap().execution_revision,
        expected_tick: 0,
        objects: vec!["fixture:object".into()],
    };
    let before = s.checkpoint().unwrap();
    assert!(s.observe_objects(&query).unwrap().data.objects[0].exists);
    assert_eq!(s.checkpoint().unwrap(), before);
    query.version = "unsupported".into();
    assert_eq!(
        s.observe_objects(&query).unwrap_err().code,
        "SDK_OBSERVATION_VERSION"
    );
    query.version = "native-object-observation/1".into();
    query.session = "session:stale".into();
    assert_eq!(
        s.observe_objects(&query).unwrap_err().code,
        "SDK_SESSION_IDENTITY_CONFLICT"
    );
    query.session = "session:fixture".into();
    let advance = request(&s, 0, 1);
    let receipt = s.advance(advance.clone()).unwrap();
    assert_eq!(
        s.observe_objects(&query).unwrap_err().code,
        "SDK_OBSERVATION_TICK"
    );
    query.expected_tick = 1;
    assert_eq!(s.observe_objects(&query).unwrap().tick, 1);
    assert!(Rc::ptr_eq(&receipt, &s.advance(advance).unwrap()));
    s.close();
    assert_eq!(
        s.observe_objects(&query).unwrap_err().code,
        "SDK_SESSION_CLOSED"
    );
}

fn observation(s: &NativeSession<ComponentSchemas>) -> ComponentObservationRequest {
    let saved = s.checkpoint().unwrap();
    ComponentObservationRequest {
        version: "native-component-observation/1".into(),
        session: "session:fixture".into(),
        revision: saved.execution_revision,
        expected_tick: saved.tick,
        components: vec![ComponentKey {
            object: "fixture:object".into(),
            component: "instance:counter".into(),
        }],
    }
}

#[test]
fn component_observation_is_committed_owned_and_preserves_retry() {
    let mut s = session(true);
    let before = s.checkpoint().unwrap();
    let mut query = observation(&s);
    query.components.push(ComponentKey {
        object: "fixture:object".into(),
        component: "instance:missing".into(),
    });
    query.components.push(ComponentKey {
        object: "fixture:missing".into(),
        component: "instance:counter".into(),
    });
    let mut result = s.observe_components(&query).unwrap();
    assert_eq!(result.components.len(), 3);
    assert!(result.components[1].object_exists);
    assert!(!result.components[2].object_exists);
    assert!(result.components[1].component.is_none());
    result.components[0].component.as_mut().unwrap().value = json!({"n":999});
    assert_eq!(s.checkpoint().unwrap(), before);
    let advance = request(&s, 0, 4);
    let receipt = s.advance(advance.clone()).unwrap();
    assert!(receipt.failure.is_some());
    assert_eq!(
        s.observe_components(&query).unwrap_err().code,
        "SDK_OBSERVATION_TICK"
    );
    query.expected_tick = 3;
    let result = s.observe_components(&query).unwrap();
    assert_eq!(result.tick, 3);
    assert_eq!(
        result.components[0].component.as_ref().unwrap().value,
        json!({"n":3})
    );
    assert!(Rc::ptr_eq(&receipt, &s.advance(advance).unwrap()));
    query.components = vec![];
    assert!(s.observe_components(&query).unwrap().components.is_empty());
    s.close();
    assert_eq!(
        s.observe_components(&query).unwrap_err().code,
        "SDK_SESSION_CLOSED"
    );
}

#[test]
fn component_observation_rejects_invalid_selection_without_changes() {
    let s = session(false);
    let before = s.checkpoint().unwrap();
    let query = observation(&s);
    for (field, value, code) in [
        ("version", "unknown", "SDK_OBSERVATION_VERSION"),
        ("session", "session:stale", "SDK_SESSION_IDENTITY_CONFLICT"),
        ("revision", "stale", "SDK_SESSION_IDENTITY_CONFLICT"),
    ] {
        let mut q = observation(&s);
        match field {
            "version" => q.version = value.into(),
            "session" => q.session = value.into(),
            _ => q.revision = value.into(),
        }
        assert_eq!(s.observe_components(&q).unwrap_err().code, code);
    }
    let mut q = observation(&s);
    q.components = vec![query.components[0].clone(); 256];
    assert_eq!(s.observe_components(&q).unwrap().components.len(), 256);
    q.components.push(query.components[0].clone());
    assert_eq!(
        s.observe_components(&q).unwrap_err().code,
        "SDK_OBSERVATION_LIMIT"
    );
    q.components = vec![ComponentKey {
        object: "invalid".into(),
        component: "instance:counter".into(),
    }];
    assert_eq!(
        s.observe_components(&q).unwrap_err().code,
        "SDK_OBSERVATION_KEY"
    );
    assert_eq!(s.checkpoint().unwrap(), before);
}
