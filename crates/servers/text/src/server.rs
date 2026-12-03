//! Text Server owned alpha glyph payloads, shared by builtin compatibility and
//! project-font glyph-index requests. No OS fallback or device-owned CPU state.
use crate::font::{FONT_SHA256, font, physical_scale};
use ab_glyph::{Font, ScaleFont, point};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

pub const ENTRY_LIMIT: usize = 2048;
pub const PAYLOAD_LIMIT: usize = 32 * 1024 * 1024;
const MAX_COUNTER: u64 = 9_007_199_254_740_991;

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
struct Key {
    font: [u8; 32],
    glyph: u16,
    size: u32,
    dpi: u32,
    generation: u64,
}

pub use ai_game_core::text::Glyph;
pub type GlyphLease = Arc<Glyph>;
struct Entry {
    glyph: GlyphLease,
    touch: u64,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub accepted_requests: u64,
    pub hits: u64,
    pub rasterizations: u64,
    pub evictions: u64,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Residency {
    pub entries: usize,
    pub payload_bytes: usize,
    pub leased_entries: usize,
}
pub struct TextServer {
    fonts: Option<Arc<crate::project::Fonts>>,
    entries: HashMap<Key, Entry>,
    lru: BTreeMap<u64, Key>,
    payload: usize,
    clock: u64,
    work: Option<Work>,
    entry_limit: usize,
    payload_limit: usize,
    closed: bool,
}
impl TextServer {
    pub fn new(observe: bool) -> Result<Self, String> {
        font()?;
        Ok(Self::with_limits(observe, ENTRY_LIMIT, PAYLOAD_LIMIT))
    }
    fn with_limits(observe: bool, entry_limit: usize, payload_limit: usize) -> Self {
        Self {
            fonts: None,
            entries: HashMap::new(),
            lru: BTreeMap::new(),
            payload: 0,
            clock: 0,
            work: observe.then(Work::default),
            entry_limit,
            payload_limit,
            closed: false,
        }
    }
    pub fn with_fonts(fonts: Arc<crate::project::Fonts>, observe: bool) -> Self {
        let mut server = Self::with_limits(observe, ENTRY_LIMIT, PAYLOAD_LIMIT);
        server.fonts = Some(fonts);
        server
    }
    pub fn fonts(&self) -> Option<&Arc<crate::project::Fonts>> {
        self.fonts.as_ref()
    }
    pub fn get_index(
        &mut self,
        identity: &str,
        glyph: u16,
        size: f32,
        dpi: f32,
    ) -> Result<GlyphLease, String> {
        if self.closed {
            return Err("NATIVE_UI_GLYPH_CACHE_CLOSED".into());
        }
        let fonts = self.fonts.clone().ok_or("TEXT_FONT_SET_STALE")?;
        let face = fonts.face(identity)?;
        let raster = face.raster()?;
        if !(8.0..=96.0).contains(&size) || !dpi.is_finite() || dpi <= 0. {
            return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
        }
        let scale = size * dpi * raster.height_unscaled()
            / raster.units_per_em().ok_or("TEXT_FONT_INVALID")?;
        let key = Key {
            font: face.key,
            glyph,
            size: size.to_bits(),
            dpi: dpi.to_bits(),
            generation: 0,
        };
        self.raster(&raster, ab_glyph::GlyphId(glyph), scale, dpi, key, identity)
    }
    pub fn work(&self) -> Option<Work> {
        self.work
    }
    pub fn residency(&self) -> Residency {
        Residency {
            entries: self.entries.len(),
            payload_bytes: self.payload,
            leased_entries: self
                .entries
                .values()
                .filter(|e| Arc::strong_count(&e.glyph) > 1)
                .count(),
        }
    }
    pub fn close(&mut self) -> Result<(), String> {
        // The frame owner releases leases before close; never claim that live
        // frame payloads were freed merely by removing their cache entries.
        if self
            .entries
            .values()
            .any(|e| Arc::strong_count(&e.glyph) > 1)
        {
            return Err("NATIVE_UI_GLYPH_LEASES_ACTIVE".into());
        }
        self.entries.clear();
        self.lru.clear();
        self.payload = 0;
        self.fonts = None;
        self.closed = true;
        Ok(())
    }
    pub fn get(
        &mut self,
        character: char,
        size: f32,
        dpi: f32,
        generation: u64,
    ) -> Result<GlyphLease, String> {
        if self.closed {
            return Err("NATIVE_UI_GLYPH_CACHE_CLOSED".into());
        }
        let scale = physical_scale(size, dpi)?;
        let face = font()?;
        let id = face.glyph_id(character);
        if id.0 == 0 {
            return Err("NATIVE_UI_GLYPH_UNAVAILABLE".into());
        }
        let key = Key {
            font: [0; 32],
            glyph: id.0,
            size: size.to_bits(),
            dpi: dpi.to_bits(),
            generation,
        };
        self.raster(face, id, scale, dpi, key, FONT_SHA256)
    }
    fn raster(
        &mut self,
        face: &impl Font,
        id: ab_glyph::GlyphId,
        scale: f32,
        dpi: f32,
        key: Key,
        identity: &str,
    ) -> Result<GlyphLease, String> {
        let next = increment(self.clock, 1)?;
        if let Some(entry) = self.entries.get(&key) {
            let work = self.next_work(true, false, 0)?;
            let lease = Arc::clone(&entry.glyph);
            self.lru.remove(&entry.touch);
            self.lru.insert(next, key);
            self.entries.get_mut(&key).unwrap().touch = next;
            self.clock = next;
            self.work = work;
            return Ok(lease);
        }
        let advance = face.as_scaled(scale).h_advance(id) / dpi;
        if !advance.is_finite() {
            return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
        }
        let outline = face.outline_glyph(id.with_scale_and_position(scale, point(0., 0.)));
        let (offset, width, height) = if let Some(ref outlined) = outline {
            let bounds = outlined.px_bounds();
            let values = [bounds.min.x, bounds.min.y, bounds.width(), bounds.height()];
            if values.iter().any(|n| !n.is_finite())
                || values[2] < 0.
                || values[3] < 0.
                || values[2] > u32::MAX as f32
                || values[3] > u32::MAX as f32
            {
                return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
            }
            (
                [bounds.min.x / dpi, bounds.min.y / dpi],
                values[2] as u32,
                values[3] as u32,
            )
        } else {
            ([0., 0.], 0, 0)
        };
        if offset.iter().any(|value| !value.is_finite()) {
            return Err("NATIVE_UI_GLYPH_GEOMETRY".into());
        }
        let payload = (width as usize)
            .checked_mul(height as usize)
            .ok_or("NATIVE_UI_GLYPH_CAPACITY")?;
        if payload > self.payload_limit {
            return Err("NATIVE_UI_GLYPH_CAPACITY".into());
        }
        // Plan enough oldest unleased victims before changing any cache state or
        // rasterizing. Pinned entries remain resident even if they are oldest.
        let mut victims = Vec::new();
        let mut retained = self.payload;
        for key in self.lru.values() {
            if self.entries.len() - victims.len() < self.entry_limit
                && retained + payload <= self.payload_limit
            {
                break;
            }
            let entry = &self.entries[key];
            if Arc::strong_count(&entry.glyph) == 1 {
                victims.push(*key);
                retained -= entry.glyph.alpha.len();
            }
        }
        if self.entries.len() - victims.len() >= self.entry_limit
            || retained + payload > self.payload_limit
        {
            return Err("NATIVE_UI_GLYPH_CAPACITY".into());
        }
        let work = self.next_work(false, outline.is_some(), victims.len() as u64)?;
        // Retire selected unleased payloads before allocating the new bitmap, so
        // old cache + in-flight alpha payload also stays inside the same budget.
        for key in victims {
            let removed = self.entries.remove(&key).unwrap();
            self.lru.remove(&removed.touch);
            self.payload -= removed.glyph.alpha.len();
        }
        let mut alpha = vec![0; payload].into_boxed_slice();
        if let Some(outlined) = outline {
            outlined.draw(|x, y, coverage| {
                alpha[y as usize * width as usize + x as usize] =
                    (coverage.clamp(0., 1.) * 255.).round() as u8;
            });
        }
        let glyph = Arc::new(Glyph {
            texture_key: format!(
                "ui2:glyph:{identity}:{}:{}:{}:{}",
                key.glyph, key.size, key.dpi, key.generation
            ),
            advance,
            offset,
            width,
            height,
            alpha,
        });
        self.payload += payload;
        self.clock = next;
        self.work = work;
        self.entries.insert(
            key,
            Entry {
                glyph: Arc::clone(&glyph),
                touch: next,
            },
        );
        self.lru.insert(next, key);
        Ok(glyph)
    }
    fn next_work(
        &self,
        hit: bool,
        rasterized: bool,
        evictions: u64,
    ) -> Result<Option<Work>, String> {
        self.work
            .map(|w| {
                Ok(Work {
                    accepted_requests: increment(w.accepted_requests, 1)?,
                    hits: increment(w.hits, u64::from(hit))?,
                    rasterizations: increment(w.rasterizations, u64::from(rasterized))?,
                    evictions: increment(w.evictions, evictions)?,
                })
            })
            .transpose()
    }
}
fn increment(value: u64, amount: u64) -> Result<u64, String> {
    value
        .checked_add(amount)
        .filter(|n| *n <= MAX_COUNTER)
        .ok_or_else(|| "NATIVE_UI_GLYPH_COUNTER_EXHAUSTED".into())
}

#[cfg(test)]
#[path = "server_tests.rs"]
mod tests;
