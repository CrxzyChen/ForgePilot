type Row={serial:number;tick:number;elapsedMs:number;exclusive:Record<string,number>;inclusive:Record<string,number>;calls:Record<string,number>;failed:boolean};
type Scope={name:string;start:number;children:number};
/** Complete synchronous operations only. No clocks inside recursive graph nodes. */
export class ReceiverPhaseObserver {
 private enabled=false;private started=false;private rows:Row[]=[];private row:Row|undefined;private stack:Scope[]=[];
 private readonly now:()=>number;
 constructor(now:()=>number=()=>performance.now()){this.now=now;}
 start(){if(this.started)throw Error('RECEIVER_PHASE_ALREADY_STARTED');this.enabled=this.started=true;}
 begin(serial:number,tick:number){
  if(!this.enabled)return false;
  if(this.row||this.rows.length>=8192||!Number.isSafeInteger(serial)||serial<1||!Number.isSafeInteger(tick)||tick<0)throw Error('RECEIVER_PHASE_BEGIN');
  this.row={serial,tick,elapsedMs:0,exclusive:{},inclusive:{},calls:{},failed:false};this.stack=[{name:'receive_remainder',start:this.now(),children:0}];return true;
 }
 measure<T>(name:string,run:()=>T):T{
  if(!this.row)return run();
  if(this.stack.length>=16)throw Error('RECEIVER_PHASE_DEPTH');
  this.stack.push({name,start:this.now(),children:0});
  try{return run();}catch(error){this.row.failed=true;throw error;}finally{this.leave();}
 }
 private leave(){
  const scope=this.stack.pop(),r=this.row;if(!scope||!r)throw Error('RECEIVER_PHASE_STACK');
  const elapsed=this.now()-scope.start;if(elapsed<0||elapsed+0.001<scope.children)throw Error('RECEIVER_PHASE_CLOCK');
  r.exclusive[scope.name]=(r.exclusive[scope.name]??0)+Math.max(0,elapsed-scope.children);
  r.inclusive[scope.name]=(r.inclusive[scope.name]??0)+elapsed;r.calls[scope.name]=(r.calls[scope.name]??0)+1;
  if(this.stack.length)this.stack[this.stack.length-1]!.children+=elapsed;else r.elapsedMs=elapsed;
 }
 end(token:boolean){
  if(!token)return;if(!this.row||this.stack.length!==1)throw Error('RECEIVER_PHASE_END');
  this.leave();const r=this.row;if(Math.abs(Object.values(r.exclusive).reduce((a,b)=>a+b,0)-r.elapsedMs)>.001)throw Error('RECEIVER_PHASE_CONSERVATION');
  this.rows.push(r);this.row=undefined;
 }
 stop(){if(!this.started||this.row||!this.enabled)throw Error('RECEIVER_PHASE_STOP');this.enabled=false;return{capacity:8192,rows:structuredClone(this.rows),active:false,scope:'SYNCHRONOUS_PRIVATE_PORT_AFTER_ENVELOPE_THROUGH_ACK_EXCLUSIVE_AND_INCLUSIVE_NOT_NATIVE_SELF'};}
}
