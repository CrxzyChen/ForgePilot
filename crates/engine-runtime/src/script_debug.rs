//! Host-selected diagnostic control over the existing VM/Tick. Owns no World.
use crate::native_execution::{ExecutionCancellation, ExecutionError, NativeModule};
use ai_game_core::execution::execution_failure as failure;
use ai_game_script_quickjs::rquickjs::{Ctx, Function};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::{BTreeMap,BTreeSet},sync::{Arc,Mutex,Condvar,atomic::{AtomicU64,Ordering}},time::{Duration,Instant}};
pub mod progress;
pub mod world;
pub const VERSION:&str="native-script-debug/1";
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Site {pub id:u32,pub line:u32,pub column:u32,pub function_name:String,pub variables:Vec<String>}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ModuleMap {pub source:String,pub source_hash:String,pub code_hash:String,pub sites:Vec<Site>}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Breakpoint {pub source:String,pub source_hash:String,pub site:u32}
#[derive(Clone,Debug,Default,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Configuration {pub breakpoints:Vec<Breakpoint>,pub watches:Vec<String>}
#[derive(Clone,Debug,Serialize)]
pub struct Origin {pub tick:u64,pub system:String,pub module:String,pub object:Option<String>,pub generation:Option<u64>,pub handler:String}
struct State {world_mode:bool,finish_tick:bool,committed_progress:Option<(u64,crate::native_execution::game_flow::State)>,session:String,revision:String,modules:BTreeMap<String,(String,String)>,maps:BTreeMap<String,ModuleMap>,config:Configuration,snapshot:Value,origin:Option<Origin>,step:bool,stop:u64,paused:bool,busy:bool}
#[derive(Clone)]
pub struct ScriptDebugger {inner:Arc<(Mutex<State>,Condvar)>,pub(crate) paused_ns:Arc<AtomicU64>,total_paused:Arc<AtomicU64>,cancel:ExecutionCancellation,emit:Arc<dyn Fn(Value)+Send+Sync>}
impl ScriptDebugger {
 pub fn new(session:String,revision:String,modules:&[NativeModule],cancel:ExecutionCancellation,emit:impl Fn(Value)+Send+Sync+'static)->Self{
  use sha2::{Digest,Sha256};
  let snapshot=json!({"version":VERSION,"session":session,"revision":revision,"state":"ready","stop":0,"tick":0});
  Self{inner:Arc::new((Mutex::new(State{world_mode:false,finish_tick:false,committed_progress:None,session,revision,modules:modules.iter().map(|m|(m.source.clone(),(m.id.clone(),format!("{:x}",Sha256::digest(m.code.as_bytes()))))).collect(),maps:BTreeMap::new(),config:Configuration::default(),snapshot,origin:None,step:false,stop:0,paused:false,busy:false}),Condvar::new())),paused_ns:Arc::new(AtomicU64::new(0)),total_paused:Arc::new(AtomicU64::new(0)),cancel,emit:Arc::new(emit)}
 }
 pub(crate) fn initialize_world_mode(&self,selected:bool,tick:u64){let mut s=self.inner.0.lock().unwrap();s.world_mode=selected;s.snapshot["tick"]=tick.into();}
 pub fn snapshot(&self)->Value{self.inner.0.lock().unwrap().snapshot.clone()}
 pub fn paused_total(&self)->Duration{Duration::from_nanos(self.total_paused.load(Ordering::Relaxed))}
 pub fn matches(&self,session:&str,revision:&str)->bool{let s=self.inner.0.lock().unwrap();s.session==session&&s.revision==revision}
 pub fn configure(&self,maps:Option<Vec<ModuleMap>>,config:Configuration)->Result<Value,ExecutionError>{
  let mut s=self.inner.0.lock().unwrap();
  if s.busy&&!s.paused{return Err(failure("SCRIPT_DEBUG_BUSY","Pause at a source position before configuring."));}
  let mut next=s.maps.clone();
  if let Some(maps)=maps {
   if serde_json::to_vec(&maps).map_or(true,|v|v.len()>3*1024*1024){return Err(failure("SCRIPT_DEBUG_SOURCE","Source maps exceed admission capacity."));}
   if !next.is_empty()||s.busy{return Err(failure("SCRIPT_DEBUG_SOURCE","Source maps are immutable for a session."));}
   let mut count=0;
   for m in maps {
    count+=m.sites.len();
    let valid_hash=|v:&str|v.len()==64&&v.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b));
    if !valid_hash(&m.source_hash)||s.modules.get(&m.source).is_none_or(|(_,h)|*h!=m.code_hash)||count>16384||m.sites.iter().enumerate().any(|(i,p)|p.id as usize!=i+1||p.line==0||p.column==0||p.function_name.len()>256||p.variables.len()>64||p.variables.iter().any(|v|v.is_empty()||v.len()>128)||p.variables.iter().collect::<BTreeSet<_>>().len()!=p.variables.len())||next.contains_key(&m.source){return Err(failure("SCRIPT_DEBUG_SOURCE","Invalid source map or compiled module digest."));}
    next.insert(m.source.clone(),m);
   }
   if next.len()!=s.modules.len(){return Err(failure("SCRIPT_DEBUG_SOURCE","Every admitted module needs a source map."));}
  }
  if config.breakpoints.len()>128||config.watches.len()>64||config.breakpoints.iter().any(|b|next.get(&b.source).is_none_or(|m|m.source_hash!=b.source_hash||!m.sites.iter().any(|p|p.id==b.site)))||config.watches.iter().any(|w|!next.values().any(|m|m.sites.iter().any(|p|p.variables.contains(w))))||config.watches.iter().collect::<BTreeSet<_>>().len()!=config.watches.len(){return Err(failure("SCRIPT_DEBUG_CONFIG","Unknown source position, variable or capacity exceeded."));}
  s.maps=next;s.config=config;Ok(s.snapshot.clone())
 }
 pub fn control(&self,action:&str,stop:u64)->Result<Value,ExecutionError>{
  let mut s=self.inner.0.lock().unwrap();
  if self.cancel.is_cancelled()||s.snapshot["state"]=="failed"{return Err(failure("SCRIPT_DEBUG_TERMINAL","Restart the source session."));}
  if stop!=s.stop||(!s.paused&&s.busy){return Err(failure("SCRIPT_DEBUG_STALE_STOP","Stop identity changed."));}
  match action {"continue"=>s.step=false,"step"=>s.step=true,_=>return Err(failure("SCRIPT_DEBUG_COMMAND","Unknown debug control."))}
  s.paused=false;s.snapshot["state"]="running".into();self.inner.1.notify_all();Ok(s.snapshot.clone())
 }
 pub fn abort(&self){self.cancel.cancel();let mut s=self.inner.0.lock().unwrap();s.paused=false;s.snapshot["state"]="aborted".into();self.inner.1.notify_all();}
 pub(crate) fn begin_tick(&self,tick:u64){self.paused_ns.store(0,Ordering::Relaxed);let mut s=self.inner.0.lock().unwrap();s.busy=true;s.snapshot["state"]="running".into();s.snapshot["tick"]=tick.into();}
 pub(crate) fn end_tick(&self,tick:u64,ok:bool){let value={let mut s=self.inner.0.lock().unwrap();s.busy=false;s.origin=None;if s.finish_tick {s.finish_tick=false;s.stop+=1;s.snapshot=json!({"version":VERSION,"session":s.session,"revision":s.revision,"stop":s.stop});}s.snapshot["state"]=if ok{"ready"}else{"failed"}.into();s.snapshot["tick"]=tick.into();s.snapshot.clone()};(self.emit)(value);}
 pub(crate) fn origin(&self,v:Origin){self.inner.0.lock().unwrap().origin=Some(v);}
 pub(crate) fn paused_duration(&self)->Duration{Duration::from_nanos(self.paused_ns.load(Ordering::Relaxed))}
 pub(crate) fn bind<'js>(&self,ctx:&Ctx<'js>)->ai_game_script_quickjs::rquickjs::Result<Function<'js>>{
  let owner=self.clone();Function::new(ctx.clone(),move|ctx:Ctx<'js>,source:String,site:u32,provider:Function<'js>|owner.point(&ctx,source,site,provider))
 }
 fn point<'js>(&self,ctx:&Ctx<'js>,source:String,site:u32,provider:Function<'js>)->ai_game_script_quickjs::rquickjs::Result<()>{
  use ai_game_script_quickjs::rquickjs::Exception;
  if self.cancel.is_cancelled(){return Err(Exception::throw_type(ctx,"SCRIPT_DEBUG_ABORTED"));}
  let (map,position,origin,watches)={let s=self.inner.0.lock().unwrap();
   let m=s.maps.get(&source).ok_or_else(||Exception::throw_type(ctx,"SCRIPT_DEBUG_SOURCE"))?;
   let p=m.sites.get(site.saturating_sub(1) as usize).filter(|p|p.id==site).ok_or_else(||Exception::throw_type(ctx,"SCRIPT_DEBUG_SITE"))?;
   if s.finish_tick{return Ok(());}
   if !s.step&&!s.config.breakpoints.iter().any(|b|b.source==source&&b.site==site){return Ok(());}
   let mut origin=s.origin.clone().ok_or_else(||Exception::throw_type(ctx,"SCRIPT_DEBUG_ORIGIN"))?;
   origin.module=s.modules.get(&source).unwrap().0.clone();
   (m.clone(),p.clone(),origin,s.config.watches.clone())};
  let (variables,omitted)=ai_game_script_quickjs::debug_values::snapshot(ctx,provider,&position.variables,&watches)?;
  let event={let mut s=self.inner.0.lock().unwrap();s.stop+=1;s.paused=true;s.step=false;
   s.snapshot=json!({"version":VERSION,"session":s.session,"revision":s.revision,"state":"paused","stop":s.stop,"tick":origin.tick,"system":origin.system,"module":origin.module,"object":origin.object,"generation":origin.generation,"handler":origin.handler,"source":source,"sourceHash":map.source_hash,"site":position,"variables":variables,"omitted":omitted});
   while serde_json::to_vec(&s.snapshot).unwrap().len()>16384{
    if s.snapshot["variables"].as_array_mut().unwrap().pop().is_none(){s.paused=false;return Err(Exception::throw_type(ctx,"SCRIPT_DEBUG_SNAPSHOT_LIMIT"));}
    s.snapshot["omitted"]=(s.snapshot["omitted"].as_u64().unwrap()+1).into();
   }s.snapshot.clone()};
  let started=Instant::now();(self.emit)(event);
  let remaining=Duration::from_secs(300).saturating_sub(self.paused_duration());
  let s=self.inner.0.lock().unwrap();let (mut s,timed)=self.inner.1.wait_timeout_while(s,remaining,|s|s.paused&&!self.cancel.is_cancelled()).unwrap();
  let elapsed=started.elapsed().as_nanos().min(u64::MAX as u128) as u64;
  self.paused_ns.fetch_add(elapsed,Ordering::Relaxed);self.total_paused.fetch_add(elapsed,Ordering::Relaxed);
  if timed.timed_out(){self.cancel.cancel();s.paused=false;s.snapshot["reason"]="SCRIPT_DEBUG_PAUSE_TIMEOUT".into();}
  if self.cancel.is_cancelled(){return Err(Exception::throw_type(ctx,"SCRIPT_DEBUG_ABORTED"));}Ok(())
 }
}
