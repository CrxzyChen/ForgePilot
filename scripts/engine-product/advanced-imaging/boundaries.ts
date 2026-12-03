import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const base='crates/servers/rendering/src/gpu_wgpu/render_pipeline/';
const obligations:[string,string,string][]=[
 ['explicit-version','crates/servers/rendering/src/features.rs','w.version!="rendering-features/2"||w.tier==Tier::Mobile2d'],
 ['required-policy','crates/servers/rendering/src/features.rs','p.reflections.mode==Mode::Required||p.bloom.mode==Mode::Required'],
 ['bounded-steps','crates/servers/rendering/src/features.rs','!(8..=64).contains(&r.steps)'],
 ['bounded-radius','crates/servers/rendering/src/features.rs','!(1..=8).contains(&b.radius)'],
 ['distinct-fallback','crates/servers/rendering/src/features.rs','reasons.push("SCREEN_REFLECTIONS_DISABLED")'],
 ['texture-budget',base+'post_processing.rs','bytes>268435456'],
 ['depth-identity',base+'post_processing.rs','s!=source||d!=input.depth'],
 ['checked-allocations',base+'post_processing.rs','feature_guard::checked(input.device,'],
 ['private-state',base+'imaging.rs','post:Option<post_processing::Post>'],
 ['lazy-selection',base+'imaging.rs','filter(|s|s.reflections||s.bloom)'],
 ['retirement',base+'imaging.rs','self.targets=None;self.post=None;'],
 ['opaque-source',base+'geometry.rs','self.reflections.then_some(Attachment::Named("post.opaque"))'],
 ['before-transparency',base+'post_processing.rs','writes:vec!["geometry.color"]'],
 ['after-scene',base+'post_processing.rs','reads:vec!["scene.color"],writes:vec!["post.color"]'],
 ['same-metering-display',base+'imaging.rs','exposure.contribute(draft,color_resource)'],
 ['uniform-change-only',base+'post_processing.rs','ifrows!=self.last'],
 ['bounded-ray',base+'post_processing.wgsl','i<=u32(p.reflection.x)'],
 ['bounded-filter',base+'bloom.wgsl','i<=radius'],
 ['browser-rejection','studio/workspace/web-player-service.ts',"'rendering_features'innative"],
];
export function validateAdvancedBoundaries(get=read){
 for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),name);
 for(const path of ['post_processing.rs','post_processing.wgsl','bloom.wgsl'])assert(!/WorldRuntime|ai_game_platform|winit::|std::fs|std::thread/u.test(get(base+path)),path+' crosses owner');
 return {policy:'Rendering',deviceFacts:'Platform',intent:'Application/Presentation',history:0,performance:'NOT_QUALIFIED'};
}
export function advancedControls(){return obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replace(needle,'REMOVED_ADVANCED_BOUNDARY');assert.notEqual(changed,original,name);assert.throws(()=>validateAdvancedBoundaries(p=>p===path?changed:read(p)),Error,name);return 'advanced-'+name;});}
