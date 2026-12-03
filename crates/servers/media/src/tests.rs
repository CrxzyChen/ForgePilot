use super::*;
use std::{cell::Cell,rc::Rc,time::{Duration,Instant}};
struct TestStream{sequence:u64,retired:Rc<Cell<usize>>,fail:Rc<Cell<bool>>,lost:Rc<Cell<bool>>}
impl Stream for TestStream {
    fn poll(&mut self,out:&mut[u8])->Result<Option<ai_game_platform_api::camera::Stamp>,String>{if self.lost.get(){return Err("DISCONNECTED".into());}out.fill(43);self.sequence+=1;Ok(Some(ai_game_platform_api::camera::Stamp{sequence:self.sequence,timestamp_us:self.sequence*33333}))}
    fn retire(&mut self)->Result<(),String>{if self.fail.get(){return Err("RETIRE_FAILED".into());}self.retired.set(self.retired.get()+1);Ok(())}
}
struct TestBackend{opens:Rc<Cell<usize>>,retired:Rc<Cell<usize>>,fail:Rc<Cell<bool>>,lost:Rc<Cell<bool>>}
impl Backend for TestBackend {
    type Stream=TestStream;
    fn inventory(&mut self)->Result<Vec<Endpoint>,String>{Ok(vec![Endpoint{key:"camera:test".into(),label:"Test".into()}])}
    fn open(&mut self,key:&str,_:Format,permit:Permit)->Result<TestStream,String>{if key!="camera:test"||!permit.live(){return Err("REJECTED".into());}self.opens.set(self.opens.get()+1);Ok(TestStream{sequence:0,retired:self.retired.clone(),fail:self.fail.clone(),lost:self.lost.clone()})}
}
fn backend()->TestBackend{TestBackend{opens:Rc::new(Cell::new(0)),retired:Rc::new(Cell::new(0)),fail:Rc::new(Cell::new(false)),lost:Rc::new(Cell::new(false))}}
fn permit()->Permit{Permit::until(Instant::now()+Duration::from_secs(2))}
fn format()->Format{Format{width:320,height:240,fps:30}}
fn clip()->Vec<u8>{
    let mut bytes=b"AGMJPEG1".to_vec();for value in [8u32,8,10,3]{bytes.extend(value.to_le_bytes());}
    for color in [[240,0,0],[0,240,0],[0,0,240]]{let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg,95).encode(&color.repeat(64),8,8,image::ExtendedColorType::Rgb8).unwrap();bytes.extend((jpeg.len()as u32).to_le_bytes());bytes.extend(jpeg);}bytes
}
#[test]fn camera_denial_format_generation_pause_and_disconnect(){
    let b=backend();let opens=b.opens.clone();let retired=b.retired.clone();let lost=b.lost.clone();let mut m=Media::new(b);let expired=Permit::until(Instant::now());
    assert_eq!(m.camera("camera:test",format(),expired).unwrap_err(),"CAMERA_PERMISSION_DENIED");assert_eq!(opens.get(),0);
    assert!(m.camera("camera:test",Format{width:1,height:1,fps:30},permit()).is_err());assert_eq!(opens.get(),0);
    m.camera("camera:test",format(),permit()).unwrap();m.poll(0).unwrap();let first=m.take().unwrap();assert_eq!(first.rgba.len(),320*240*4);assert_eq!(first.origin,Origin::Camera);
    m.poll(1).unwrap();m.poll(2).unwrap();assert_eq!(m.status().3,1);assert_eq!(m.take().unwrap().sequence,3);
    m.pause(3).unwrap();assert!(!m.active());assert_eq!(retired.get(),1);m.resume(4).unwrap();m.poll(4).unwrap();let resumed=m.take().unwrap();assert!(resumed.generation>first.generation);assert_eq!(resumed.sequence,1);assert_eq!(opens.get(),2);
    lost.set(true);assert_eq!(m.poll(5).unwrap_err(),"DISCONNECTED");m.retire("failed").unwrap();assert!(!m.active());assert!(m.take().is_none());assert_eq!(retired.get(),2);
}
#[test]fn failed_retirement_keeps_owner_and_revokes_permit(){
    let b=backend();let fail=b.fail.clone();let retired=b.retired.clone();let mut m=Media::new(b);let authority=permit();m.camera("camera:test",format(),authority.clone()).unwrap();m.poll(0).unwrap();fail.set(true);
    assert_eq!(m.retire("scene-exit").unwrap_err(),"RETIRE_FAILED");assert!(m.active());assert!(m.take().is_none());assert!(!authority.live());assert_eq!(retired.get(),0);
    fail.set(false);m.retire("scene-exit").unwrap();assert!(!m.active());assert_eq!(retired.get(),1);
}
#[test]fn revoked_capture_does_not_deliver_late_frame(){
    let mut m=Media::new(backend());let authority=permit();m.camera("camera:test",format(),authority.clone()).unwrap();authority.revoke();m.poll(0).unwrap();assert!(!m.active());assert!(m.take().is_none());assert_eq!(m.status().0,"permission-expired");
}
#[test]fn video_time_pause_seek_end_and_bounded_decode(){
    let mut m=Media::new(backend());let data=clip();m.video(data.clone(),100).unwrap();m.poll(100).unwrap();let first=m.take().unwrap();assert!(first.rgba[0]>200&&first.rgba[1]<20);let generation=first.generation;
    m.poll(101).unwrap();assert!(m.take().is_none());m.poll(100100).unwrap();let green=m.take().unwrap();assert!(green.rgba[1]>200);m.pause(150100).unwrap();m.poll(999999).unwrap();assert!(m.take().is_none());m.seek(2,999999).unwrap();m.resume(1000000).unwrap();m.poll(1000000).unwrap();let blue=m.take().unwrap();assert!(blue.rgba[2]>200&&blue.generation>generation);m.poll(1200000).unwrap();assert!(!m.active());assert_eq!(m.status().0,"ended");
    for bad in [vec![],b"AGMJPEG1".to_vec(),{let mut x=data.clone();x.push(0);x},{let mut x=data.clone();x[8..12].copy_from_slice(&1281u32.to_le_bytes());x},{let mut x=data;x[20..24].copy_from_slice(&301u32.to_le_bytes());x}]{assert!(video::Video::parse(bad).is_err());}
}
#[test]fn detached_frame_cannot_claim_partial_pixels_or_zero_generation(){
    let mut frame=Frame{generation:1,sequence:1,timestamp_us:0,width:1,height:1,origin:Origin::Video,rgba:Arc::from([0,0,0,255])};frame.validate().unwrap();frame.generation=0;assert!(frame.validate().is_err());frame.generation=1;frame.width=2;assert!(frame.validate().is_err());
}
