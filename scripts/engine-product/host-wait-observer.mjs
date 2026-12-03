/** Diagnostic-only Node main-process clock. No renderer or native clock subtraction. */
import {PerformanceObserver,performance} from 'node:perf_hooks';

export class HostWaitObserver{
 constructor({capacity=131072,gcCapacity=2048,clock=()=>performance.now(),observeGc=true}={}){
  this.capacity=capacity;this.gcCapacity=gcCapacity;this.clock=clock;
  this.data=new Float64Array(capacity*6);this.gcData=new Float64Array(gcCapacity*5);
  this.count=0;this.gcCount=0;this.overflow=0;this.gcOverflow=0;this.owners=0;
  this.owner=0;this.epoch=0;this.permit=0;this.failures=[];this.sealed=false;
  if(observeGc){
   this.observer=new PerformanceObserver(list=>{for(const e of list.getEntries())this.recordGc(e);});
   this.observer.observe({entryTypes:['gc']});
  }
 }
 fail(reason){if(this.failures.length<16)this.failures.push(reason);}
 newOwner(){if(++this.owners>64)this.fail('OWNER_CAPACITY');return this.owners;}
 event(kind,owner,epoch,permit,value=0){
  if(this.sealed)return;
  if(this.count===this.capacity){this.overflow++;return;}
  const at=this.count++*6;
  this.data[at]=this.clock();this.data[at+1]=kind;this.data[at+2]=owner;
  this.data[at+3]=epoch;this.data[at+4]=permit;this.data[at+5]=value;
 }
 begin(owner,epoch,permit){
  if(this.owner)this.fail('OVERLAPPING_ADVANCE');
  this.owner=owner;this.epoch=epoch;this.permit=permit;
  this.event(1,owner,epoch,permit);
 }
 end(owner,epoch,permit,executed){
  if(this.owner!==owner||this.epoch!==epoch||this.permit!==permit)this.fail('ADVANCE_OWNER_MISMATCH');
  this.event(2,owner,epoch,permit,executed?1:0);
  this.owner=0;this.epoch=0;this.permit=0;
 }
 mark(kind,value=0){this.event(kind,this.owner,this.epoch,this.permit,value);}
 recordGc(entry){
  if(this.sealed)return;
  if(this.gcCount===this.gcCapacity){this.gcOverflow++;return;}
  const at=this.gcCount++*5;
  this.gcData[at]=entry.startTime;this.gcData[at+1]=entry.duration;
  this.gcData[at+2]=entry.detail.kind;this.gcData[at+3]=entry.detail.flags;
  this.gcData[at+4]=this.clock();
 }
 seal(){
  if(this.observer){for(const entry of this.observer.takeRecords())this.recordGc(entry);this.observer.disconnect();this.observer=undefined;}
  this.sealed=true;
  return{identity:'n08-host-wait-phases/1',pid:process.pid,timeOrigin:performance.timeOrigin,
   clock:'node:perf_hooks.performance.now',rows:Array.from(this.data.subarray(0,this.count*6)),
   width:6,gc:Array.from(this.gcData.subarray(0,this.gcCount*5)),gcWidth:5,owners:this.owners,
   overflow:this.overflow,gcOverflow:this.gcOverflow,failures:this.failures,activeOwner:this.owner,
   capacity:this.capacity,gcCapacity:this.gcCapacity,forcedGc:false,qualification:'NOT_RUN'};
 }
}
