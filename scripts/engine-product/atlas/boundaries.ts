import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {walk} from '../../r10/architecture-inventory.ts';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/"(?:\\.|[^"\\])*"/gu,'""');
const root='crates/servers/rendering/src/',gpu=root+'gpu_wgpu/';
export function validateAtlasBoundaries(get=read){
 const code=(p:string)=>clean(get(p)).replace(/\s+/gu,'');
 assert(code(root+'lib.rs').includes('pub(crate)modglyph_atlas;'),'Atlas must remain private');
 for(const dir of ['crates/servers/text/src','crates/engine-presentation/src','crates/ui/src','crates/platform/drivers/src'])for(const p of walk(dir).filter(p=>p.endsWith('.rs'))){
  assert(!/\b(?:glyph_atlas|GlyphAtlas)\b/u.test(clean(get(p))),'Atlas policy escaped Rendering: '+p);
 }
 const load=code(gpu+'ui_raster_v2.rs');
 assert(load.includes('ifletSome(glyph)=source.alpha(){returncrate::glyph_atlas::load(renderer,source,glyph);'),'Glyph upload must route to atlas');
 assert(load.includes('letPixels::Image(image)=&source.pixelselse'),'Standalone upload must admit images only');
 assert(!load.includes('letpixels=source.rgba()'),'Retired standalone glyph RGBA upload');
 const prepare=code(gpu+'render_pipeline/preparation.rs');
 assert(prepare.includes('crate::glyph_atlas::flush(self)?'),'Atlas upload missing from ordinary prepare');
 assert(prepare.includes('prepare_with_atlas(')&&prepare.includes('Some(&self.state.resources.gpu.glyph_atlas)'),'Ordinary preparation lost UV owner');
 assert(code(gpu+'renderer.rs').includes('glyph_atlas.submitted(&self.graphics.queue)'),'Submitted frames must retain pages');
 assert(code(gpu+'native_sprite_instances.rs').includes('atlas.uv('),'Sprite UV mapping bypassed');
 assert(code(gpu+'render_resources/mod.rs').includes('!self.gpu.glyph_atlas.contains(key)'),'Glyph aliases charged as individual textures');
 assert(code(gpu+'render_resources/mod.rs').includes('static_asset_gpu_payload_bytes_with_atlas(include_unused,self.gpu.glyph_atlas.payload_bytes())'),'Admission dropped in-flight payload');
 const atlas=code(gpu+'glyph_atlas.rs');
 assert(atlas.includes('queue.on_submitted_work_done(')&&atlas.includes('drop(leases)')&&atlas.includes('drop(staging)'),'Completion leases absent');
 assert(atlas.includes('!self.selected.contains(id)')&&atlas.includes('p.allocation.leases.load(Ordering::Acquire)==0'),'Unsafe page eviction');
 assert(atlas.includes('encoder.copy_buffer_to_texture(')&&atlas.includes('encoder.copy_buffer_to_buffer('),'Actual atlas upload or bounds missing');
 assert(atlas.includes('generation!=')||atlas.includes('v!=generation'),'Device generation check missing');
 assert(code(root+'player-sprite.wgsl').includes('clamp(input.uv*size,vec2<f32>(0.5),size-vec2<f32>(0.5))'),'Glyph clamp lost standalone edge semantics');
 return {owner:'Rendering',cpu:'Text',layout:'Presentation/UI',device:'Platform',pages:'per device generation',ordinaryUpload:'batched staging + completion leases'};
}
export function atlasControls(){
 const cases:[string,string,(s:string)=>string][]=[
  ['public',root+'lib.rs',s=>s.replace('pub(crate) mod glyph_atlas;','pub mod glyph_atlas;')],
  ['text-owner','crates/servers/text/src/lib.rs',s=>s+'\nstruct GlyphAtlas {}'],
  ['platform-policy','crates/platform/drivers/src/lib.rs',s=>s+'\nstruct GlyphAtlas {}'],
  ['presentation-policy','crates/engine-presentation/src/lib.rs',s=>s+'\nstruct GlyphAtlas {}'],
  ['standalone',gpu+'ui_raster_v2.rs',s=>s.replace('crate::glyph_atlas::load','legacy::load')],
  ['image-only',gpu+'ui_raster_v2.rs',s=>s.replace('Pixels::Image(image)','Pixels::Alpha(image)')],
  ['flush',gpu+'render_pipeline/preparation.rs',s=>s.replace('crate::glyph_atlas::flush(self)?','Ok::<(),String>(())?')+'\n// crate::glyph_atlas::flush(self)?'],
  ['draw-lease',gpu+'renderer.rs',s=>s.replace('glyph_atlas.submitted','glyph_atlas.noop')],
  ['uv',gpu+'native_sprite_instances.rs',s=>s.replace('atlas.uv(','atlas.none(')],
  ['double-charge',gpu+'render_resources/mod.rs',s=>s.replace('!self.gpu.glyph_atlas.contains(key)','true')],
  ['completion',gpu+'glyph_atlas.rs',s=>s.replaceAll('queue.on_submitted_work_done','queue.noop')],
  ['in-flight-eviction',gpu+'glyph_atlas.rs',s=>s.replace(/p\.allocation\.leases\.load\(Ordering::Acquire\)\s*==\s*0/u,'true')],
  ['budget-retirement',gpu+'render_resources/mod.rs',s=>s.replace('include_unused, self.gpu.glyph_atlas.payload_bytes()','include_unused, self.gpu.glyph_atlas.owned_page_bytes()')],
  ['edge',root+'player-sprite.wgsl',s=>s.replace('clamp(input.uv * size, vec2<f32>(0.5), size - vec2<f32>(0.5))','input.uv * size')],
 ];
 return cases.map(([name,path,mutate])=>{assert.notEqual(mutate(read(path)),read(path),name);assert.throws(()=>validateAtlasBoundaries(p=>p===path?mutate(read(p)):read(p)),Error,name);return 'atlas-'+name;});
}
