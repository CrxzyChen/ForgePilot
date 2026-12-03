//! Source-selected paragraph flow. Font metrics and breaks are native-owned;
//! hosts consume the derived display text and retain source text for semantics.
use crate::font as text_font;
use ab_glyph::{Font, GlyphId, ScaleFont};
use std::collections::BTreeSet;
use unicode_segmentation::UnicodeSegmentation;

pub use ai_game_core::text::*;

struct Cluster {
    start: usize,
    end: usize,
    last: GlyphId,
    word_end: bool,
    whitespace: bool,
}
struct Units {
    clusters: Vec<Cluster>,
    prefix: Vec<f32>,
    leading_kern: Vec<f32>,
}
impl Units {
    fn new<F: Font>(text: &str, font: &impl ScaleFont<F>) -> Result<Self, String> {
        let boundaries: BTreeSet<_> = text
            .split_word_bound_indices()
            .map(|(i, s)| i + s.len())
            .collect();
        let mut result = Self {
            clusters: Vec::new(),
            prefix: vec![0.],
            leading_kern: Vec::new(),
        };
        for (start, cluster) in text.grapheme_indices(true) {
            let mut advance = 0.;
            let mut prior = None;
            let first = font.glyph_id(cluster.chars().next().ok_or("NATIVE_UI_TEXT_METRICS")?);
            for ch in cluster.chars() {
                let glyph = font.glyph_id(ch);
                if let Some(old) = prior {
                    advance += font.kern(old, glyph);
                }
                advance += font.h_advance(glyph);
                prior = Some(glyph);
            }
            let leading = result
                .clusters
                .last()
                .map_or(0., |old| font.kern(old.last, first));
            let next = result.prefix.last().copied().unwrap_or(0.) + leading + advance;
            if !next.is_finite() || !advance.is_finite() {
                return Err("NATIVE_UI_TEXT_METRICS".into());
            }
            result.prefix.push(next);
            result.leading_kern.push(leading);
            let end = start + cluster.len();
            result.clusters.push(Cluster {
                start,
                end,
                last: prior.ok_or("NATIVE_UI_TEXT_METRICS")?,
                word_end: boundaries.contains(&end),
                whitespace: cluster.chars().all(char::is_whitespace),
            });
        }
        Ok(result)
    }
    fn width(&self, start: usize, end: usize) -> f32 {
        if start == end {
            0.
        } else {
            self.prefix[end] - self.prefix[start] - self.leading_kern[start]
        }
    }
    fn slice<'a>(&self, text: &'a str, start: usize, end: usize) -> &'a str {
        if start == end {
            ""
        } else {
            &text[self.clusters[start].start..self.clusters[end - 1].end]
        }
    }
}

/// # Errors
/// Rejects invalid geometry, source/derived capacity, font failures and unsupported glyphs.
pub fn prepare(
    text: &str,
    flow: Flow,
    size: f32,
    width: f64,
    height: f64,
    policy: MissingGlyph,
) -> Result<DisplayLayout, String> {
    prepare_measured(text, flow, size, width, Some(height), policy).map(|(display, _)| display)
}

/// Content height and display come from the same bounded line preparation.
pub fn measure_height(
    text: &str,
    flow: Flow,
    size: f32,
    width: f64,
    policy: MissingGlyph,
) -> Result<(DisplayLayout, f64), String> {
    prepare_measured(text, flow, size, width, None, policy)
}

fn prepare_measured(
    text: &str,
    flow: Flow,
    size: f32,
    width: f64,
    height: Option<f64>,
    policy: MissingGlyph,
) -> Result<(DisplayLayout, f64), String> {
    if text.len() > 65_536
        || !flow.valid()
        || !width.is_finite()
        || width < 0.
        || height.is_some_and(|h| !h.is_finite() || h < 0.)
    {
        return Err("NATIVE_UI_TEXT_FLOW_INVALID".into());
    }
    let scale = text_font::physical_scale(size, 1.)?;
    let font = text_font::font()?.as_scaled(scale);
    let line_height = font.height() + font.line_gap();
    if !line_height.is_finite() || line_height <= 0. {
        return Err("NATIVE_UI_TEXT_METRICS".into());
    }
    let (resolved, _) = text_font::resolve_text(text, policy)?;
    let normalized = resolved.replace("\r\n", "\n").replace('\r', "\n");
    let limit = height.map_or(f64::from(flow.max_lines), |h| {
        (h / f64::from(line_height))
            .floor()
            .min(f64::from(flow.max_lines))
    }) as usize;
    let mut result = DisplayLayout {
        version: LayoutVersion::V1,
        text: String::new(),
        lines: 0,
        truncated: false,
        shaped: None,
    };
    if normalized.is_empty() {
        return Ok((result, 0.));
    }
    if limit == 0 || width == 0. {
        result.truncated = true;
        return Ok((result, 0.));
    }
    let width = width as f32;
    let mut rows = Vec::new();
    let mut vertical = false;
    'paragraphs: for paragraph in normalized.split('\n') {
        if rows.len() == limit {
            vertical = true;
            break;
        }
        let units = Units::new(paragraph, &font)?;
        if flow.wrap == Wrap::None || units.clusters.is_empty() {
            rows.push(paragraph.to_owned());
            continue;
        }
        let mut start = 0;
        while start < units.clusters.len() {
            if rows.len() == limit {
                vertical = true;
                break 'paragraphs;
            }
            let mut end = start;
            let mut word_end = start;
            while end < units.clusters.len() {
                if units.width(start, end + 1) > width && end > start {
                    break;
                }
                end += 1;
                if units.clusters[end - 1].word_end {
                    word_end = end;
                }
                if units.width(start, end) > width {
                    break;
                } // One overwide grapheme still advances.
            }
            if end < units.clusters.len() && flow.wrap == Wrap::Word && word_end > start {
                end = word_end;
            }
            let soft = end < units.clusters.len();
            let row = units.slice(paragraph, start, end);
            rows.push(if soft && flow.wrap == Wrap::Word {
                row.trim_end().to_owned()
            } else {
                row.to_owned()
            });
            start = end;
            if soft && flow.wrap == Wrap::Word {
                while start < units.clusters.len() && units.clusters[start].whitespace {
                    start += 1;
                }
            }
        }
    }
    let count = rows.len();
    for (index, row) in rows.iter_mut().enumerate() {
        let units = Units::new(row, &font)?;
        let horizontal = units.width(0, units.clusters.len()) > width;
        let omitted = horizontal || (vertical && index + 1 == count);
        result.truncated |= omitted;
        if omitted && flow.overflow == Overflow::Ellipsis {
            let ellipsis = font.glyph_id('\u{2026}');
            if ellipsis.0 == 0 {
                return Err("NATIVE_UI_ELLIPSIS_UNAVAILABLE".into());
            }
            let advance = font.h_advance(ellipsis);
            if advance > width {
                row.clear();
                continue;
            }
            let mut end = units.clusters.len();
            while end > 0 {
                let last = &units.clusters[end - 1];
                if !last.whitespace
                    && units.width(0, end) + font.kern(last.last, ellipsis) + advance <= width
                {
                    break;
                }
                end -= 1;
            }
            *row = format!("{}\u{2026}", units.slice(row, 0, end));
        }
    }
    result.lines = u16::try_from(count).map_err(|_| "NATIVE_UI_TEXT_FLOW_CAPACITY")?;
    result.text = rows.join("\n");
    result.truncated |= vertical;
    if result.text.len() > DISPLAY_BYTES_LIMIT {
        return Err("NATIVE_UI_TEXT_FLOW_CAPACITY".into());
    }
    let height = f64::from(result.lines) * f64::from(line_height);
    Ok((result, height))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn choice(wrap: Wrap, overflow: Overflow, max_lines: u16) -> Flow {
        Flow {
            version: FlowVersion::V1,
            wrap,
            overflow,
            max_lines,
        }
    }
    fn width(text: &str) -> f64 {
        let face = text_font::font()
            .unwrap()
            .as_scaled(text_font::physical_scale(20., 1.).unwrap());
        let units = Units::new(text, &face).unwrap();
        f64::from(units.width(0, units.clusters.len()))
    }
    fn layout(text: &str, flow: Flow, w: f64, h: f64) -> DisplayLayout {
        prepare(text, flow, 20., w, h, MissingGlyph::Reject).unwrap()
    }
    #[test]
    fn word_and_grapheme_breaks_use_shared_font_metrics() {
        let word = layout(
            "Timber depot",
            choice(Wrap::Word, Overflow::Clip, 8),
            width("Timber "),
            500.,
        );
        assert_eq!(word.text, "Timber\ndepot");
        assert!(!word.truncated);
        let long = layout(
            "ABCDEFGH",
            choice(Wrap::Word, Overflow::Clip, 8),
            width("ABC") + 0.01,
            500.,
        );
        assert!(long.lines > 1);
        assert_eq!(long.text.replace('\n', ""), "ABCDEFGH");
        let text = "e\u{301}e\u{301}e\u{301}";
        let grapheme = layout(
            text,
            choice(Wrap::Grapheme, Overflow::Clip, 8),
            width("e\u{301}") + 0.01,
            500.,
        );
        assert_eq!(grapheme.text, "e\u{301}\ne\u{301}\ne\u{301}");
        let han = layout(
            "北岸木材货站",
            choice(Wrap::Word, Overflow::Clip, 8),
            width("北岸") + 0.01,
            500.,
        );
        assert_eq!(han.text, "北岸\n木材\n货站");
    }
    #[test]
    fn explicit_lines_empty_space_and_exact_width_are_bounded() {
        let flow = choice(Wrap::None, Overflow::Clip, 8);
        assert_eq!(layout("a\r\nb\rc", flow, 100., 500.).text, "a\nb\nc");
        assert_eq!(layout("", flow, 100., 500.).lines, 0);
        for (w, h) in [(0., 100.), (100., 0.), (100., 1.)] {
            let empty = layout("Visible", flow, w, h);
            assert_eq!(empty.lines, 0);
            assert!(empty.text.is_empty() && empty.truncated);
        }
        assert!(!layout("ABC", flow, width("ABC"), 500.).truncated);
        assert!(layout("ABC", flow, width("ABC") - 0.1, 500.).truncated);
        assert_eq!(layout("\n", flow, 100., 500.).lines, 2);
    }
    #[test]
    fn ellipsis_covers_horizontal_and_vertical_omission_without_splitting_clusters() {
        let flow = choice(Wrap::None, Overflow::Ellipsis, 2);
        let horizontal = layout("Timber depot", flow, width("Timber"), 500.);
        assert!(horizontal.truncated && horizontal.text.ends_with('…'));
        assert!(width(&horizontal.text) <= width("Timber"));
        let vertical = layout("Alpha\nBeta\nGamma", flow, 200., 500.);
        assert_eq!(vertical.text, "Alpha\nBeta…");
        assert!(vertical.truncated);
        let narrow = layout("A", flow, width("…") / 2., 500.);
        assert!(narrow.text.is_empty());
        assert_eq!(narrow.lines, 1);
        let clipped = layout(
            "Alpha\nBeta\nGamma",
            choice(Wrap::None, Overflow::Clip, 2),
            200.,
            500.,
        );
        assert_eq!(clipped.text, "Alpha\nBeta");
        assert!(clipped.truncated);
    }
    #[test]
    fn failure_and_replacement_preserve_source_and_capacity() {
        let flow = choice(Wrap::Word, Overflow::Ellipsis, 8);
        assert!(prepare("\u{10ffff}", flow, 20., 100., 100., MissingGlyph::Reject).is_err());
        assert_eq!(
            prepare(
                "\u{10ffff}",
                flow,
                20.,
                100.,
                100.,
                MissingGlyph::Replacement
            )
            .unwrap()
            .text,
            "\u{fffd}"
        );
        assert!(
            prepare(
                &"a".repeat(65537),
                flow,
                20.,
                100.,
                100.,
                MissingGlyph::Reject
            )
            .is_err()
        );
        for bad in [f64::NAN, -1., f64::INFINITY] {
            assert!(prepare("a", flow, 20., bad, 100., MissingGlyph::Reject).is_err());
        }
        assert!(
            prepare(
                "a",
                choice(Wrap::None, Overflow::Clip, 0),
                20.,
                100.,
                100.,
                MissingGlyph::Reject
            )
            .is_err()
        );
    }
}
