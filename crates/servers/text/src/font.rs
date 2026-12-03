//! Immutable Text Server font and deterministic metrics; no OS, GPU or file I/O.
use ab_glyph::{Font, FontRef, VariableFont};
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

pub const FONT_ID: &str = "font:noto-sans-sc";

/// Return whether the existing bundled-default fallback was selected.
/// Availability is decided here; callers retain their original diagnostic/error mapping.
pub fn resolve_face(face: &str, reject_missing: bool) -> Result<bool, String> {
    if face == FONT_ID {
        Ok(false)
    } else if reject_missing {
        Err("NATIVE_UI_FONT_UNAVAILABLE".into())
    } else {
        Ok(true)
    }
}

pub const FONT_SHA256: &str = "b8d7a285f42eaba2878dc9555a25b8fea229635824a002afd834f5ffc2baecb1";
pub const FONT_BYTES: usize = 17_834_600;
pub fn validate() -> Result<(), String> {
    font().map(|_| ())
}

pub(crate) fn font() -> Result<&'static FontRef<'static>, String> {
    static FONT: OnceLock<Result<FontRef<'static>, String>> = OnceLock::new();
    FONT.get_or_init(|| {
        let bytes = include_bytes!("../../../../third-party/ai-game-sans-sc/AIGameSansSC.ttf");
        if bytes.len() != FONT_BYTES || format!("{:x}", Sha256::digest(bytes)) != FONT_SHA256 {
            return Err("NATIVE_UI_FONT_CHANGED".into());
        }
        let mut face = FontRef::try_from_slice(bytes).map_err(|_| "NATIVE_UI_FONT_INVALID")?;
        if !face.set_variation(b"wght", 400.0) {
            return Err("NATIVE_UI_FONT_WEIGHT".into());
        }
        Ok(face)
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// Keep authored text intact; only this host-derived paint string substitutes.
/// Missing codepoints are deduplicated in source order and bounded per node.
pub fn resolve_text(
    text: &str,
    policy: ai_game_core::text::MissingGlyph,
) -> Result<(std::borrow::Cow<'_, str>, Vec<u32>), String> {
    use ai_game_core::text::MissingGlyph;
    let face = font()?;
    let mut display: Option<String> = None;
    let mut missing = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for (offset, character) in text.char_indices() {
        let supported = character == '\r' || character == '\n' || face.glyph_id(character).0 != 0;
        if !supported {
            if policy == MissingGlyph::Reject {
                return Err("NATIVE_UI_GLYPH_UNAVAILABLE".into());
            }
            if face.glyph_id('\u{fffd}').0 == 0 {
                return Err("NATIVE_UI_REPLACEMENT_UNAVAILABLE".into());
            }
            if seen.insert(character as u32) {
                if seen.len() > 256 {
                    return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
                }
                missing.push(character as u32);
            }
            display
                .get_or_insert_with(|| text[..offset].to_owned())
                .push('\u{fffd}');
        } else if let Some(display) = display.as_mut() {
            display.push(character);
        }
    }
    Ok((
        display
            .map(std::borrow::Cow::Owned)
            .unwrap_or(std::borrow::Cow::Borrowed(text)),
        missing,
    ))
}

pub fn physical_scale(size: f32, dpi: f32) -> Result<f32, String> {
    if !size.is_finite() || !(8. ..=96.).contains(&size) || !dpi.is_finite() || dpi <= 0. {
        return Err("NATIVE_UI_GLYPH_SCALE".into());
    }
    let face = font()?;
    let scale = size * dpi * face.height_unscaled()
        / face.units_per_em().ok_or("NATIVE_UI_FONT_INVALID")?;
    if !scale.is_finite() || scale <= 0. {
        return Err("NATIVE_UI_GLYPH_SCALE".into());
    }
    Ok(scale)
}
