
use ai_game_rendering::{Renderer, draw_types::GpuSprite, ui_raster_v2::Source, visual::{draw::{RenderItem, SpriteDraw}, snapshot::{snapshot_camera,snapshot_scene3d}}};
use ai_game_text::{TextServer, run::{self, Align}};
use std::{path::Path, sync::Arc};
fn main() {
 let out=std::env::args().nth(1).unwrap(); let out=Path::new(&out);std::fs::create_dir_all(out).unwrap();
 for dpi in [1.,1.5,2.] {
  let mut text=TextServer::new(true).unwrap();
  let run=run::prepare(&mut text,"中文 Agj09",24.,dpi,7,Align::Left).unwrap();
  let retained=Arc::clone(&run.glyphs[0].glyph);
  let cold=text.work().unwrap();
  let items:Vec<_>=run.glyphs.iter().filter(|g|g.glyph.width>0 && g.glyph.height>0).map(|g| {
   let source=Source::glyph(g.glyph.clone());
   RenderItem::Sprite(SpriteDraw { upload_identity:None, cache_key:source.key().to_owned(),ui_raster:Some(source),expected_hash:None,project_path:String::new(),filter:wgpu::FilterMode::Linear,atlas_region:None,atlas_pixels:false,affine_basis:None,screen_space:true,
    gpu:GpuSprite {position:[20.+g.left,100.-g.top],size:[g.glyph.width as f32/dpi,g.glyph.height as f32/dpi],layer:20_000.,rotation:0.,tint:[1.;4],pivot:[0.,0.],uv_origin:[0.,0.],uv_size:[1.,1.]} })
  }).collect();
  let snapshot=serde_json::json!({"payload":{}});
  let camera=snapshot_camera(&snapshot,320,180);let scene=snapshot_scene3d(&snapshot,320,180).unwrap();
  let mut first=pollster::block_on(Renderer::offscreen(320,180)).unwrap();
  assert!(!format!("{:?}",first.adapter_info().device_type).contains("Cpu"));
  let before=out.join(format!("{dpi}-before.png"));
  assert!(first.render(&items,camera,scene,Path::new("."),Some(&before)).unwrap());
  let work=first.ui_texture_work();assert!(work.uploads>0 && work.uploaded_bytes>0);
  for _ in 0..120 {assert!(first.render(&items,camera,scene,Path::new("."),None).unwrap());}
  assert_eq!(first.ui_texture_work().uploads,work.uploads);
  drop(first);
  let mut second=pollster::block_on(Renderer::offscreen(320,180)).unwrap();
  assert_eq!(second.ui_texture_work().uploads,0);
  let after=out.join(format!("{dpi}-after.png"));
  assert!(second.render(&items,camera,scene,Path::new("."),Some(&after)).unwrap());
  assert_eq!(second.ui_texture_work().uploads,work.uploads);
  assert_eq!(text.work().unwrap(),cold);
  assert!(Arc::ptr_eq(&retained,&text.get('中',24.,dpi,7).unwrap()));
  assert_eq!(text.work().unwrap().rasterizations,cold.rasterizations);
  assert_eq!(std::fs::read(before).unwrap(),std::fs::read(after).unwrap());
  let weak=Arc::downgrade(&retained);drop(retained);drop(run);drop(items);text.close().unwrap();
  assert!(weak.upgrade().is_none());
  assert!(second.render(&[],camera,scene,Path::new("."),None).unwrap());
  assert_eq!(second.texture_count(),0);assert_eq!(second.ui_source_count(),0);
  println!("PASS dpi={dpi} original-alpha-lease device-reupload exact-pixels warm=120 final-textures=0");
 }
}
