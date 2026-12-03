/** Diagnostic-only bounded timestamps. The production modules are not edited. */
const init=`
const timelineRows=new Float64Array(16384*6);let timelineCount=0,timelineOverflow=false;
const timeline={emit(event:number,serial:number,submission=0,tick=0,info=0){if(serial<600||serial>901)return;if(timelineCount>=16384){timelineOverflow=true;return;}const i=timelineCount++*6;timelineRows[i]=event;timelineRows[i+1]=performance.timeOrigin+performance.now();timelineRows[i+2]=serial;timelineRows[i+3]=submission;timelineRows[i+4]=tick;timelineRows[i+5]=info;},report(){return{clock:'performance.timeOrigin+performance.now',capacity:16384,overflow:timelineOverflow,rows:Array.from({length:timelineCount},(_,i)=>Array.from(timelineRows.subarray(i*6,i*6+6)))}}};
(globalThis as any).__n08HandoffTimeline=timeline;
`;
const call=(event,serial,submission='0',tick='0',info='0')=>`(globalThis as any).__n08HandoffTimeline.emit(${event},${serial},${submission},${tick},${info});`;
export const workerHandoffTimelinePatches={
 'studio/electron/renderer/viewport-worker-client.ts':[
  ["let epochSerial=0;",init+'\nlet epochSerial=0;'],
  ['    this.#latest={snapshot,view,content};',call(1,'this.#lastPicture+1','0','snapshot.tick')+'    this.#latest={snapshot,view,content};'],
  ['this.#worker.postMessage(command,transfer);',`if(command.kind==='submit'||command.kind==='prepare-next')${call("command.kind==='submit'?2:3","command.kind==='submit'?this.#lastPicture+1:command.serial",'command.value.submission','this.#sent.get(command.value.submission)?.snapshot.tick??0')}else if(command.kind==='ack')${call(4,'command.serial','command.next?.submission??0')}this.#worker.postMessage(command,transfer);`],
  ["      }else if(reply.kind==='picture'){", "      }else if(reply.kind==='picture'){"+call(5,'reply.picture.serial','reply.picture.submission','reply.picture.tick')],
  ['    this.#options.published(p.frame,p.reply);','    this.#options.published(p.frame,p.reply);'+call(8,'serial','p.reply.picture.submission','p.frame.snapshot.tick')],
 ],
 'studio/electron/renderer/viewport-worker-picture-consumer.ts':[
  ['          const ready=pending;pending=undefined;','          const ready=pending;pending=undefined;'+call(6,'ready.serial')],
  ['            serial=ready.serial;hasPicture=true;','            '+call(7,'ready.serial')+'serial=ready.serial;hasPicture=true;'],
 ],
 'studio/electron/renderer/viewport-worker-server.ts':[
  ['/** One dedicated Worker lifetime.',init+'\n/** One dedicated Worker lifetime.'],
  ['    receive(command:ViewportWorkerCommand){',`    receive(command:ViewportWorkerCommand){if(command.kind==='submit'||command.kind==='prepare-next'||command.kind==='ack')${call(11,"command.kind==='submit'?(presenter?.work.serial??0)+1:command.serial","command.kind==='ack'?command.next?.submission??0:command.value.submission",'0',"command.kind==='submit'?1:command.kind==='prepare-next'?2:3")}`],
  ['submission=value.submission;presenter.submit(input,submission);','submission=value.submission;presenter.submit(input,submission);'+call(12,'presenter.work.serial+1','submission','current.tick')],
  ['            pictures++;','            pictures++;'+call(21,'picture.serial','picture.submission','drawn.tick')],
  ["kind:'closed',frames:frameCount", "kind:'closed',handoffTimeline:timeline.report(),frames:frameCount"],
 ],
 'studio/electron/renderer/viewport-worker-presenter.ts':[
  ['    draw(){','    draw(){'+call(15,'serial+1','0','input?.snapshot.tick??0','awaiting===undefined?0:1')],
  ['        const result=drawWebGl3DPresentation(input);',call(16,'serial+1','0','input.snapshot.tick')+'const result=drawWebGl3DPresentation(input);'+call(17,'serial+1','0','input.snapshot.tick',"result.status==='pending'?1:2")],
  ['        if(!result.reusedPixels)bitmap=canvas.transferToImageBitmap();',call(18,'serial+1','0','result.snapshot.tick')+'if(!result.reusedPixels)bitmap=canvas.transferToImageBitmap();'+call(19,'serial+1','0','result.snapshot.tick')],
  ["      if(!canPrepare()||!input)return'idle';", "      if(!canPrepare()||!input)return'idle';"+call(13,'serial+1','0','input.snapshot.tick','awaiting===undefined?0:1')],
  ['      return result;','      '+call(14,'serial+1','0','input.snapshot.tick',"result==='pending'?1:result==='ready'?2:0")+'return result;'],
  ['      preparationCredit=true;scheduler.requestPreparation();',call(23,'serial','0','input?.snapshot.tick??0')+'preparationCredit=true;scheduler.requestPreparation();'],
  ['      awaiting=undefined;preparationCredit=false;',call(22,'value','0','input?.snapshot.tick??0')+'awaiting=undefined;preparationCredit=false;'],
 ],
};
