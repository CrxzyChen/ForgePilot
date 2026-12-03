#![allow(dead_code)]
#[path = "__CACHE_PATH__"]
mod ui_glyph_cache_v2;
#[path = "__RUN_PATH__"]
mod ui_text_run_v2;

use ab_glyph::Font;
use serde_json::json;
use ui_glyph_cache_v2::GlyphCache;
use ui_text_run_v2::Align;

fn main() {
    let face = ui_glyph_cache_v2::font().unwrap();
    let mut rows = Vec::new();
    for dpi in [1., 1.5, 2.] {
        let mut cache = GlyphCache::new(true).unwrap();
        for size in [12., 16., 24.] {
            for (label, align) in [
                ("left", Align::Left),
                ("center", Align::Center),
                ("right", Align::Right),
            ] {
                for text in [
                    "中文菜单",
                    "菜单项目 020",
                    "中文菜单 · 音频与滚动列表",
                    "第一行\r\n第二行",
                ] {
                    let run =
                        ui_text_run_v2::prepare(&mut cache, text, size, dpi, 1, align).unwrap();
                    let glyphs: Vec<_> = run.glyphs.iter().map(|g| json!({
                        "left": g.left, "top": g.top, "advance": g.glyph.advance,
                        "offset": g.glyph.offset, "width": g.glyph.width, "height": g.glyph.height,
                        "alphaBytes": g.glyph.alpha.len()
                    })).collect();
                    rows.push(json!({"dpi": dpi, "size": size, "align": label, "text": text,
                        "width": run.width, "height": run.height, "baseline": run.baseline, "glyphs": glyphs}));
                }
            }
        }
        cache.close().unwrap();
        assert_eq!(cache.residency().entries, 0);
        assert_eq!(cache.residency().payload_bytes, 0);
        assert_eq!(cache.residency().leased_entries, 0);
    }
    let result = json!({"scope":"CURRENT_PRODUCTION_CPU_FONT_METRICS_NOT_WINDOW_OR_GPU",
        "fontSha256": ui_glyph_cache_v2::FONT_SHA256, "unitsPerEm": face.units_per_em(),
        "ascentUnscaled": face.ascent_unscaled(), "descentUnscaled": face.descent_unscaled(),
        "lineGapUnscaled": face.line_gap_unscaled(), "rows": rows, "closedCaches": 3});
    std::fs::write(
        std::env::args().nth(1).unwrap(),
        serde_json::to_vec_pretty(&result).unwrap(),
    )
    .unwrap();
}
