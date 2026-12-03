use super::*;
use serde_json::json;
fn snapshot() -> NativeCheckpoint {
    let mut saved: NativeCheckpoint = serde_json::from_value(json!({"version":4,"execution_revision":"source:one","tick":17,
        "objects":["a:root","b:root","child:one","global:economy"],"components":[
            [{"object":"child:one","component":"data"},{"component_type":null,"value":{"n":3}}],
            [{"object":"global:economy","component":"data"},{"component_type":null,"value":{"boards":19}}]],
        "state":{"inputs":{},"random":121,"systems":{},"pending_events":[]},
        "persistence_regions":{"version":"native-persistence-regions/1","regions":[
            {"id":"region:a","roots":["a:root"],"requires":["region:b"]},
            {"id":"region:b","roots":["b:root"],"requires":["region:a"]}]}})).unwrap();
    saved.object_metadata = Some(saved.objects.iter().enumerate().map(|(i,id)| (id.clone(),serde_json::from_value(json!({
        "local":{"name":id,"parent":if id=="child:one"{Some("a:root")}else{None},"enabled":true,"visible":true,"order":i},
        "effective":{"enabled":true,"visible":true},"version":1})).unwrap())).collect());
    saved
}
fn roundtrip(saved: NativeCheckpoint) -> NativeCheckpoint {
    let (global,refs,parts) = split(saved).unwrap(); join(global,&refs,parts).unwrap()
}
#[test]
fn complete_partition_roundtrip_preserves_remote_economy_and_content_hashes() {
    let saved=snapshot(); assert_eq!(roundtrip(saved.clone()),saved);
    let (_,a,_) = split(saved.clone()).unwrap(); let mut later=saved; later.tick+=1; later.state.random+=1;
    let (_,b,_) = split(later).unwrap(); assert_eq!(a,b);
}
#[test]
fn reparent_delete_and_nested_roots_have_one_owner_in_the_same_generation() {
    let mut saved=snapshot();
    saved.object_metadata.as_mut().unwrap().get_mut("child:one").unwrap().local.parent=Some("b:root".into());
    assert_eq!(roundtrip(saved.clone()),saved);
    let (_,refs,parts)=split(saved.clone()).unwrap();
    let b:RegionState=serde_json::from_slice(&STANDARD.decode(&parts[1].base64).unwrap()).unwrap();
    assert_eq!(b.objects,["b:root","child:one"]); assert_eq!(refs.len(),2);
    saved.persistence_regions.as_mut().unwrap().regions[0].roots.push("child:one".into());
    assert_eq!(roundtrip(saved.clone()),saved);
    saved.objects.retain(|o|o!="child:one");saved.components.retain(|(k,_)|k.object!="child:one");saved.object_metadata.as_mut().unwrap().remove("child:one");
    assert_eq!(roundtrip(saved.clone()),saved);
}
#[test]
fn missing_mixed_corrupt_or_misassigned_partition_cannot_restore() {
    for case in 0..7 {
        let (mut global,mut refs,mut parts)=split(snapshot()).unwrap();
        match case {
            0=>{parts.pop();},
            1=>parts.swap(0,1),
            2=>parts[0].base64.push('A'),
            3=>refs[0].sha256="0".repeat(64),
            4=>{global.objects.push("a:root".into());},
            5=>{global.persistence_regions.as_mut().unwrap().regions[0].roots=vec!["global:economy".into()];},
            _=>{ // Even rehashed component state may not be placed in another region.
                let mut state:RegionState=serde_json::from_slice(&STANDARD.decode(&parts[0].base64).unwrap()).unwrap();
                state.components[0].0.object="global:economy".into();let bytes=serde_json::to_vec(&state).unwrap();
                refs[0].bytes=bytes.len();refs[0].sha256=format!("{:x}",Sha256::digest(&bytes));parts[0].base64=STANDARD.encode(bytes);
            }
        }
        assert!(join(global,&refs,parts).is_err(),"case {case}");
    }
}
#[test]
fn layout_rejects_unavailable_roots_versions_dependencies_and_capacity() {
    let saved=snapshot();let source=saved.persistence_regions.unwrap();source.validate(Some(&saved.objects)).unwrap();
    for case in 0..7 {let mut bad=source.clone();match case {
        0=>bad.version="native-persistence-regions/0".into(),
        1=>bad.regions[0].roots.push("absent:object".into()),
        2=>bad.regions[0].roots.push("b:root".into()),
        3=>bad.regions[0].requires.push("absent:region".into()),
        4=>bad.regions[0].requires.push("region:a".into()),
        5=>bad.regions.resize(257,bad.regions[0].clone()),
        _=>bad.regions[0].requires.push("region:b".into()),
    }; assert!(bad.validate(Some(&saved.objects)).is_err(),"case {case}");}
}
