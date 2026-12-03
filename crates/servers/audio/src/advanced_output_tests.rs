use super::*;
use crate::residency::PcmClip;
use serde_json::json;
fn plan(bypass:bool)->RoutingPlan{
    let bus=serde_json::from_value(json!({"schemaVersion":"native-audio-bus/2","busId":"bus:master","volume":1,"muted":false,"solo":false,"bypass":bypass,"send":"","sendGain":1,"filterEnabled":false,"cutoffHz":20000})).unwrap();
    let mut plan=RoutingPlan::compile(&[(bus,true)]).unwrap();plan.select_advanced(bypass);plan
}
#[test] fn revoked_voice_clears_once_and_preserves_other_live_voice_room(){
    let (mut owner,mut out)=create(&plan(false),StreamFormat{channels:2,sample_rate:8000}).unwrap();
    let loud=PcmClip::test_pcm(vec![1.;8000],8000,1);let quiet=PcmClip::test_pcm(vec![0.1;8000],8000,1);let permit=Arc::new(AtomicBool::new(true));
    owner.start("voice:a",loud.source(0,true).unwrap().with_permit(permit.clone()),1.).unwrap();owner.start("voice:b",quiet.source(0,true).unwrap(),1.).unwrap();owner.commit();
    for _ in 0..16000{out.next();}permit.store(false,Ordering::Release);
    assert!((out.next().unwrap()-0.085).abs()<0.00001);assert!((out.next().unwrap()-0.085).abs()<0.00001);
    for _ in 0..16000{assert!(out.next().unwrap()<0.15);}
    assert!(out.next().unwrap()>0.1,"The surviving voice must accumulate its own room history");
}
#[test] fn selected_advanced_output_processes_master_bypass_and_erases_revoked_tail(){
    let (mut owner,mut out)=create(&plan(false),StreamFormat{channels:2,sample_rate:8000}).unwrap();
    let clip=PcmClip::test_pcm(vec![1.;8000],8000,1);let permit=Arc::new(AtomicBool::new(true));
    owner.start("voice:a",clip.source(0,true).unwrap().with_permit(permit.clone()),1.).unwrap();owner.commit();
    for _ in 0..16000{out.next();}let wet=out.next().unwrap();out.next();assert!(wet>0.2&&wet<0.5);
    owner.configure(&plan(true)).unwrap();owner.commit();assert_eq!(out.next(),Some(1.));assert_eq!(out.next(),Some(1.));
    owner.configure(&plan(false)).unwrap();owner.commit();for _ in 0..16000{out.next();}
    // A still-playing silent voice must not keep the cancelled contributor's tail audible.
    let silence=PcmClip::test_pcm(vec![0.;8000],8000,1);owner.start("voice:b",silence.source(0,true).unwrap(),1.).unwrap();owner.commit();
    for _ in 0..1000{out.next();}permit.store(false,Ordering::Release);for _ in 0..4000{assert_eq!(out.next(),Some(0.));}
    owner.clear();owner.commit();out.next();owner.commit();assert_eq!(Arc::strong_count(&clip),1);drop(owner);assert_eq!(out.next(),Some(0.));
}
