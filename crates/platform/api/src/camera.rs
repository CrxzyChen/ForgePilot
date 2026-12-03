//! Raw device input only. The trusted Host grants a non-renewable permit.
use std::{sync::{Arc,atomic::{AtomicBool,Ordering}},time::Instant};
#[derive(Clone,Debug)]
pub struct Permit { live:Arc<AtomicBool>,deadline:Instant }
impl Permit {
    pub fn until(deadline:Instant)->Self{Self{live:Arc::new(AtomicBool::new(true)),deadline}}
    pub fn live(&self)->bool{self.live.load(Ordering::Acquire)&&Instant::now()<self.deadline}
    pub fn revoke(&self){self.live.store(false,Ordering::Release);}
    pub fn remaining_ms(&self)->u32{self.deadline.saturating_duration_since(Instant::now()).as_millis().min(2000)as u32}
}
#[derive(Clone,Debug,PartialEq,Eq)]
pub struct Endpoint {pub key:String,pub label:String}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Format {pub width:u32,pub height:u32,pub fps:u32}
impl Format {
    pub fn validate(self)->Result<(),String>{if !matches!((self.width,self.height),(320,240)|(640,480)|(1280,720))||!(1..=30).contains(&self.fps){return Err("CAMERA_FORMAT_UNSUPPORTED".into());}Ok(())}
    pub fn bytes(self)->usize{self.width as usize*self.height as usize*4}
}
#[derive(Clone,Copy,Debug)]
pub struct Stamp {pub sequence:u64,pub timestamp_us:u64}
pub trait Stream {
    /// Nonblocking. Writes one complete RGBA8 frame or leaves output unpublished.
    fn poll(&mut self,rgba:&mut[u8])->Result<Option<Stamp>,String>;
    /// Success proves the native stream has retired; failure retains its owner.
    fn retire(&mut self)->Result<(),String>;
}
pub trait Backend {
    type Stream:Stream;
    fn inventory(&mut self)->Result<Vec<Endpoint>,String>;
    fn open(&mut self,key:&str,format:Format,permit:Permit)->Result<Self::Stream,String>;
}
