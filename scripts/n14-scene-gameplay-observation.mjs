export function assemblyState(value){
 if(value?.state?.game_pause)return {clock:value.state.game_pause.clock,menu:value.state.systems['game:menu'],flow:value.state.systems['game:flow'],progress:value.state.persistence.game_flow,components:value.components};
 for(const v of Object.values(value??{})){if(v&&typeof v==='object'){const r=assemblyState(v);if(r)return r;}if(typeof v==='string'&&v.startsWith('{')){try{const r=assemblyState(JSON.parse(v));if(r)return r;}catch{}}}return null;
}
export function assertAssembly(assert,s){
 assert(s,'committed assembly state');assert.deepEqual(s.progress.values,{coins:3,health:10,stage:3});
 assert.equal(s.clock.paused,false);assert(s.menu.pausedTicks>=2);assert(s.menu.resumed);assert(s.menu.ticks>s.clock.gameplay_tick);
 assert.equal(s.flow.init,2);assert.equal(s.flow.enable,2);assert.equal(s.flow.verified,true);
 assert.equal(s.menu.status,'coins 3 / health 10 / stage 3');
 assert(JSON.stringify(s.components).includes('Running / coins 3 / health 10 / stage 3'),'committed UI feedback');
}
