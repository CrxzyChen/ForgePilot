//! Portable default CJK font. Glyph rasterization is cached and independent of
//! OS-installed fonts, so captured frames and standalone games use the same face.

use ab_glyph::{Font, FontRef, ScaleFont, VariableFont, point};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, OnceLock};

pub const LICENSE: &str = include_str!("../../../../third-party/noto-sans-sc/OFL.txt");
const RASTER_EM: f32 = 48.0;
const CACHE_LIMIT: usize = 512;
struct RasterGlyph {
    advance: f32,
    spans: Vec<[f32; 3]>,
}
fn font() -> &'static FontRef<'static> {
    static FONT: OnceLock<FontRef<'static>> = OnceLock::new();
    FONT.get_or_init(|| {
        let mut font = FontRef::try_from_slice(include_bytes!(
            "../../../../third-party/noto-sans-sc/NotoSansSC.ttf"
        ))
        .expect("bundled Noto Sans SC must be valid");
        font.set_variation(b"wght", 400.0);
        font
    })
}
fn glyph(character: char) -> Arc<RasterGlyph> {
    static CACHE: OnceLock<Mutex<BTreeMap<char, Arc<RasterGlyph>>>> = OnceLock::new();
    let mut cache = CACHE
        .get_or_init(|| Mutex::new(BTreeMap::new()))
        .lock()
        .expect("font cache");
    if let Some(glyph) = cache.get(&character) {
        return Arc::clone(glyph);
    }
    let face = font();
    // ab_glyph scales by ascender minus descender, while HUD size is an em.
    let scale = RASTER_EM * face.height_unscaled() / face.units_per_em().expect("font em");
    let scaled = face.as_scaled(scale);
    let id = face.glyph_id(character);
    let mut glyph = RasterGlyph {
        advance: scaled.h_advance(id),
        spans: Vec::new(),
    };
    if let Some(outline) = face.outline_glyph(id.with_scale_and_position(scale, point(0.0, 0.0))) {
        let bounds = outline.px_bounds();
        let width = bounds.width() as usize;
        let height = bounds.height() as usize;
        let mut pixels = vec![false; width * height];
        outline.draw(|x, y, coverage| pixels[y as usize * width + x as usize] = coverage >= 0.35);
        for y in 0..height {
            let mut x = 0;
            while x < width {
                if !pixels[y * width + x] {
                    x += 1;
                    continue;
                }
                let start = x;
                while x < width && pixels[y * width + x] {
                    x += 1;
                }
                glyph.spans.push([
                    bounds.min.x + start as f32,
                    bounds.min.y + y as f32,
                    (x - start) as f32,
                ]);
            }
        }
    }
    let glyph = Arc::new(glyph);
    if cache.len() >= CACHE_LIMIT {
        cache.clear();
    }
    cache.insert(character, Arc::clone(&glyph));
    glyph
}

/// Emit positioned CPU spans in original order. The consumer enforces its draw budget.
pub fn visit_text(
    text: &str,
    position: [f32; 2],
    size: f32,
    align: &str,
    mut emit: impl FnMut([f32; 2], [f32; 2]) -> Result<(), String>,
) -> Result<(), String> {
    let size = size.abs().max(0.1);
    let factor = size / RASTER_EM;
    for (line_index, line) in text.lines().enumerate() {
        let glyphs: Vec<_> = line.chars().map(glyph).collect();
        let width: f32 = glyphs.iter().map(|glyph| glyph.advance * factor).sum();
        let mut x = position[0]
            - match align {
                "center" => width / 2.0,
                "right" => width,
                _ => 0.0,
            };
        let baseline = position[1] - size * 0.35 - line_index as f32 * size * 1.3;
        for glyph in glyphs {
            for span in &glyph.spans {
                emit(
                    [x + span[0] * factor, baseline - (span[1] + 1.0) * factor],
                    [span[2] * factor, factor],
                )?;
            }
            x += glyph.advance * factor;
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    struct TestSpan {
        position: [f32; 2],
        size: [f32; 2],
    }
    fn push_text(
        result: &mut Vec<TestSpan>,
        text: &str,
        position: [f32; 2],
        size: f32,
        _color: [f32; 4],
        align: &str,
        _layer: f32,
    ) {
        visit_text(text, position, size, align, |position, size| {
            result.push(TestSpan { position, size });
            Ok(())
        })
        .expect("unbounded compatibility caller");
    }
    #[test]
    fn chinese_glyphs_are_distinct_from_fallback_and_cached() {
        let fallback = glyph('?');
        for ch in "旅者生命补给留下休整弓兵医师阵亡".chars() {
            assert_ne!(font().glyph_id(ch).0, 0);
            let actual = glyph(ch);
            assert!(!actual.spans.is_empty());
            assert_ne!(actual.spans, fallback.spans);
            assert!(Arc::ptr_eq(&actual, &glyph(ch)));
        }
    }
    #[test]
    fn mixed_text_alignment_and_newlines_preserve_geometry() {
        let mut left = vec![];
        let mut right = vec![];
        push_text(
            &mut left,
            "生命 120/160\n补给 80",
            [0.0, 0.0],
            24.0,
            [1.0; 4],
            "left",
            0.0,
        );
        push_text(
            &mut right,
            "生命 120/160\n补给 80",
            [0.0, 0.0],
            24.0,
            [1.0; 4],
            "right",
            0.0,
        );
        assert!(!left.is_empty());
        assert_eq!(left.len(), right.len());
        for (a, b) in left.iter().zip(&right) {
            assert_eq!(a.position[1], b.position[1]);
            assert!(a.position[0] > b.position[0]);
        }
        assert!(left.iter().all(|p| p.size[0] > 0.0 && p.size[1] > 0.0));
    }
}
