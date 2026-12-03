/** Diagnostic-only bounded wall clock accounting, not a CPU profiler. */
export function createReactGetterObserver(now, names) {
  let enabled=false,rows={},calls=0,overflow=0,invalid=0;
  const stack=[];
  const allowed=new Set(names);
  return {
    current(){return stack.at(-1)?.name;},
    enter(name) {
      if(!enabled)return undefined;
      if(!allowed.has(name)||stack.length>=32||calls>=200000){overflow++;return undefined;}
      const token={name,start:now(),child:0};calls++;stack.push(token);return token;
    },
    leave(name,token) {
      if(token===undefined)return;
      const end=now();
      if(stack.pop()!==token||token.name!==name){invalid++;return;}
      const duration=end-token.start,self=duration-token.child;
      if(!Number.isFinite(duration)||duration<0||self<-.00001){invalid++;return;}
      const row=rows[name]??={calls:0,totalMs:0,selfMs:0,maxMs:0};
      row.calls++;row.totalMs+=duration;row.selfMs+=Math.max(0,self);row.maxMs=Math.max(row.maxMs,duration);
      if(stack.length)stack.at(-1).child+=duration;
    },
    begin(){if(enabled||stack.length)throw Error('REACT_PHASE_ALREADY_ACTIVE');enabled=true;rows={};calls=0;overflow=0;invalid=0;},
    end(){if(!enabled)throw Error('REACT_PHASE_NOT_ACTIVE');enabled=false;return{version:'n08-react-phase-work/1',rows,calls,overflow,invalid,pending:stack.length,retired:true};},
  };
}
