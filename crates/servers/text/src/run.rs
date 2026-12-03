//! Device-free UI2 text geometry carrying leased alpha glyphs into the renderer.
//! Source string and semantic node identity are retained by the owning UI state.
use crate::font::{font, physical_scale};
use crate::server::{GlyphLease, TextServer};
use ab_glyph::{Font, ScaleFont};

pub struct PositionedGlyph {
    pub left: f32,
    pub top: f32,
    pub glyph: GlyphLease,
}
pub struct TextRun {
    pub glyphs: Vec<PositionedGlyph>,
    pub width: f32,
    pub height: f32,
    pub baseline: f32,
}
#[derive(Clone, Copy)]
pub enum Align {
    Left,
    Center,
    Right,
}

pub fn prepare(
    cache: &mut TextServer,
    text: &str,
    size: f32,
    dpi: f32,
    generation: u64,
    align: Align,
) -> Result<TextRun, String> {
    prepare_bounded(cache, text, size, dpi, generation, align, 65536)
}

pub fn prepare_layout(
    cache: &mut TextServer,
    layout: &ai_game_core::text::DisplayLayout,
    size: f32,
    dpi: f32,
    generation: u64,
    align: Align,
) -> Result<TextRun, String> {
    if let Some(shaped) = &layout.shaped {
        if shaped.size != size
            || cache
                .fonts()
                .is_none_or(|f| f.identity() != shaped.font_set)
        {
            return Err("TEXT_FONT_SET_STALE".into());
        }
        let mut glyphs = Vec::with_capacity(shaped.glyphs.len());
        for positioned in &shaped.glyphs {
            let line = positioned.line as usize;
            let width = shaped
                .widths
                .get(line)
                .copied()
                .ok_or("TEXT_SHAPING_GEOMETRY")?;
            let shift = match align {
                Align::Left => 0.,
                Align::Center => width / 2.,
                Align::Right => width,
            };
            let glyph = cache.get_index(&positioned.face, positioned.glyph, size, dpi)?;
            glyphs.push(PositionedGlyph {
                left: positioned.x - shift + glyph.offset[0],
                top: positioned.y + glyph.offset[1],
                glyph,
            });
        }
        return Ok(TextRun {
            glyphs,
            width: shaped.widths.iter().copied().fold(0., f32::max),
            height: shaped.line_height * shaped.widths.len() as f32,
            baseline: shaped.baseline,
        });
    }
    prepare_bounded(
        cache,
        &layout.text,
        size,
        dpi,
        generation,
        align,
        ai_game_core::text::DISPLAY_BYTES_LIMIT,
    )
}

fn prepare_bounded(
    cache: &mut TextServer,
    text: &str,
    size: f32,
    dpi: f32,
    generation: u64,
    align: Align,
    limit: usize,
) -> Result<TextRun, String> {
    if text.len() > limit {
        return Err("NATIVE_UI_TEXT_INVALID".into());
    }
    let scale = physical_scale(size, dpi)?;
    let face = font()?;
    // Preflight all codepoints before retaining a partially built frame. CRLF,
    // CR and LF are explicit line breaks, never a fallback glyph request.
    if text
        .chars()
        .any(|ch| ch != '\r' && ch != '\n' && face.glyph_id(ch).0 == 0)
    {
        return Err("NATIVE_UI_GLYPH_UNAVAILABLE".into());
    }
    let scaled = face.as_scaled(scale);
    let baseline = scaled.ascent() / dpi;
    let line_height = (scaled.height() + scaled.line_gap()) / dpi;
    if !baseline.is_finite() || !line_height.is_finite() || line_height <= 0. {
        return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
    }
    let mut result = TextRun {
        glyphs: Vec::new(),
        width: 0.,
        height: line_height,
        baseline,
    };
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    for (line_index, line) in normalized.split('\n').enumerate() {
        let start = result.glyphs.len();
        let mut x = 0.;
        let mut previous = None;
        for character in line.chars() {
            let id = face.glyph_id(character);
            if let Some(prior) = previous {
                x += scaled.kern(prior, id) / dpi;
            }
            let glyph = cache.get(character, size, dpi, generation)?;
            result.glyphs.push(PositionedGlyph {
                left: x + glyph.offset[0],
                top: baseline + line_index as f32 * line_height + glyph.offset[1],
                glyph: glyph.clone(),
            });
            x += glyph.advance;
            previous = Some(id);
        }
        let shift = match align {
            Align::Left => 0.,
            Align::Center => x / 2.,
            Align::Right => x,
        };
        for glyph in &mut result.glyphs[start..] {
            glyph.left -= shift;
        }
        result.width = result.width.max(x);
        result.height = (line_index + 1) as f32 * line_height;
    }
    if !result.width.is_finite()
        || !result.height.is_finite()
        || result
            .glyphs
            .iter()
            .any(|g| !g.left.is_finite() || !g.top.is_finite())
    {
        return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
    }
    Ok(result)
}
