//! Bounded same-run CPU/driver dispatch diagnosis, isolated from ordinary Player.
#![deny(unsafe_code)]
use std::{cell::RefCell,sync::OnceLock,time::Instant};
#[path="counter.rs"] mod counter;
#[path="dispatch.rs"] mod dispatch;
const LIMIT:usize=262_144;
static EPOCH:OnceLock<Instant>=OnceLock::new();
static ENABLED:OnceLock<bool>=OnceLock::new();
fn enabled()->bool{*ENABLED.get_or_init(||std::env::var("N08_GPU_SUBMIT_CPU").ok().as_deref()==Some("1"))}
pub fn clock()->u64{EPOCH.get_or_init(Instant::now).elapsed().as_nanos().min(u64::MAX as u128) as u64}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
struct Read {start_ns:u64,end_ns:u64,data:Option<[u64;4]>,error:Option<u32>}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
struct Row{stage:&'static str,tick:u64,start_ns:u64,end_ns:u64,cpu_start:Option<[u64;2]>,cpu_end:Option<[u64;2]>,dispatch_start:usize,dispatch_end:usize}
struct Trace{tick:u64,rows:Vec<Row>,reads:Vec<Read>,omitted:u64,profile:Option<dispatch::Dispatch>,enable_error:Option<u32>}
impl Default for Trace{fn default()->Self{let p=dispatch::Dispatch::new();let enable_error=p.as_ref().err().copied();Self{
    tick:0,rows:Vec::with_capacity(LIMIT),reads:Vec::with_capacity(LIMIT*2),omitted:0,profile:p.ok(),enable_error}}}
impl Trace{fn read(&mut self)->usize{
    let index=self.reads.len();if index>=LIMIT*2{self.omitted+=1;return index}
    let start_ns=clock();let r=self.profile.as_ref().ok_or(self.enable_error.unwrap_or(6)).and_then(|p|p.read());let end_ns=clock();
    let error=r.as_ref().err().copied();self.reads.push(Read{start_ns,end_ns,data:r.ok(),error});index
}}
impl Drop for Trace{fn drop(&mut self){
    let disabled=self.profile.take().map(|p|p.close());
    if self.rows.is_empty(){return}
    eprintln!("{}",serde_json::json!({"kind":"gpu-submit-thread-counters/1","schema":"same-run-dispatch/2",
        "thread":format!("{:?}",std::thread::current().id()),"nativeThreadId":dispatch::thread_id(),
        "name":std::thread::current().name(),"rows":self.rows,"dispatchReads":self.reads,"omitted":self.omitted,
        "rowCapacity":self.rows.capacity(),"readCapacity":self.reads.capacity(),"enableError":self.enable_error,"disableResult":disabled,
        "dispatchUnits":["cumulative context switches","wait reason bits SINCE PREVIOUS READ","cumulative un-interrupted cycles","snapshot retries"],
        "status":if self.omitted==0 && self.enable_error.is_none() && disabled==Some(0) && self.reads.iter().all(|r|r.error.is_none()){"MEASURED"}else{"INCOMPLETE"}}));
}}
thread_local!{static TRACE:RefCell<Trace>=RefCell::new(Trace::default());}
pub fn tick(tick:u64){if enabled(){TRACE.with(|c|c.borrow_mut().tick=tick)}}
pub struct Span{stage:&'static str,tick:u64,start:u64,cpu:Option<[u64;2]>,dispatch_start:usize}
pub fn scope(stage:&'static str)->Option<Span>{
    if !enabled(){return None}
    TRACE.with(|c|{let mut t=c.borrow_mut();let start=clock();let cpu=counter::read_current_thread().ok();let dispatch_start=t.read();
        Some(Span{stage,tick:t.tick,start,cpu,dispatch_start})})
}
impl Drop for Span{fn drop(&mut self){TRACE.with(|c|{let mut t=c.borrow_mut();let dispatch_end=t.read();
    let cpu_end=counter::read_current_thread().ok();let end=clock();if t.rows.len()<LIMIT{
        t.rows.push(Row{stage:self.stage,tick:self.tick,start_ns:self.start,end_ns:end,cpu_start:self.cpu,cpu_end,dispatch_start:self.dispatch_start,dispatch_end});
    }else{t.omitted+=1;}});}}
#[cfg(test)]mod tests{
    #[test]fn actual_thread_counters_are_monotonic(){let a=super::counter::read_current_thread().unwrap();
        let mut v=0u64;for i in 0..100_000{v=std::hint::black_box(v.wrapping_add(i));}std::hint::black_box(v);
        let b=super::counter::read_current_thread().unwrap();assert!(b[0]>=a[0]);assert!(b[1]>a[1]);}
}
