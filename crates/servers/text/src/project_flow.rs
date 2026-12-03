//! Project-font layout. The UI supplies the box; Text owns shaping and source clusters.
use crate::project::Fonts;
use ai_game_core::{
    text::{DisplayLayout, Flow, LayoutVersion, Measurement, MissingGlyph, Overflow, Wrap},
    text_project::Shaped,
};
use std::{ops::Range, sync::Arc};
use unicode_segmentation::UnicodeSegmentation;

impl Measurement for Fonts {
    fn layout(
        &self,
        text: &str,
        flow: Flow,
        size: f32,
        width: f64,
        height: Option<f64>,
        policy: MissingGlyph,
    ) -> Result<(DisplayLayout, f64), String> {
        if text.len() > 65536
            || !flow.valid()
            || !(8.0..=96.0).contains(&size)
            || !width.is_finite()
            || width < 0.
            || height.is_some_and(|h| !h.is_finite() || h < 0.)
        {
            return Err("NATIVE_UI_TEXT_INVALID".into());
        }
        self.missing(text, policy)?;
        let line_height = self.line_height * size;
        let baseline = self.ascent * size;
        let limit = height.map_or(flow.max_lines as usize, |h| {
            ((h / line_height as f64).floor() as usize).min(flow.max_lines as usize)
        });
        if text.is_empty() || limit == 0 || width == 0. {
            return Ok((
                DisplayLayout {
                    version: LayoutVersion::V2,
                    text: String::new(),
                    lines: 0,
                    truncated: !text.is_empty(),
                    shaped: Some(Arc::new(Shaped {
                        font_set: self.identity.clone(),
                        glyphs: Vec::new(),
                        clusters: Vec::new(),
                        widths: Vec::new(),
                        baseline,
                        line_height,
                        size,
                    })),
                },
                0.,
            ));
        }
        let mut ranges = Vec::<Range<usize>>::new();
        let mut start = 0;
        let mut chars = text.char_indices().peekable();
        while let Some((i, c)) = chars.next() {
            if matches!(c, '\r' | '\n') {
                ranges.push(start..i);
                start = i + c.len_utf8();
                if c == '\r' && chars.peek().is_some_and(|(_, c)| *c == '\n') {
                    start = chars.next().unwrap().0 + 1;
                }
            }
        }
        ranges.push(start..text.len());
        let mut lines = Vec::<Range<usize>>::new();
        let mut truncated = false;
        'paragraphs: for paragraph in ranges {
            if lines.len() >= limit {
                truncated = true;
                break;
            }
            if flow.wrap == Wrap::None || paragraph.is_empty() {
                lines.push(paragraph);
                continue;
            }
            // One paragraph pass supplies safe cluster boundaries. Each final line is
            // reshaped with its own context; never break a ligature or combining cluster.
            let shaped = self.line(text, paragraph.clone(), false, size, policy)?;
            let mut clusters = shaped.clusters;
            clusters.sort_by_key(|c| c.source.start);
            clusters.dedup_by(|a, b| a.source == b.source);
            let words = text[paragraph.clone()]
                .split_word_bound_indices()
                .map(|(i, s)| paragraph.start + i + s.len())
                .collect::<std::collections::HashSet<_>>();
            let mut i = 0;
            while i < clusters.len() {
                if lines.len() >= limit {
                    truncated = true;
                    break 'paragraphs;
                }
                let first = i;
                let mut advance = 0.;
                let mut word = None;
                while i < clusters.len() {
                    let next = advance + clusters[i].right - clusters[i].left;
                    if i > first && next as f64 > width {
                        break;
                    }
                    advance = next;
                    i += 1;
                    if words.contains(&clusters[i - 1].source.end) {
                        word = Some(i);
                    }
                }
                if i < clusters.len() && flow.wrap == Wrap::Word {
                    if let Some(w) = word.filter(|w| *w > first) {
                        i = w;
                    }
                }
                // Contextual joining/kerning can change the selected line's width.
                // Recheck the actual shaped line without splitting a source cluster.
                if i > first + 1
                    && self
                        .line(
                            text,
                            clusters[first].source.start..clusters[i - 1].source.end,
                            false,
                            size,
                            policy,
                        )?
                        .width as f64
                        > width
                {
                    let (mut low, mut high) = (first + 1, i);
                    while low < high {
                        let mid = (low + high + 1) / 2;
                        let candidate = self.line(
                            text,
                            clusters[first].source.start..clusters[mid - 1].source.end,
                            false,
                            size,
                            policy,
                        )?;
                        if candidate.width as f64 <= width {
                            low = mid
                        } else {
                            high = mid - 1
                        }
                    }
                    i = low;
                }
                let soft = i < clusters.len();
                let begin = clusters[first].source.start;
                let mut end = clusters[i - 1].source.end;
                if soft && flow.wrap == Wrap::Word {
                    end = begin + text[begin..end].trim_end().len();
                }
                lines.push(begin..end);
                if soft && flow.wrap == Wrap::Word {
                    while i < clusters.len()
                        && text[clusters[i].source.clone()]
                            .chars()
                            .all(char::is_whitespace)
                    {
                        i += 1;
                    }
                }
            }
            if clusters.is_empty() {
                lines.push(paragraph);
            }
        }
        let mut result = Shaped {
            font_set: self.identity.clone(),
            glyphs: Vec::new(),
            clusters: Vec::new(),
            widths: Vec::new(),
            baseline,
            line_height,
            size,
        };
        let mut display = Vec::new();
        let vertical = truncated;
        for (index, range) in lines.iter().enumerate() {
            let mut range = range.clone();
            let mut line = self.line(text, range.clone(), false, size, policy)?;
            let over = line.width as f64 > width;
            truncated |= over;
            let ellipsis = flow.overflow == Overflow::Ellipsis
                && (over || (vertical && index + 1 == lines.len()));
            if ellipsis {
                let mut ends = line
                    .clusters
                    .iter()
                    .map(|c| c.source.end)
                    .collect::<Vec<_>>();
                ends.push(range.start);
                ends.sort_unstable();
                ends.dedup();
                // Binary search retained original clusters, then shape once for the result.
                let (mut low, mut high) = (0, ends.len());
                while low < high {
                    let mid = (low + high) / 2;
                    let cut = range.start + text[range.start..ends[mid]].trim_end().len();
                    let candidate = self.line(text, range.start..cut, true, size, policy)?;
                    if candidate.width as f64 <= width {
                        low = mid + 1
                    } else {
                        high = mid
                    }
                }
                range.end = range.start
                    + text[range.start..ends[low.saturating_sub(1)]]
                        .trim_end()
                        .len();
                line = self.line(text, range.clone(), true, size, policy)?;
                truncated = true;
                if line.width as f64 > width {
                    line = self.line(text, range.start..range.start, false, size, policy)?;
                }
            }
            for glyph in &mut line.glyphs {
                glyph.line = index as u16;
                glyph.y += baseline + index as f32 * line_height;
            }
            for cluster in &mut line.clusters {
                cluster.line = index as u16;
            }
            result.widths.push(line.width);
            result.glyphs.extend(line.glyphs);
            result.clusters.extend(line.clusters);
            display.push(line.display);
            if result.glyphs.len() > 65536 {
                return Err("TEXT_SHAPING_CAPACITY".into());
            }
        }
        let height = result.widths.len() as f64 * line_height as f64;
        Ok((
            DisplayLayout {
                version: LayoutVersion::V2,
                text: display.join("\n"),
                lines: result.widths.len() as u16,
                truncated,
                shaped: Some(Arc::new(result)),
            },
            height,
        ))
    }
}
