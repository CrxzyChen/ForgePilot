use super::*;
use std::cell::Cell;
use serde_json::json;

#[derive(Clone, Debug)]
struct Validator(Rc<Cell<usize>>);
impl ComponentValidator for Validator {
    fn schema_revision(&self)->&str {"fixture:restore-admission/1"}
    fn validate(&self,_:&ComponentKey,_:&Value)->Result<(),String> {unreachable!()}
    fn validate_typed(&self,key:&ComponentKey,kind:Option<&str>,value:&Value)->Result<(),String> {
        self.0.set(self.0.get()+1);
        if kind==Some("fixture:record") && value.is_object() && value.get("reject").is_none()
            && key.component!="fixture:denied" {Ok(())} else {Err("fixture schema rejection".into())}
    }
}
#[derive(Clone)]
struct Saved {objects:Vec<String>,components:Vec<(ComponentKey,ComponentData)>}
impl WorldRestoreSource for Saved {
    fn objects(&self)->&Vec<String> {&self.objects}
    fn components(&self)->&Vec<(ComponentKey,ComponentData)> {&self.components}
    fn object_metadata(&self)->Option<&BTreeMap<String,crate::native_object_graph::ObjectRecord>> {None}
    fn tick(&self)->u64 {12}
}
fn key(id:&str)->ComponentKey {ComponentKey{object:"fixture:object".into(),component:format!("fixture:{id}")}}
fn data(value:Value)->ComponentData {ComponentData{enabled:true,component_type:Some("fixture:record".into()),value}}
fn fixture()->(ResidentComponents<Validator>,Saved,Rc<Cell<usize>>) {
    let calls=Rc::new(Cell::new(0));
    let saved=Saved{objects:vec!["fixture:object".into()],components:(0..4).map(|i|(key(&i.to_string()),data(json!({"n":i})))).collect()};
    let world=ResidentComponents::open_typed(saved.objects.clone(),saved.components.clone(),Validator(calls.clone())).unwrap();
    calls.set(0);
    (world,saved,calls)
}
#[test]
fn exact_admission_reuses_charge_and_schema_but_preserves_state_and_identity() {
    let (source,mut saved,calls)=fixture();
    saved.components[1].1.enabled=false;
    charge_read_tests::reset();
    let restored=source.restore_candidate(&saved,&BTreeSet::new()).unwrap();
    assert_eq!(calls.get(),0);assert_eq!(charge_read_tests::calls(),0);
    assert_eq!(restored.typed_snapshot(),saved.components);
    assert_ne!(source.identity,restored.identity);assert_eq!(restored.tick(),12);
    assert!(source.records[&key("1")].enabled);assert_eq!(source.tick(),0);
    assert_eq!(restored.bytes,source.bytes);
}
#[test]
fn changed_new_removed_and_retyped_records_do_not_reuse_wrong_admission() {
    let (source,mut saved,calls)=fixture();
    saved.components[0].1.value=json!({"changed":true});
    saved.components.pop();saved.components.push((key("new"),data(json!({"n":99}))));
    charge_read_tests::reset();
    let restored=source.restore_candidate(&saved,&BTreeSet::new()).unwrap();
    assert_eq!(calls.get(),2);assert_eq!(charge_read_tests::calls(),2);
    let reference=ResidentComponents::open_typed(saved.objects.clone(),saved.components.clone(),Validator(Rc::new(Cell::new(0)))).unwrap();
    assert_eq!(restored.typed_snapshot(),reference.typed_snapshot());assert_eq!(restored.bytes,reference.bytes);
    assert!(restored.records.get(&key("3")).is_none());
    assert_eq!(source.records[&key("0")].value,json!({"n":0}));
    let mut retyped=saved.clone();retyped.components[1].1.component_type=Some("fixture:other".into());
    assert_eq!(source.restore_candidate(&retyped,&BTreeSet::new()).unwrap_err().code,"SDK_SCHEMA_INVALID");
}
#[test]
fn invalid_restore_matches_full_admission_and_leaves_source_untouched() {
    let (source,saved,_)=fixture();let original=source.typed_snapshot();
    let mut cases=vec![];
    let mut c=saved.clone();c.components[0].1.value=json!({"reject":true});cases.push(c);
    let mut c=saved.clone();c.components[0].0=key("denied");cases.push(c);
    let mut c=saved.clone();c.components[0].0.object="fixture:missing".into();cases.push(c);
    let mut c=saved.clone();c.components[0].0.component="bad id".into();cases.push(c);
    let mut c=saved.clone();c.components.push(c.components[0].clone());cases.push(c);
    let mut c=saved.clone();c.objects.push(c.objects[0].clone());cases.push(c);
    let mut c=saved.clone();c.components[0].1.value=json!({"x":"x".repeat(MAX_VALUE_BYTES)});cases.push(c);
    for c in cases {
        let actual=source.restore_candidate(&c,&BTreeSet::new()).unwrap_err();
        let expected=ResidentComponents::open_typed(c.objects,c.components,Validator(Rc::new(Cell::new(0)))).unwrap_err();
        assert_eq!((actual.code,actual.key),(expected.code,expected.key));
        assert_eq!(source.typed_snapshot(),original);assert_eq!(source.tick(),0);
    }
}
#[test]
fn reused_records_still_count_toward_complete_world_budget() {
    let value=json!({"x":"x".repeat(5000)});let charge=value_charge(&value).unwrap();
    let count=MAX_WORLD_BYTES/charge;assert!(count+1<MAX_COMPONENTS);
    let mut saved=Saved{objects:vec!["fixture:object".into()],components:(0..count).map(|i|(key(&i.to_string()),data(value.clone()))).collect()};
    let calls=Rc::new(Cell::new(0));
    let source=ResidentComponents::open_typed(saved.objects.clone(),saved.components.clone(),Validator(calls.clone())).unwrap();
    calls.set(0);charge_read_tests::reset();
    let restored=source.restore_candidate(&saved,&BTreeSet::new()).unwrap();
    assert_eq!(calls.get(),0);assert_eq!(charge_read_tests::calls(),0);assert_eq!(restored.bytes,count*charge);
    saved.components.push((key("overflow"),data(value)));
    assert_eq!(source.restore_candidate(&saved,&BTreeSet::new()).unwrap_err().code,"SDK_WORLD_LIMIT");
    assert_eq!(calls.get(),1);assert_eq!(source.bytes,count*charge);
}
#[test]
fn cold_borrowed_observation_excludes_inflight_or_closed_worlds() {
    let (mut source,saved,_)=fixture();
    let records=source.committed_components().unwrap().collect::<Vec<_>>();
    assert_eq!(records.len(),saved.components.len());
    for ((key,record),(expected,data)) in records.iter().zip(&saved.components) {
        assert_eq!(*key,expected);assert_eq!(record.value,&data.value);assert_eq!(record.enabled,data.enabled);
    }
    drop(records);source.begin_tick(0).unwrap();
    assert_eq!(source.committed_components().err().unwrap().code,"SDK_OBSERVATION_STATE");
    source.rollback_tick().unwrap();assert!(source.committed_components().is_ok());
    source.close();assert_eq!(source.committed_components().err().unwrap().code,"SDK_OBSERVATION_STATE");
}
