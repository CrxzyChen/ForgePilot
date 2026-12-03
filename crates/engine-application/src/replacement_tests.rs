use super::*;
use serde_json::json;

fn receipt(session: &str, request: &str) -> PersistenceReceipt {
    PersistenceReceipt {
        game_pause: None,
        identity: CommitIdentity::initial(session, "revision:one", 0),
        controller: None,
        ui: Some(Value::Null),
        audio: None,
        receipt: json!({"originSession":"session:old","requestId":request,"status":"loaded"}),
        tick: 0,
        snapshot: Some(json!({"fixture":"replacement"})),
        input_actions: None,
    }
}
fn refresh(result: &PersistenceReceipt) -> ProjectionRefresh {
    ProjectionRefresh {
        pending_scene: None,
        request: 1,
        identity: result.identity.clone(),
        snapshot: json!({"fixture":"deferred reliable repair"}),
        controller: None,
    }
}
#[test]
fn renderer_completion_is_versioned_single_install_and_foreign_completion_does_not_mutate() {
    let mut owner = Replacement::default();
    let first = receipt("session:first", "load:one");
    let ticket = owner.begin(&first, true).unwrap();
    assert!(owner.awaiting_render());
    assert_eq!(
        owner.begin(&first, true).unwrap_err(),
        "NATIVE_REPLACEMENT_BUSY"
    );
    assert!(owner.installed(&ticket).is_err());
    for foreign in [
        receipt("session:other", "load:one"),
        receipt("session:first", "load:other"),
    ] {
        assert_eq!(
            owner.rendered(&ticket, &foreign).unwrap_err(),
            "NATIVE_REPLACEMENT_RESPONSE_IDENTITY"
        );
        assert!(owner.awaiting_render());
    }
    owner.defer_refresh(refresh(&first)).unwrap();
    assert!(owner.defer_refresh(refresh(&first)).is_err());
    owner.rendered(&ticket, &first).unwrap();
    assert!(!owner.awaiting_render());
    assert!(owner.rendered(&ticket, &first).is_err());
    assert_eq!(
        owner.installed(&ticket).unwrap().unwrap().identity,
        first.identity
    );
    assert!(owner.installed(&ticket).is_err());
    let second = owner.begin(&first, true).unwrap();
    assert_ne!(second, ticket);
    assert!(owner.rendered(&ticket, &first).is_err());
    owner.rendered(&second, &first).unwrap();
    assert!(owner.installed(&second).unwrap().is_none());
}
#[test]
fn local_install_failure_and_retirement_discard_repair_and_reject_late_result() {
    let result = receipt("session:new", "load");
    let mut local = Replacement::default();
    let ticket = local.begin(&result, false).unwrap();
    assert!(local.rendered(&ticket, &result).is_err());
    local.fail("UI_INSTALL_FAILED");
    assert!(local.installed(&ticket).is_err());
    assert_eq!(
        local.begin(&result, false).unwrap_err(),
        "UI_INSTALL_FAILED"
    );
    for failed in [false, true] {
        let mut owner = Replacement::default();
        let ticket = owner.begin(&result, true).unwrap();
        owner.defer_refresh(refresh(&result)).unwrap();
        if failed {
            owner.fail("RENDER_FAILED");
            assert!(matches!(owner.phase, Phase::Failed(_)));
        }
        owner.retire();
        assert!(matches!(owner.phase, Phase::Retired));
        assert!(owner.rendered(&ticket, &result).is_err());
        assert_eq!(
            owner.begin(&result, true).unwrap_err(),
            "NATIVE_REPLACEMENT_RETIRED"
        );
    }
}
#[test]
fn foreign_completion_preserves_pending_owner_and_failure_until_real_recovery() {
    let mut storage = crate::persistence::delivery::Controller::default();
    let mut owner = Replacement::default();
    owner.complete_receipt(&json!({"status":"saved","slot":"slot"}));
    owner.stop("SDK_SESSION_FAILED", true);
    let (id, _) = owner.recovery_request().unwrap();
    storage.in_flight = Some(("session:old".into(), id.clone()));
    owner.recovery_submitted(id.clone());
    let wrong = json!({"originSession":"session:other","requestId":id,"status":"loaded"});
    assert_eq!(
        storage.admit_receipt(&wrong).unwrap_err(),
        "NATIVE_SAVE_RECEIPT_IDENTITY"
    );
    assert!(storage.in_flight.is_some() && owner.failure().is_some());
    let failed = json!({"originSession":"session:old","requestId":id,"status":"failed","code":"SAVE_CORRUPT"});
    storage.admit_receipt(&failed).unwrap();
    assert!(owner.is_recovery(&failed));
    assert!(!owner.complete_receipt(&failed));
    assert!(owner.recovery_failed() && owner.failure().is_some());
    let (id, _) = owner.recovery_request().unwrap();
    owner.recovery_submitted(id.clone());
    let restored = json!({"requestId":id,"status":"loaded"});
    storage.admit_receipt(&restored).unwrap();
    assert!(owner.is_recovery(&restored));
    assert!(owner.complete_receipt(&restored));
    assert!(!owner.recovery_failed() && owner.failure().is_none());
    assert!(!owner.complete_receipt(&restored));
}
