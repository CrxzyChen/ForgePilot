//! Bidi visual runs, script/fallback itemization and logical cluster mapping.
use crate::project::{Direction, Fonts, format_control};
use ai_game_core::{
    text::MissingGlyph,
    text_project::{Cluster, Positioned},
};
use std::ops::Range;
use unicode_segmentation::UnicodeSegmentation;
pub(crate) struct Line {
    pub glyphs: Vec<Positioned>,
    pub clusters: Vec<Cluster>,
    pub width: f32,
    pub display: String,
}
struct Unit {
    display: Range<usize>,
    source: Range<usize>,
    face: usize,
    script: harfrust::Script,
    synthetic: bool,
}
impl Fonts {
    pub(crate) fn line(
        &self,
        text: &str,
        range: Range<usize>,
        ellipsis: bool,
        size: f32,
        policy: MissingGlyph,
    ) -> Result<Line, String> {
        let mut display = String::new();
        let mut units = Vec::<Unit>::new();
        for (offset, cluster) in text[range.clone()].grapheme_indices(true) {
            let chosen = self.order.iter().copied().find(|i| {
                cluster
                    .chars()
                    .all(|c| format_control(c) || self.faces[*i].supports(c))
            });
            let (face, resolved) = if let Some(i) = chosen {
                (i, cluster.to_owned())
            } else {
                if policy == MissingGlyph::Reject {
                    return Err("NATIVE_UI_GLYPH_UNAVAILABLE".into());
                }
                let i = self
                    .order
                    .iter()
                    .copied()
                    .find(|i| self.faces[*i].supports('\u{fffd}'))
                    .ok_or("NATIVE_UI_REPLACEMENT_UNAVAILABLE")?;
                (i, "\u{fffd}".to_owned())
            };
            let script = cluster
                .chars()
                .map(|c| harfrust::unicode::script(c as u32))
                .find(|s| {
                    !matches!(
                        *s,
                        harfrust::Script::COMMON
                            | harfrust::Script::INHERITED
                            | harfrust::Script::UNKNOWN
                    )
                })
                .unwrap_or(harfrust::Script::COMMON);
            let start = display.len();
            display.push_str(&resolved);
            units.push(Unit {
                display: start..display.len(),
                source: range.start + offset..range.start + offset + cluster.len(),
                face,
                script,
                synthetic: false,
            });
        }
        if ellipsis {
            let face = self
                .order
                .iter()
                .copied()
                .find(|i| self.faces[*i].supports('…'))
                .ok_or("NATIVE_UI_GLYPH_UNAVAILABLE")?;
            let start = display.len();
            display.push('…');
            units.push(Unit {
                display: start..display.len(),
                source: range.end..range.end,
                face,
                script: harfrust::Script::COMMON,
                synthetic: true,
            });
        }
        // Common/inherited punctuation follows a neighboring strong script.
        let mut prior = units
            .iter()
            .find(|u| u.script != harfrust::Script::COMMON)
            .map_or(harfrust::Script::LATIN, |u| u.script);
        for u in &mut units {
            if u.script == harfrust::Script::COMMON {
                u.script = prior;
            } else {
                prior = u.script;
            }
        }
        // Wrapping must retain the paragraph base direction, even when a line
        // starts with digits or punctuation after its strong RTL prefix.
        let level = match self.specification.direction {
            Direction::Auto => {
                let start = text[..range.start].rfind(['\r', '\n']).map_or(0, |i| i + 1);
                let end = text[range.start..]
                    .find(['\r', '\n'])
                    .map_or(text.len(), |i| range.start + i);
                text[start..end]
                    .chars()
                    .find_map(|c| match unicode_bidi::bidi_class(c) {
                        unicode_bidi::BidiClass::L => Some(unicode_bidi::Level::ltr()),
                        unicode_bidi::BidiClass::R | unicode_bidi::BidiClass::AL => {
                            Some(unicode_bidi::Level::rtl())
                        }
                        _ => None,
                    })
            }
            Direction::Ltr => Some(unicode_bidi::Level::ltr()),
            Direction::Rtl => Some(unicode_bidi::Level::rtl()),
        };
        let bidi = unicode_bidi::BidiInfo::new(&display, level);
        let mut result = Line {
            glyphs: Vec::new(),
            clusters: Vec::new(),
            width: 0.,
            display: display.clone(),
        };
        let Some(paragraph) = bidi.paragraphs.first() else {
            return Ok(result);
        };
        let (levels, runs) = bidi.visual_runs(paragraph, paragraph.range.clone());
        for run in runs {
            let rtl = levels[run.start].is_rtl();
            let selected = units.partition_point(|u| u.display.start < run.start)
                ..units.partition_point(|u| u.display.start < run.end);
            let mut groups = Vec::<Range<usize>>::new();
            for i in selected {
                if let Some(g) = groups.last_mut() {
                    let p = &units[g.start];
                    if g.end == i && p.face == units[i].face && p.script == units[i].script {
                        g.end += 1;
                        continue;
                    }
                }
                groups.push(i..i + 1);
            }
            if rtl {
                groups.reverse();
            }
            for group in groups {
                let first = &units[group.start];
                let last = &units[group.end - 1];
                let slice = first.display.start..last.display.end;
                let face = &self.faces[first.face];
                let mut buffer = harfrust::Buffer::new();
                buffer.push_str(&display[slice.clone()]);
                buffer.set_pre_context(&display[..slice.start]);
                buffer.set_post_context(&display[slice.end..]);
                buffer.set_direction(if rtl {
                    harfrust::Direction::RightToLeft
                } else {
                    harfrust::Direction::LeftToRight
                });
                buffer.set_script(Some(first.script));
                buffer.set_language(Some(self.language.clone()));
                let plan = face.plan(rtl, first.script, &self.language, &self.features);
                harfrust::shape(
                    &harfrust::ShaperFont::new(&face.font),
                    &mut buffer,
                    harfrust::ShapeOptions::new()
                        .features(&self.features)
                        .plan(Some(&plan)),
                )
                .map_err(|_| "TEXT_SHAPING_FAILED")?;
                let scale = size / f32::from(face.font.units_per_em());
                let mut boundaries = buffer
                    .glyph_infos()
                    .iter()
                    .map(|i| i.cluster as usize)
                    .collect::<Vec<_>>();
                boundaries.push(slice.len());
                boundaries.sort_unstable();
                boundaries.dedup();
                for (info, position) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
                    if result.glyphs.len() >= 65536 {
                        return Err("TEXT_SHAPING_CAPACITY".into());
                    }
                    let c = info.cluster as usize;
                    let end = *boundaries
                        .get(boundaries.partition_point(|b| *b <= c))
                        .ok_or("TEXT_SHAPING_CLUSTER")?;
                    let group_units = &units[group.clone()];
                    let members = &group_units[group_units
                        .partition_point(|u| u.display.start < slice.start + c)
                        ..group_units.partition_point(|u| u.display.start < slice.start + end)];
                    let source = members.first().ok_or("TEXT_SHAPING_CLUSTER")?.source.start
                        ..members.last().unwrap().source.end;
                    let advance = position.x_advance as f32 * scale;
                    if !advance.is_finite() || advance < 0. {
                        return Err("TEXT_SHAPING_GEOMETRY".into());
                    }
                    result.glyphs.push(Positioned {
                        line: 0,
                        face: face.identity.clone(),
                        glyph: u16::try_from(info.glyph_id).map_err(|_| "TEXT_GLYPH_INDEX")?,
                        cluster: source.clone(),
                        x: result.width + position.x_offset as f32 * scale,
                        y: -(position.y_offset as f32) * scale,
                        advance,
                        rtl,
                    });
                    if let Some(cluster) = result
                        .clusters
                        .last_mut()
                        .filter(|v| v.source == source && v.rtl == rtl)
                    {
                        cluster.right += advance;
                    } else {
                        result.clusters.push(Cluster {
                            source,
                            line: 0,
                            left: result.width,
                            right: result.width + advance,
                            rtl,
                            synthetic: members.iter().all(|u| u.synthetic),
                        });
                    }
                    result.width += advance;
                }
            }
        }
        if !result.width.is_finite() {
            return Err("TEXT_SHAPING_GEOMETRY".into());
        }
        Ok(result)
    }
}
