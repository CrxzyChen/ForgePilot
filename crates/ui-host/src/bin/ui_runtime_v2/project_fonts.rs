//! Cold font payload admission and disposable Text composition for authoring.
//! No filesystem, World, Platform or GPU ownership lives in this process.
use ai_game_text::{
    TextServer,
    project::{Fonts, Specification},
};
use ai_game_ui::{
    document_v2::{Align, ResolvedNode},
    text::{Flow, FlowVersion, Measurement, MissingGlyph, Overflow, Wrap},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{cell::RefCell, collections::BTreeSet, sync::Arc};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Begin {
    pub op: String,
    pub version: String,
    pub fonts: Specification,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Chunk {
    pub op: String,
    pub id: String,
    pub offset: usize,
    pub hex: String,
}
pub(super) struct Pending {
    spec: Specification,
    bytes: Vec<Vec<u8>>,
}
impl Pending {
    pub fn new(begin: Begin) -> Result<Self, String> {
        if begin.op != "project_fonts" || begin.version != "native-ui-project-fonts/1" {
            return Err("NATIVE_UI_PROJECT_FONTS".into());
        }
        begin.fonts.validate()?;
        let bytes = begin.fonts.fonts.iter().map(|_| Vec::new()).collect();
        Ok(Self {
            spec: begin.fonts,
            bytes,
        })
    }
    pub fn append(&mut self, chunk: Chunk) -> Result<(), String> {
        let index = self
            .spec
            .fonts
            .iter()
            .position(|f| f.id == chunk.id)
            .ok_or("NATIVE_UI_FONT_CHUNK")?;
        let target = &mut self.bytes[index];
        let n = chunk.hex.len();
        if chunk.op != "project_font_chunk"
            || n == 0
            || n > 256 * 1024 * 2
            || n % 2 != 0
            || chunk.offset != target.len()
            || n / 2 > self.spec.fonts[index].bytes - target.len()
            || !chunk
                .hex
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("NATIVE_UI_FONT_CHUNK".into());
        }
        for bytes in chunk.hex.as_bytes().chunks_exact(2) {
            let digit = |b: u8| if b <= b'9' { b - b'0' } else { b - b'a' + 10 };
            target.push(digit(bytes[0]) * 16 + digit(bytes[1]));
        }
        Ok(())
    }
    pub fn finish(self) -> Result<Arc<Fonts>, String> {
        Fonts::load(
            self.spec,
            self.bytes.into_iter().map(Arc::from).collect(),
            || false,
        )
    }
}
pub(super) struct Project {
    pub fonts: Arc<Fonts>,
    cache: RefCell<TextServer>,
    missing: MissingGlyph,
}
impl Project {
    pub fn new(fonts: Arc<Fonts>, missing: MissingGlyph) -> Self {
        Self {
            cache: RefCell::new(TextServer::with_fonts(Arc::clone(&fonts), false)),
            fonts,
            missing,
        }
    }
    /// Only changed retained members are rasterized. Every payload is complete,
    /// so consumers never request glyphs while acknowledging this publication.
    pub fn raster(&self, nodes: &[ResolvedNode], reply: &Value) -> Result<Value, String> {
        let selected = reply
            .get("nodes")
            .or_else(|| reply.get("delta")?.get("updates"))
            .and_then(Value::as_array)
            .ok_or("NATIVE_UI_PROJECT_RASTER")?
            .iter()
            .filter_map(|n| n["id"].as_str())
            .collect::<BTreeSet<_>>();
        let mut cache = self.cache.borrow_mut();
        let mut seen = BTreeSet::new();
        let mut glyphs = Vec::new();
        let mut runs = Vec::new();
        let mut alpha_bytes = 0usize;
        let mut positions = 0usize;
        for node in nodes.iter().filter(|n| selected.contains(n.id.as_str())) {
            let Some(style) = &node.text_style else {
                continue;
            };
            let align = match style.align {
                Align::Left => ai_game_text::run::Align::Left,
                Align::Center => ai_game_text::run::Align::Center,
                Align::Right => ai_game_text::run::Align::Right,
            };
            let padding = node.style.as_ref().map_or([0.; 4], |s| s.padding);
            let layout;
            let display = if let Some(display) = &node.text_layout {
                display
            } else {
                layout = self
                    .fonts
                    .layout(
                        &node.text,
                        Flow {
                            version: FlowVersion::V1,
                            wrap: Wrap::None,
                            overflow: Overflow::Clip,
                            max_lines: 256,
                        },
                        style.size as f32,
                        (node.bounds.width - padding[1] - padding[3]).max(0.),
                        None,
                        self.missing,
                    )?
                    .0;
                &layout
            };
            let run = ai_game_text::run::prepare_layout(
                &mut cache,
                display,
                style.size as f32,
                2.,
                0,
                align,
            )?;
            positions += run.glyphs.len();
            if positions > 65536 {
                return Err("NATIVE_UI_PROJECT_RASTER_CAPACITY".into());
            }
            let mut placed = Vec::new();
            for position in &run.glyphs {
                let g = &position.glyph;
                if g.width == 0 || g.height == 0 {
                    continue;
                }
                if seen.insert(g.texture_key.clone()) {
                    alpha_bytes += g.alpha.len();
                    if alpha_bytes > 2 * 1024 * 1024 || seen.len() > 2048 {
                        return Err("NATIVE_UI_PROJECT_RASTER_CAPACITY".into());
                    }
                    use std::fmt::Write;
                    let mut hex = String::with_capacity(g.alpha.len() * 2);
                    for byte in &g.alpha {
                        write!(hex, "{byte:02x}").unwrap();
                    }
                    glyphs.push(
                        json!({"key":g.texture_key,"width":g.width,"height":g.height,"alpha":hex}),
                    );
                }
                placed.push(json!({"key":g.texture_key,"x":position.left,"y":position.top}));
            }
            runs.push(json!({"node":node.id,"width":run.width,"height":run.height,"baseline":run.baseline,"glyphs":placed}));
        }
        Ok(
            json!({"version":"native-ui-project-raster/1","fontIdentity":self.fonts.identity(),"scale":2,"glyphs":glyphs,"runs":runs}),
        )
    }
}
