import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
/** Fresh parent workload plus admitted32 followers. The original600Tick journal
 * stays unchanged. Longer measurements count every validated real marker while
 * retaining only its bounded first600Tick journal; no SDK budget is expanded. */
export function createControllerPerformanceProjectFixture(parent:string){
 const f=createControllerAttachmentProjectFixture(parent),path='scripts/render-animation.ts';
 let source=readFileSync(join(f.root,path),'utf8');
 const previous='events:previous?.events??[]';assert(source.includes(previous));source=source.replace(previous,previous+',eventCount:previous?.eventCount??0');
 const bound="if(events.length>=256)throw Error('marker fixture observation budget');";assert(source.includes(bound));source=source.replace(bound,'');
 const record='events.push([ctx.tick,actor,p.epoch,p.cycle,marker]);ctx.setState({...state,events});';assert(source.includes(record));
 source=source.replace(record,'if(ctx.tick<=600)events.push([ctx.tick,actor,p.epoch,p.cycle,marker]);ctx.setState({...state,events,eventCount:(state.eventCount??0)+1});');
 f.put(path,source);return{...f,scope:'EXACT_PARENT_720TICK_PERFORMANCE_WORKLOAD_PLUS32_FOLLOWERS_ALL_MARKERS_COUNTED_BOUNDED600_JOURNAL'};
}
