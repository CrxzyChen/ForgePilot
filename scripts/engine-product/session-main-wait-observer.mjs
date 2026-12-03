/** Diagnostic-only bounded phases and sampled main CPU; never installed by production. */
import {Session} from 'node:inspector';
import {performance} from 'node:perf_hooks';
import {HostWaitObserver} from './host-wait-observer.mjs';

export class SessionMainWaitObserver extends HostWaitObserver {
 constructor(options={}) {
  super(options);
  this.profileState='NOT_STARTED';this.profileBounds={};this.inspector=undefined;
  this.profile=undefined;this.pending=Promise.resolve();
 }
 mark(kind,value=0) {
  super.mark(kind,value);
  if(kind!==10)return;
  if(value===600&&this.profileState==='NOT_STARTED') {
   this.profileState='STARTING';
   this.pending=this.startProfile().catch(e=>{this.fail(String(e));this.profileState='FAILED';});
  }
  if(value===4200&&this.profileState!=='NOT_STARTED')
   this.pending=this.pending.then(()=>this.stopProfile()).catch(e=>{this.fail(String(e));this.profileState='FAILED';});
 }
 post(method,params={}) {
  return new Promise((resolve,reject)=>this.inspector.post(method,params,(e,r)=>e?reject(e):resolve(r)));
 }
 async startProfile() {
  this.inspector=new Session();this.inspector.connect();
  await this.post('Profiler.enable');
  await this.post('Profiler.setSamplingInterval',{interval:1000});
  this.profileBounds.startBefore=performance.now();
  await this.post('Profiler.start');
  this.profileBounds.startAfter=performance.now();
  this.profileState='RUNNING';
 }
 async stopProfile() {
  if(this.profileState!=='RUNNING')return;
  this.profileBounds.stopBefore=performance.now();
  const {profile}=await this.post('Profiler.stop');
  this.profileBounds.stopAfter=performance.now();
  await this.post('Profiler.disable');
  this.inspector.disconnect();this.inspector=undefined;
  if(profile.samples.length>100000||profile.nodes.length>50000)throw Error('CPU_PROFILE_CAPACITY');
  this.profile=profile;this.profileState='COMPLETE';
 }
 async finish() {
  await this.pending;
  if(this.profileState==='RUNNING'){await this.stopProfile();this.fail('EARLY_PROFILE_STOP');}
  this.inspector?.disconnect();
  return {...super.seal(),identity:'n08-session-main-wait-phases/1',
   profileState:this.profileState,profileBounds:this.profileBounds,profile:this.profile,
   profileScope:'Statistical main CPU attribution; includes profiler overhead. Start/stop bracketed by main clock. Not exact per-Tick attribution.'};
 }
}
