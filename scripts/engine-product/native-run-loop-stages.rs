//! Isolated observer only; no scheduler decisions or public protocol changes.
use std::{cell::RefCell, collections::VecDeque, time::Instant};
use serde_json::{json, Value};
#[derive(Clone, Copy)]
struct Stamp { wall:Instant,cpu:u64,cycles:u64 }
impl Stamp {
 fn read()->Self {let [cpu,cycles]=n08_thread_counter::read_current_thread().expect("TRACE_COUNTER");Self{wall:Instant::now(),cpu,cycles}}
 fn delta(self,old:Self)->[u64;3]{[self.wall.duration_since(old.wall).as_nanos().try_into().unwrap(),self.cpu.checked_sub(old.cpu).unwrap(),self.cycles.checked_sub(old.cycles).unwrap()]}
}
struct Trace {last:Stamp,rows:VecDeque<Value>,count:usize,totals:std::collections::BTreeMap<&'static str,[u64;4]>}
thread_local!{static TRACE:RefCell<Option<Trace>>=const{RefCell::new(None)};}
pub fn init(){TRACE.with_borrow_mut(|t|*t=Some(Trace{last:Stamp::read(),rows:VecDeque::with_capacity(4096),count:0,totals:Default::default()}));}
pub fn mark(stage:&'static str,tick:u64,debt:i128,detail:u64){
 let now=Stamp::read();TRACE.with_borrow_mut(|t|if let Some(t)=t{let d=now.delta(t.last);t.last=now;t.count+=1;
  let total=t.totals.entry(stage).or_default();total[0]+=1;for i in 0..3{total[i+1]+=d[i];}
  if t.rows.len()==4096{t.rows.pop_front();}t.rows.push_back(json!({"ordinal":t.count,"stage":stage,"tick":tick,"debtNs":debt,"detail":detail,"wallNs":d[0],"cpu100ns":d[1],"cycles":d[2]}));
 });
}
pub fn dump(reason:&str){TRACE.with_borrow(|t|if let Some(t)=t{let report=json!({"version":"n08-run-loop-stages/1","reason":reason,"pid":std::process::id(),"count":t.count,"capacity":4096,"totals":t.totals,"rows":t.rows,"scope":"Owner-thread elapsed intervals and Windows thread counters; coarse CPU counter deltas require aggregation, no physical-input or stable-frame qualification"});let file=format!("__TRACE_DIRECTORY__/trace-{}.json",std::process::id());std::fs::write(file,serde_json::to_vec(&report).unwrap()).expect("TRACE_WRITE");});}
#[cfg(test)]mod tests{use super::*;
 #[test]fn native_counter_monotone(){let a=Stamp::read();let b=Stamp::read();let d=b.delta(a);assert!(d[0]>0);}
 #[test]fn bounded_rows_retain_totals(){init();for tick in 0..4200{mark("test",tick,0,0);}TRACE.with_borrow(|t|{let t=t.as_ref().unwrap();assert_eq!(t.count,4200);assert_eq!(t.rows.len(),4096);assert_eq!(t.totals["test"][0],4200);assert_eq!(t.rows.front().unwrap()["ordinal"],105);});}
}
