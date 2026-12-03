//! Isolated probe crate: never a dependency of the ordinary Player.
#![deny(unsafe_code)]
use std::{cell::RefCell,sync::OnceLock,time::Instant};
#[path="counter.rs"] mod counter;
const LIMIT:usize=262_144;
static EPOCH:OnceLock<Instant>=OnceLock::new();
static ENABLED:OnceLock<bool>=OnceLock::new();
fn enabled()->bool{*ENABLED.get_or_init(||std::env::var("N08_GPU_SUBMIT_CPU").ok().as_deref()==Some("1"))}
fn clock()->u64{EPOCH.get_or_init(Instant::now).elapsed().as_nanos().min(u64::MAX as u128) as u64}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
struct Row{stage:&'static str,tick:u64,start_ns:u64,end_ns:u64,cpu_start:Option<[u64;2]>,cpu_end:Option<[u64;2]>}
#[derive(Default)]
struct Trace{tick:u64,rows:Vec<Row>,omitted:u64}
impl Drop for Trace{fn drop(&mut self){if self.rows.is_empty(){return}eprintln!("{}",serde_json::json!({
    "kind":"gpu-submit-thread-counters/1","thread":format!("{:?}",std::thread::current().id()),
    "name":std::thread::current().name(),"rows":self.rows,"omitted":self.omitted,
    "units":["GetThreadTimes kernel+user 100ns accounting units","QueryThreadCycleTime raw cycles"],
    "status":if self.omitted==0{"MEASURED"}else{"TRUNCATED"}}));}}
thread_local!{static TRACE:RefCell<Trace>=RefCell::new(Trace::default());}
pub fn tick(tick:u64){if enabled(){TRACE.with(|c|c.borrow_mut().tick=tick)}}
pub struct Span{stage:&'static str,tick:u64,start:u64,cpu:Option<[u64;2]>}
pub fn scope(stage:&'static str)->Option<Span>{
    if !enabled(){return None}
    let start=clock();let cpu=counter::read_current_thread().ok();
    let tick=TRACE.with(|c|c.borrow().tick);Some(Span{stage,tick,start,cpu})
}
impl Drop for Span{fn drop(&mut self){
    let cpu_end=counter::read_current_thread().ok();let end=clock();
    TRACE.with(|c|{let mut t=c.borrow_mut();if t.rows.len()<LIMIT{
        t.rows.push(Row{stage:self.stage,tick:self.tick,start_ns:self.start,end_ns:end,cpu_start:self.cpu,cpu_end});
    }else{t.omitted+=1;}});
}}
#[cfg(test)]mod tests{
    #[test]fn actual_thread_counters_are_monotonic(){
        let a=super::counter::read_current_thread().unwrap();
        let mut value=0u64;for i in 0..100_000{value=std::hint::black_box(value.wrapping_add(i));}std::hint::black_box(value);
        let b=super::counter::read_current_thread().unwrap();assert!(b[0]>=a[0]);assert!(b[1]>a[1]);
    }
}
