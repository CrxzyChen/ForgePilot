use super::*;
use serde_json::json;

fn request(id: &str, contract: u32, fallback: &str) -> Value {
    json!({"version":REQUIREMENTS_VERSION,"features":[{"id":id,"contract":contract,"fallback":fallback}]})
}
#[test]
fn required_unknown_and_exact_version_fail_without_rewriting_requests() {
    let installed = Installed::new(None).unwrap();
    for (id, version, expected) in [("server:future", 1, "UNKNOWN"), ("server:text-basic", 2, "VERSION_CONFLICT"), ("server:rendering-basic", 1, "UNAVAILABLE")] {
        let input = request(id, version, "reject");
        let frozen = input.clone();
        assert!(installed.admit(&parse(&input).unwrap(), "source:one").unwrap_err().starts_with(&format!("ENGINE_CAPABILITY_{expected}")));
        assert_eq!(input, frozen);
    }
}
#[test]
fn explicit_disable_records_reason_and_never_promotes_qualification() {
    let installed = Installed::new(None).unwrap();
    let mut input = request("server:text-basic", 1, "reject");
    input["features"].as_array_mut().unwrap().push(json!({"id":"platform:ime","contract":1,"fallback":"disable"}));
    let receipt = installed.admit(&parse(&input).unwrap(), "source:two").unwrap();
    assert!(receipt.selections[0].enabled);
    assert!(!receipt.selections[1].enabled);
    assert_eq!(receipt.selections[1].selected_contract, None);
    assert_eq!(receipt.selections[1].reason, "UNKNOWN");
    assert_eq!(receipt.source_revision, "source:two");
    assert_eq!(receipt.profile_sha256, installed.digest());
    for feature in &installed.profile().capabilities {
        assert_eq!(feature.support.ordinary_validation, "NOT_RUN");
        assert_eq!(feature.support.performance, "NOT_QUALIFIED");
        assert_eq!(feature.support.device_validation, "NOT_QUALIFIED");
    }
    assert_eq!(installed.profile().device_observation, "NOT_PROBED");
    assert_eq!(installed.profile().build.source_sha256.len(), 64);
}
#[test]
fn reject_malformed_null_forged_duplicate_and_unbounded_contracts() {
    let good = request("server:text-basic", 1, "reject");
    for input in [Value::Null, json!({}), json!({"version":REQUIREMENTS_VERSION,"features":[],"profile":{"all":true}}),
        request("server:text-basic", 0, "reject"), request("server:text-basic", 65536, "reject"),
        request("server:text-basic", 1, "automatic"), request("BAD:id", 1, "reject"),
        json!({"version":REQUIREMENTS_VERSION,"features":[good["features"][0],good["features"][0]]}),
    ] { assert!(parse(&input).is_err(), "{input}"); }
    let mut future = good.clone(); future["version"] = json!("engine-capability-requirements/2");
    assert_eq!(parse(&future).unwrap_err(), "ENGINE_CAPABILITY_REQUIREMENTS_VERSION");
    let large = json!({"version":REQUIREMENTS_VERSION,"features":vec![good["features"][0].clone();33]});
    assert_eq!(parse(&large).unwrap_err(), "ENGINE_CAPABILITY_REQUIREMENTS_LIMIT");
}
#[test]
fn unavailable_dependency_is_not_supported_by_registration_alone() {
    let cpu = Installed::new(None).unwrap();
    assert!(!cpu.profile().capabilities.iter().find(|d| d.id == "server:rendering-basic").unwrap().available);
    let port = Declaration { id:"platform:graphics-port",contract:1,provider:"test-driver",scope:"test port, not hardware",sdk:SdkAccess::EngineConsumed,requires:&[] };
    let installed = Installed::new(Some(Snapshot {platform:"test".into(),backend:"test-only".into(),device_observation:"NOT_PROBED".into(),ports:vec![port]})).unwrap();
    assert!(installed.admit(&parse(&request("server:rendering-basic",1,"reject")).unwrap(),"s").unwrap().selections[0].enabled);
    assert_ne!(installed.digest(),cpu.digest());
    assert!(Installed::new(Some(Snapshot {platform:"test".into(),backend:"test-only".into(),device_observation:"NOT_PROBED".into(),ports:vec![port,port]})).is_err());
}
#[test]
fn catalog_candidates_cannot_hide_required_or_forged_capabilities() {
    let installed = Installed::new(None).unwrap();
    let good = json!({"version":"native-player/4","scene_catalog":{"scene:next":{"native":{"capabilities":request("server:text-basic",1,"reject")}}}});
    validate_bundle(&good, &installed).unwrap();
    let mut bad = good.clone(); bad["scene_catalog"]["scene:next"]["native"]["capabilities"] = request("platform:ime",1,"reject");
    assert!(validate_bundle(&bad,&installed).unwrap_err().starts_with("ENGINE_CAPABILITY_UNKNOWN"));
    let mut forged = request("platform:ime",1,"reject"); forged["profile"] = json!({"available":true});
    assert!(parse(&forged).is_err());
}

#[test]
fn source_retains_the_same_trusted_profile_without_serializing_it_into_world_source() {
    let profile = Installed::new(None).unwrap();
    let scene = json!({"id":"scene:capabilities"});
    let old = json!({"version":"native-player/2","program":{"project_revision":"test"}});
    let prior = crate::source::admit_source(&old, &scene, None, None).unwrap();
    let with_profile = crate::source::admit_source_with_capabilities(&old, &scene, None, None, Some(profile.clone())).unwrap();
    assert_eq!(prior.revision(), with_profile.revision());
    assert_eq!(prior.value(), with_profile.value());
    assert!(with_profile.capability_admission().is_none());
    let mut requested = old.clone(); requested["capabilities"] = request("server:text-basic", 1, "reject");
    let source = crate::source::admit_source_with_capabilities(&requested, &scene, None, None, Some(profile.clone())).unwrap();
    assert!(Arc::ptr_eq(source.capability_profile().unwrap(), &profile));
    assert_eq!(source.capability_admission().unwrap().source_revision, source.revision());
    let restored = crate::source::admit_source_with_capabilities(source.value(), source.scene(), None, None, source.capability_profile().cloned()).unwrap();
    assert!(Arc::ptr_eq(restored.capability_profile().unwrap(), &profile));
    assert_eq!(restored.capability_admission(), source.capability_admission());
    requested["capabilities"] = request("platform:ime", 1, "reject");
    assert!(crate::source::admit_source_with_capabilities(&requested,&scene,None,None,Some(profile)).is_err());
    assert_eq!(source.value()["capabilities"], request("server:text-basic",1,"reject"));
}
