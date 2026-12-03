import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateAccessibleTextContract,accessibleTextControls} from './text-contract.ts';
const read=(p:string)=>readFileSync(p,'utf8'), clean=(s:string)=>s.replace(/\s+/gu,'');
const driver='crates/platform/drivers/src/accessibility.rs', owner='crates/engine-interaction/src/ui.rs',host='crates/player/src/accessibility_host.rs';
const rules=[
 ['bounded-tree','crates/engine-core/src/accessibility.rs','self.nodes.len()>MAX_NODES'],
 ['bounded-text','crates/engine-core/src/accessibility.rs','bytes>MAX_TEXT_BYTES'],
 ['presented-only',owner,'self.shown.as_ref().map(|v|'],
 ['stale-action',owner,'request.owner!=v.owner||request.revision!=v.version'],
 ['eligible-action',owner,'n.id==request.target&&n.enabled&&n.role==ai_game_core::accessibility::Role::Button'],
 ['system-root',driver,'r.target_tree!=accesskit::TreeId::ROOT'],
 ['queue-budget',driver,'s.queue.len()>=32'],
 ['no-payload',driver,'r.data.is_some()'],
 ['closed-callback',driver,'ifs.closed{return;}'],
 ['cache-reuse',driver,'old.same(&frame)'],
 ['id-no-reuse',driver,'self.next.checked_add(1)'],
 ['retirement',driver,'s.closed=true;s.active=false;'],
 ['ordinary-action',host,'self.route_native_ui(ai_game_ui::interaction::Input::Confirm)?;'],
 ['host-lifecycle',host,'self.application.cancel_requested_at().is_some()'],
 ['ordinary-close','crates/player/src/host/mod.rs','self.accessibility.retire();'],
 ['replacement','crates/player/src/host/persistence.rs','self.accessibility.clear();'],
 ['window-order','crates/player/src/host/mod.rs','Bridge::new(event_loop,&window,&self.package.project.name)'],
];
export function validateAccessibilityBoundaries(get=read){
 validateAccessibleTextContract(get);
 for(const[name,path,needle]of rules)assert(clean(get(path)).includes(needle),'accessibility-'+name);
 assert(!/\bai_game_(?:ui|presentation|interaction|runtime|world|rendering)\s*::/u.test(get(driver)),'accessibility driver owns upper state');
 assert(!/\b(?:accesskit|winit|wgpu)\s*::/u.test(get(owner)),'accessibility interaction imports device');
 return {tree:'UI semantic values admitted after presentation',focus:'Interaction',native:'Platform AccessKit',execution:'Host ordinary input',deviceQualification:'NOT_PROVEN'};
}
export function accessibilityControls(){
 const rows:string[]=[];for(const[n,p,s]of rules){assert.throws(()=>validateAccessibilityBoundaries(f=>f===p?clean(read(f)).replaceAll(s,'REMOVED_ACCESSIBILITY_GUARD'):read(f)));rows.push('accessibility-'+n);}
 for(const[p,s]of [[driver,'use ai_game_runtime::World;'],[owner,'use accesskit::Node;']]){assert.throws(()=>validateAccessibilityBoundaries(f=>read(f)+(f===p?s:'')));rows.push('accessibility-forbidden-'+p);}
 rows.push(...accessibleTextControls());
 return rows;
}
