import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const features='crates/servers/rendering/src/features.rs',renderer='crates/servers/rendering/src/gpu_wgpu/renderer.rs',service='crates/servers/rendering/src/gpu_wgpu/service.rs',recovery='crates/servers/rendering/src/gpu_wgpu/device_recovery.rs',imaging='crates/servers/rendering/src/gpu_wgpu/render_pipeline/imaging.rs',spatial='crates/servers/rendering/src/gpu_wgpu/render_pipeline/spatial.rs',admission='crates/engine-application/src/source/rendering_features.rs',guard='crates/servers/rendering/src/gpu_wgpu/feature_guard.rs';
const obligations:[string,string,string][]=[
 ['standalone-native-admission','crates/engine-application/src/source/ui.rs','audio||crate::source::rendering_features::admit(value)?.is_some()'],
 ['required-never-fallback',features,'self.fallback!=Fallback::Base||self.required()'],
 ['extent-budget',features,'u64::from(width)*u64::from(height)>self.max_pixels'],
 ['base-minimum',features,'!f.compute||!f.depth_render||!f.depth_sample||!f.depth_msaa4'],
 ['off-rejects-input',features,'present&&mode==Mode::Off'],
 ['cold-selection',service,'pubfnselect_features(&mutself,request:Option<crate::features::Request>)->Result<(),String>{ifself.renderer.is_some()||self.device_recovery.pending()'],
 ['cold-initial-window',service,'pubfninitial_window_extent(&self,requested:[u32;2])->Result<Option<[u32;2]>,String>{ifself.renderer.is_some()||self.device_recovery.pending()'],
 ['private-request-owner',service,'features:Option<crate::features::Request>'],
 ['private-backend-constructor',renderer,'pub(crate)asyncfncreate_selected'],
 ['terminal-resize',renderer,'self.feature_error=Some(error);return;'],
 ['viewport-before-device',renderer,'selected.viewport(width,height)?'],
 ['recovery-reselection',recovery,'letfeatures=previous.feature_selection.as_ref().map(|s|s.requested.clone());'],
 ['automatic-admission',imaging,'selection.exposure(automatic.is_some())?'],
 ['spatial-admission',spatial,'selection.spatial'],
 ['catalog-closure',admission,'native.get("rendering_features")!=value.get("rendering_features")'],
 ['validation-errors',guard,'validation.pop()'],
 ['oom-errors',guard,'oom.pop()'],
 ['offscreen-selected','crates/servers/rendering/src/gpu_wgpu/offscreen_scene.rs','Renderer::create_selected'],
 ['source-preview-closure','crates/player/src/diagnostics/scene_preview.rs','projected.features!=self.features'],
 ['no-software-selected-fallback','crates/servers/rendering/src/diagnostics/snapshot.rs','OffscreenScene::from_snapshot_selected(snapshot,items,asset_root,width,height,quality,features)?'],
];
export function validateRenderingFeatureBoundaries(get=read){
 for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),name);
 const platform=get('crates/platform/api/src/graphics.rs');assert(!/wgpu::|crate::features|WorldRuntime/u.test(platform),'Platform facts depend on policy/World');
 return {facts:'Platform',policyEffectsHistory:'Rendering',coldSourceClosure:'Application',intent:'Presentation',fallback:'explicit optional only',performance:'NOT_QUALIFIED'};
}
export function renderingFeatureControls(){return obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replace(needle,'REMOVED_FEATURE_BOUNDARY');assert.notEqual(changed,original,name);assert.throws(()=>validateRenderingFeatureBoundaries(p=>p===path?changed:read(p)),Error,name);return 'render-features-'+name;});}
