const calibrationSchedule=JSON.parse(readFileSync(SCHEDULE_PATH_LITERAL,'utf8'));
const maximumLateness=MAXIMUM_LATENESS_LITERAL;
const delayUntil=async deadline=>{while(performance.now()<deadline)await new Promise(r=>setTimeout(r,Math.max(1,deadline-performance.now())));};
for(let cycle=0;cycle<39;cycle++){
 const planned=calibrationSchedule[cycle];assert.equal(planned.cycle,cycle);
 const dpi=[1,1.5,2][cycle%3];assert.equal(dpi,planned.dpi);await scale(dpi);
 const openedAt=performance.now(),frames=[];let maximumStartLatenessMs=0;
 const idle=()=>js("({gameUI:!!document.querySelector('[data-game-ui]'),workbench:!!document.querySelector('.ide-shell-v2'),runtime:window.lifecycleRuntime,dpi:devicePixelRatio})");
 const requireIdle=state=>{assert(state.workbench&&!state.gameUI);assert(!state.runtime||state.runtime.status!=='running');};
 const before=await idle();requireIdle(before);assert.equal(before.dpi,dpi);
 for(let frame=0;frame<120;frame++){
  const plan=planned.frames[frame];assert.equal(plan.frame,frame);
  if(frame===60)await scale(planned.liveTransitionDpi);
  const bounds=win.getContentBounds();assert.equal(bounds.width,plan.contentBounds.width);assert.equal(bounds.height,plan.contentBounds.height);
  const captures=[];let image;
  for(const attempt of plan.attempts){
   const deadline=openedAt+attempt.startOffsetMs;await delayUntil(deadline);
   const captureStarted=performance.now(),latenessMs=captureStarted-deadline;
   maximumStartLatenessMs=Math.max(maximumStartLatenessMs,latenessMs);
   image=await screenshot(plan.clip);
   captures.push({attempt:attempt.attempt,deadline,captureStarted,completedAt:performance.now(),latenessMs,sha256:createHash('sha256').update(image).digest('hex')});
   assert.equal(image.readUInt32BE(16),plan.clip.width);assert.equal(image.readUInt32BE(20),plan.clip.height);
  }
  frames.push({frame,dpi:plan.dpi,captureClip:plan.clip,contentBounds:bounds,captures,completedAt:performance.now()});
  if(frame%30===29)write('cycle-'+cycle+'-pending',{cycle,frames});
  if(frame===119)writeFileSync(out+'/cycle-'+cycle+'-last-row.png',image);
 }
 await delayUntil(openedAt+planned.beforeCloseOffsetMs);
 const beforeCloseAt=performance.now();maximumStartLatenessMs=Math.max(maximumStartLatenessMs,beforeCloseAt-openedAt-planned.beforeCloseOffsetMs);
 const beforeCloseTree=await tree('before-close-'+cycle),beforeCloseMain=process.memoryUsage(),beforeClose=app.getAppMetrics();
 await delayUntil(openedAt+planned.closedOffsetMs);
 const closedAt=performance.now();maximumStartLatenessMs=Math.max(maximumStartLatenessMs,closedAt-openedAt-planned.closedOffsetMs);
 const afterCloseTree=await tree('after-close-'+cycle),afterCloseMain=process.memoryUsage(),afterClose=app.getAppMetrics();
 const after=await idle();requireIdle(after);assert.equal(after.dpi,planned.liveTransitionDpi);
 const audioClosed=await js('window.cycleAudio()');assert.equal(audioClosed.liveCursors,0);assert.deepEqual(audioClosed.contexts,[]);
 for(const t of [beforeCloseTree,afterCloseTree])assert(!t.processes.some(p=>/^(?:game-runtime|ui-runtime-v2|studio-host-clock)[.]exe$/i.test(p.name)));
 const parent=afterClose.find(m=>m.pid===process.pid);assert.equal(parent.creationTime,identity.creationTime);warmClosed??=afterClose;
 const row={calibrationArm:'idle',gameWorkload:false,cycle,dpi,liveTransitionDpi:planned.liveTransitionDpi,openedAt,beforeCloseAt,closedAt,beforeCloseMain,afterCloseMain,beforeCloseTree,afterCloseTree,beforeClose,afterClose,audioClosed,before,after,frames,completedFrames:frames.length,committedTicks:0,maximumStartLatenessMs,parent:{pid:process.pid,creationTime:parent.creationTime}};
 cycles.push(row);write('cycle-'+cycle,row);
 assert(maximumStartLatenessMs<=maximumLateness,'CALIBRATION_SCHEDULE_LATE:'+maximumStartLatenessMs);
 console.log(JSON.stringify({phase:'memory-trend-idle-calibration',cycle:cycle+1,total:39,captures:frames.reduce((n,f)=>n+f.captures.length,0),maximumStartLatenessMs}));
}
