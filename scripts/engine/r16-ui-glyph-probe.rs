#![allow(dead_code)]
#[path = "__CACHE_PATH__"]
mod ui_glyph_cache_v2;
#[path = "__RUN_PATH__"]
mod ui_text_run_v2;
use image::{Rgba, RgbaImage};
use ab_glyph::Font;
use serde_json::json;
use ui_glyph_cache_v2::GlyphCache;
use ui_text_run_v2::Align;

fn main() {
    let output=std::path::PathBuf::from(std::env::args().nth(1).expect("output directory"));
    let mut results=Vec::new();
    for (generation,dpi) in [1.,1.5,2.].into_iter().enumerate() {
        let mut cache=GlyphCache::new(true).unwrap();
        let mut canvas=RgbaImage::from_pixel((640.*dpi) as u32,(240.*dpi) as u32,Rgba([18,22,30,255]));
        let mut rows=Vec::new();
        for (text,size,x,y,align) in [
            ("中文菜单 · Game UI",24.,20.,14.,Align::Left),
            ("生命 120 / 160  补给 80",20.,20.,64.,Align::Left),
            ("第一行\n第二行",24.,320.,100.,Align::Center),
            ("右侧对齐 123",24.,620.,180.,Align::Right),
        ] {
            let run=ui_text_run_v2::prepare(&mut cache,text,size,dpi,generation as u64,align).unwrap();
            for positioned in &run.glyphs {
                let left=((x+positioned.left)*dpi).round() as i32;
                let top=((y+positioned.top)*dpi).round() as i32;
                for gy in 0..positioned.glyph.height { for gx in 0..positioned.glyph.width {
                    let px=left+gx as i32;let py=top+gy as i32;
                    if px<0||py<0||px>=canvas.width() as i32||py>=canvas.height() as i32 {continue;}
                    let alpha=positioned.glyph.alpha[(gy*positioned.glyph.width+gx) as usize] as u32;
                    let pixel=canvas.get_pixel_mut(px as u32,py as u32);
                    for channel in 0..3 {pixel.0[channel]=((pixel.0[channel] as u32*(255-alpha)+[232,239,248][channel]*alpha+127)/255) as u8;}
                }}
            }
            rows.push(json!({"text":text,"size":size,"widthLogical":run.width,"heightLogical":run.height,"baselineLogical":run.baseline,"glyphs":run.glyphs.len()}));
            let warm=cache.work().unwrap().rasterizations;
            for _ in 0..120 {drop(ui_text_run_v2::prepare(&mut cache,text,size,dpi,generation as u64,align).unwrap());}
            assert_eq!(cache.work().unwrap().rasterizations,warm);
        }
        let path=output.join(format!("text-dpi-{dpi}.png"));canvas.save(&path).unwrap();
        let work=cache.work();let resident=cache.residency();cache.close().unwrap();
        assert_eq!(cache.residency().payload_bytes,0);
        results.push(json!({"dpi":dpi,"generation":generation,"image":path,"rows":rows,"work":work,"residency":resident,"postClose":cache.residency(),"warmRasterizations":0}));
    }
    let mut cache=GlyphCache::new(true).unwrap();
    let mut unique=std::collections::HashMap::new();
    let mut aliases=Vec::new();
    for cp in 0x4e00..=0x59ff {
        let id=ui_glyph_cache_v2::font().unwrap().glyph_id(char::from_u32(cp).unwrap()).0;
        assert_ne!(id,0);
        if let Some(prior)=unique.insert(id,cp) {aliases.push([prior,cp]);}
    }
    let leased=cache.get('\u{4e00}',24.,1.,0).unwrap();
    let mut samples=Vec::new();
    for codepoint in 0x4e00..=0x59ff {
        drop(cache.get(char::from_u32(codepoint).unwrap(),24.,1.,0).unwrap());
        let residency=cache.residency();assert!(residency.entries<=2048&&residency.payload_bytes<=32*1024*1024);
        samples.push(json!({"codepoint":codepoint,"residency":residency,"work":cache.work()}));
    }
    assert!(std::sync::Arc::ptr_eq(&leased,&cache.get('\u{4e00}',24.,1.,0).unwrap()));
    let pressure=json!({"samples":samples,"uniqueGlyphs":unique.len(),"aliasedCodepoints":aliases,"work":cache.work(),"residency":cache.residency(),"leasedOldestPreserved":true});
    drop(leased);cache.close().unwrap();
    std::fs::write(output.join("raster.json"),serde_json::to_vec_pretty(&json!({"scope":"CPU_ALPHA_RASTER_AND_CACHE_NOT_WINDOW_OR_GPU_QUALIFICATION","fontSha256":ui_glyph_cache_v2::FONT_SHA256,"dpi":results,"pressure":pressure,"postClose":cache.residency()})).unwrap()).unwrap();
}
