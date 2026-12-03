//! Player window owner for an independently admitted UI2 document. The existing
//! Player version admission still decides whether this delivery can be opened.

#[cfg(test)]
#[path = "styled_tests.rs"]
mod tests;
use crate::ui::projection::Fields;
use ai_game_rendering::data::ui_texture::Source;
use ai_game_rendering::draw_types::GpuPrimitive;
use ai_game_rendering::draw_types::GpuSprite;
use crate::projection::draw::RenderItem;
use crate::projection::draw::SpriteDraw;
use ai_game_text::TextServer;
use ai_game_text::font::resolve_text;
use ai_game_ui::{
    Rect,
    document_v2::{
        Align, Document, ImageFit, Kind, MissingGlyph, ResolvedNode,
        retained::{Delta, RetainedLayout},
    },
    interaction::{Input, Routed},
    session::StatePatch,
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path, sync::Arc};

const PAINT_LIMIT: usize = 65_536;
struct Paint {
    items: Vec<RenderItem>,
    background: bool,
    borders: std::ops::Range<usize>,
    text: std::ops::Range<usize>,
    colors: Option<ai_game_ui::document_v2::style::Colors>,
}
#[derive(Clone, PartialEq)]
struct StickVisual {
    zone: Arc<str>,
    knob: Arc<str>,
    axes: [f64; 2],
}
#[derive(Clone)]
pub struct PaintInput {
    nodes: Arc<Vec<ResolvedNode>>,
    pub view: ai_game_interaction::ui::View,
    viewport: [f64; 2],
    dpi: f32,
    focus: Option<String>,
    pressed: Option<String>,
    stick: Option<StickVisual>,
}
impl PaintInput {
    pub fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.nodes, &other.nodes)
            && self.viewport == other.viewport
            && self.focus == other.focus
            && self.pressed == other.pressed
            && self.stick == other.stick
            && self.dpi == other.dpi
    }
}

pub struct Painter {
    theme: ai_game_ui::document_v2::Theme,
    images: BTreeMap<String, Source>,
    text: TextServer,
    paint: BTreeMap<String, Paint>,
    built: u64,
    paint_items: usize,
    missing_glyph: MissingGlyph,
    previous: Option<PaintInput>,
    closed: bool,
}
pub struct Ui {
    stick_knobs: BTreeMap<Arc<str>, Arc<str>>,
    stick: Option<StickVisual>,
    fonts: Option<Arc<ai_game_text::project::Fonts>>,
    paint_owner: Painter,
    detached: bool,
    paint_report: Value,
    model: crate::ui::layout::Preparation<RetainedLayout>,
    source_sha: String,
    missing_glyph: MissingGlyph,
    diagnostics: Vec<Value>,
    closed: bool,
}
impl Ui {
    pub fn open<F: crate::ui::files::ImageFiles>(program: &Value, root: &Path, observe: bool) -> Result<Self, String> {
        let actions = serde_json::from_value(program["program"]["input_actions"].clone())
            .map_err(|_| "NATIVE_UI_BUNDLE_BINDING")?;
        let resources: Vec<Value> = serde_json::from_value(program["resources"].clone())
            .map_err(|_| "NATIVE_UI_IMAGE_RESOURCE")?;
        let admitted = crate::ui::bundle_v3::admit(
            &program["ui"],
            &actions,
            &program["program"]["registry"],
            &resources,
        )?;
        let fonts = crate::ui::bundle_v3::load_fonts::<F>(&admitted, root, ||false)?;
        let diagnostics = crate::ui::bundle_v3::font_diagnostics(&admitted,fonts.as_deref())?;
        let metrics=|face:&str,reject:bool| match &fonts {Some(f)=>f.metrics(face,reject),None=>ai_game_text::select_metrics(face,reject)};
        let decoded = crate::ui::bundle_v3::load_images::<F>(&admitted, root)?;
        let source = admitted
            .bundle()
            .documents
            .iter()
            .find(|s| s.id == admitted.bundle().entry)
            .ok_or("NATIVE_UI_BUNDLE_ENTRY")?;
        let document = Document::parse(source.text.as_bytes(), metrics)
            .map_err(|e| format!("NATIVE_UI_OPEN: {e:?}"))?;
        let images = admitted
            .bundle()
            .images
            .iter()
            .map(|image| {
                crate::ui::bundle_v3::raster_source(&admitted, &decoded, &image.id)
                    .map(|source| (image.id.clone(), source))
            })
            .collect::<Result<_, _>>()?;
        let mut result = Self {
            stick_knobs: document.button_image_children()
                .map(|(zone, knob)| (Arc::from(zone), Arc::from(knob))).collect(),
            stick: None,
            source_sha: source.sha256.clone(),
            model: crate::ui::layout::Preparation::with_layout(
                source.id.clone(),
                source
                    .bindings
                    .iter()
                    .map(|b| (b.node.clone(), b.action.clone()))
                    .collect(),
                source
                    .state_bindings
                    .iter()
                    .map(|b| (b.node.clone(), b.max_text_bytes))
                    .collect(),
                RetainedLayout::new(source.text.as_bytes(),Rect::new(0.,0.,1280.,720.).unwrap(),observe,metrics).map_err(|e|format!("NATIVE_UI_OPEN: {e:?}"))?,
            ),
            paint_owner: Painter {
                theme: document.theme(),
                images,
                text: match &fonts {Some(f)=>TextServer::with_fonts(Arc::clone(f),observe),None=>TextServer::new(observe)?},
                paint: BTreeMap::new(),
                built: 0,
                paint_items: 0,
                missing_glyph: document.font().missing_glyph,
                previous: None,
                closed: false,
            },
            fonts,
            detached: false,
            paint_report: Value::Null,
            missing_glyph: document.font().missing_glyph,
            diagnostics,
            closed: false,
        };
        let rows: Vec<((String, String), Fields)> =
            serde_json::from_value(program["state"].clone())
                .map_err(|_| "NATIVE_UI_STATE_INITIAL")?;
        let selected = rows
            .iter()
            .filter(|((id, _), _)| id == &result.model.input.document)
            .count();
        let rows: BTreeMap<_, _> = rows.into_iter().collect();
        if selected != result.model.state_limits.len()
            || rows
                .keys()
                .filter(|(id, _)| id == &result.model.input.document)
                .count()
                != selected
        {
            return Err("NATIVE_UI_STATE_INITIAL".into());
        }
        result.commit(&rows)?;
        Ok(result)
    }
    fn live(&self) -> Result<(), String> {
        if self.closed {
            Err("NATIVE_UI_CLOSED".into())
        } else {
            Ok(())
        }
    }
    /// Local presentation feedback only. It never alters document or hit geometry.
    pub fn set_stick_visual(&mut self, node: Option<(&str, [f64; 2])>) -> bool {
        let next = node.and_then(|(id, [x, y])| {
            if !x.is_finite() || !y.is_finite() || (x == 0. && y == 0.) {
                return None;
            }
            let (zone, knob) = self.stick_knobs.get_key_value(id)?;
            let length = x.hypot(y).max(1.);
            Some(StickVisual {zone: zone.clone(), knob: knob.clone(), axes: [x / length, y / length]})
        });
        let changed = self.stick != next;
        self.stick = next;
        changed
    }
    pub fn commit(&mut self, rows: &BTreeMap<(String, String), Fields>) -> Result<bool, String> {
        let _phase = crate::observation::scope("ui.validation-and-patches");
        self.live()?;
        let mut diagnostics = self.diagnostics.clone();
        let mut replacements = Vec::new();
        for ((document, node), fields) in rows {
            if document != &self.model.input.document {
                continue;
            }
            if !self
                .model
                .state_limits
                .get(node)
                .is_some_and(|limit| fields.text.len() <= *limit)
            {
                return Err("NATIVE_UI_STATE_PATCH".into());
            }
            let missing = match &self.fonts {Some(f)=>f.missing(&fields.text,self.missing_glyph)?,None=>resolve_text(&fields.text,self.missing_glyph)?.1};
            diagnostics.retain(|d| {
                !(d["document"] == self.model.input.document
                    && d["node"] == *node
                    && d["code"] == "UI_GLYPH_REPLACEMENT")
            });
            for codepoint in missing {
                replacements.push(json!({"document":self.model.input.document,"preparedView":self.model.prepared_version(),"visibleView":self.model.input.visible_version(),"code":"UI_GLYPH_REPLACEMENT","node":node,"codepoint":codepoint}));
                if replacements.len() > 256 {
                    return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
                }
            }
        }
        diagnostics.extend(replacements);
        if diagnostics.len() > 256 {
            return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
        }
        drop(_phase);
        let visual_changed = self.model.commit(rows)?;
        self.diagnostics = diagnostics;
        Ok(visual_changed)
    }
    pub fn resize(&mut self, physical: [u32; 2], scale: f64) -> Result<(), String> {
        self.live()?;
        self.model.resize(physical, scale)
    }
    pub fn input(&mut self, input: Input) -> Result<(Routed, Option<String>), String> {
        self.live()?;
        self.model.input(input)
    }
    pub fn wheel(&mut self, p: [f64; 2], d: f64, u: u8) -> Result<bool, String> {
        self.live()?;
        self.model.wheel(p, d, u)
    }
    pub fn accessibility(&self)->Option<ai_game_core::accessibility::Tree>{self.model.input.accessibility()}
    pub fn thumb_hit(&self, point: [f64; 2], action: Option<&str>) -> ai_game_interaction::thumb_controls::Hit<'_> {
        self.model.input.thumb_hit(point, action)
    }
    pub fn accessible_focus(&mut self,r:&ai_game_core::accessibility::Request)->Result<(),String>{self.model.input.accessible_focus(r)}
    pub fn target(&self, node: &str, session: &str) -> ai_game_runtime::input::UiTarget {
        self.model.input.target(node, session)
    }
    pub fn require_presentation(&mut self) {
        self.model.input.require_presentation();
    }
    pub fn presented(
        &mut self,
        view: &ai_game_interaction::ui::View,
    ) -> Result<bool, String> {
        self.model.input.presented(view)
    }
    pub fn paint_input(&mut self) -> Result<PaintInput, String> {
        self.live()?;
        let (nodes, view) = self.model.capture()?;
        Ok(PaintInput {
            nodes,
            view,
            viewport: self.model.viewport,
            dpi: self.model.dpi,
            focus: self.model.input.focused().map(str::to_owned),
            pressed: self.model.input.pressed().map(str::to_owned),
            stick: self.stick.clone(),
        })
    }
    pub fn detach_painter(&mut self) -> Result<Option<Painter>, String> {
        if self.detached {
            return Ok(None);
        }
        let empty = Painter {
            theme: self.paint_owner.theme,
            images: BTreeMap::new(),
            text: TextServer::new(false)?,
            paint: BTreeMap::new(),
            built: 0,
            paint_items: 0,
            missing_glyph: self.missing_glyph,
            previous: None,
            closed: false,
        };
        self.detached = true;
        Ok(Some(std::mem::replace(&mut self.paint_owner, empty)))
    }
    pub fn painted(&mut self, report: Value) {
        self.paint_report = report;
    }
    pub fn append(&mut self, items: &mut Vec<RenderItem>) -> Result<(), String> {
        if self.detached {
            return Err("NATIVE_UI_PAINT_OWNER_DETACHED".into());
        }
        let input = self.paint_input()?;
        self.paint_owner.append(input, items)
    }
    pub fn close(&mut self) -> Result<(), String> {
        self.live()?;
        self.model.close();
        self.fonts=None;
        self.diagnostics.clear();
        // External submitted frame items must release leases before close.
        // If not, close stays terminal; it must not report freed residency.
        self.closed = true;
        if self.detached {
            if self.paint_report["paintClosed"] == true {
                Ok(())
            } else {
                Err("NATIVE_UI_PAINT_RETIREMENT_REQUIRED".into())
            }
        } else {
            self.paint_owner.close()
        }
    }
    pub fn report(&self) -> Value {
        let paint = if self.detached {
            self.paint_report.clone()
        } else {
            self.paint_owner.report()
        };
        let mut report=json!({"version":"native-ui-window/2","document":self.model.input.document,"preparedView":self.model.prepared_version(),"visibleView":self.model.input.visible_version(),"sourceSha256":self.source_sha,"focus":self.model.input.focused(),
            "viewport":self.model.viewport,"dpi":self.model.dpi,"retained":self.model.layout().map(|l|l.nodes()).unwrap_or_default(),"work":self.model.layout().and_then(|l|l.work()),"glyphWork":paint["glyphWork"],
            "glyphResidency":paint["glyphResidency"],"paintNodesBuilt":paint["paintNodesBuilt"],"paintNodes":paint["paintNodes"],"paintItems":paint["paintItems"],
            "accepted":self.model.input.accepted,"consumed":self.model.input.consumed,"activated":self.model.input.activated,"closed":self.closed,"diagnostics":self.diagnostics});
        if let Some(fonts)=&self.fonts {report["fontSet"]=json!({"identity":fonts.identity(),"bytes":fonts.bytes()});}
        report
    }
}
impl Painter {
    pub fn view(&self) -> Option<ai_game_interaction::ui::View> {
        self.previous.as_ref().map(|p| p.view.clone())
    }

    pub fn report(&self) -> Value {
        json!({"glyphWork":self.text.work(),"glyphResidency":self.text.residency(),"paintNodesBuilt":self.built,"paintNodes":self.paint.len(),"paintItems":self.paint_items,"paintClosed":self.closed})
    }
    pub fn close(&mut self) -> Result<(), String> {
        self.paint.clear();
        self.paint_items = 0;
        self.images.clear();
        self.previous = None;
        self.text.close()?;
        self.closed = true;
        Ok(())
    }
    pub fn append(
        &mut self,
        input: PaintInput,
        items: &mut Vec<RenderItem>,
    ) -> Result<(), String> {
        if self.closed {
            return Err("NATIVE_UI_CLOSED".into());
        }
        if self
            .previous
            .as_ref()
            .is_none_or(|p| p.viewport != input.viewport || p.dpi != input.dpi)
        {
            self.paint.clear();
            self.paint_items = 0;
        }
        if self
            .previous
            .as_ref()
            .is_none_or(|p| !Arc::ptr_eq(&p.nodes, &input.nodes))
        {
            let old: BTreeMap<_, _> = self
                .previous
                .as_ref()
                .into_iter()
                .flat_map(|p| p.nodes.iter())
                .map(|n| (n.id.as_str(), n))
                .collect();
            let current: BTreeMap<_, _> = input.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
            self.paint.retain(|id, _| {
                old.get(id.as_str())
                    .zip(current.get(id.as_str()))
                    .is_some_and(|(a, b)| a == b)
            });
            self.paint_items = self.paint.values().map(|p| p.items.len()).sum();
        }
        // Iterate retained membership only. The source tree, image decoder and
        // glyph rasterizer are untouched on an unchanged frame.
        if let Some(previous) = &self.previous
            && (previous.stick != input.stick || !Arc::ptr_eq(&previous.nodes, &input.nodes))
        {
            for stick in [previous.stick.as_ref(), input.stick.as_ref()].into_iter().flatten() {
                if let Some(removed) = self.paint.remove(&*stick.knob) {
                    self.paint_items -= removed.items.len();
                }
            }
        }
        let mut stick_zone = None;
        for node in input.nodes.iter() {
            if input.stick.as_ref().is_some_and(|s| &*s.zone == node.id) {
                stick_zone = Some(node);
            }
            if !self.paint.contains_key(&node.id) {
                let mut translated;
                let mut draw_node = node;
                if let (Some(stick), Some(zone)) = (&input.stick, stick_zone)
                    && &*stick.knob == node.id
                {
                    // Displace only within the track, preserving partial ancestor
                    // clipping and the authored image fit at each extreme.
                    translated = node.clone();
                    let bounds = &mut translated.bounds;
                    let dx = ((zone.bounds.width - bounds.width) / 2.).max(0.);
                    let dy = ((zone.bounds.height - bounds.height) / 2.).max(0.);
                    bounds.x += dx * stick.axes[0];
                    bounds.y -= dy * stick.axes[1];
                    translated.clipped = clipped(*bounds, zone.clipped)?;
                    draw_node = &translated;
                }
                let paint = paint(
                    draw_node,
                    &self.images,
                    &mut self.text,
                    input.viewport,
                    input.dpi,
                    self.missing_glyph,
                    self.theme,
                )?;
                if self.paint_items + paint.items.len() > PAINT_LIMIT {
                    return Err("NATIVE_UI_PAINT_LIMIT".into());
                }
                self.paint_items += paint.items.len();
                self.built += 1;
                self.paint.insert(node.id.clone(), paint);
            }
        }
        for (index, node) in input.nodes.iter().enumerate() {
            let paint = self
                .paint
                .get_mut(&node.id)
                .ok_or("NATIVE_UI_PAINT_MEMBERSHIP")?;
            let colors = paint_colors(
                node,
                self.theme,
                input.focus.as_deref() == Some(node.id.as_str()),
                input.pressed.as_deref() == Some(node.id.as_str()),
            );
            if paint.colors != Some(colors) {
                if paint.background
                    && let Some(RenderItem::UiPrimitive(fill)) = paint.items.first_mut()
                {
                    fill.color = colors.background;
                }
                for item in &mut paint.items[paint.borders.clone()] {
                    if let RenderItem::UiPrimitive(p) = item {
                        p.color = colors.border;
                    }
                }
                for item in &mut paint.items[paint.text.clone()] {
                    if let RenderItem::Sprite(p) = item {
                        p.gpu.tint = colors.text;
                    }
                }
                paint.colors = Some(colors);
            }
            for item in &paint.items {
                let mut item = item.clone();
                let layer = 20_000. + index as f32 * 2.;
                match &mut item {
                    RenderItem::UiPrimitive(p) => p.layer = layer,
                    RenderItem::Sprite(p) => p.gpu.layer = layer + 1.,
                    _ => return Err("NATIVE_UI_PAINT_KIND".into()),
                }
                items.push(item);
            }
        }
        self.previous = Some(input);
        Ok(())
    }
}

fn background(kind: Kind, focused: bool, theme: ai_game_ui::document_v2::Theme) -> [f32; 4] {
    if focused {
        theme.focused
    } else if kind == Kind::Button {
        theme.button
    } else {
        theme.panel
    }
}
fn paint_colors(
    node: &ResolvedNode,
    theme: ai_game_ui::document_v2::Theme,
    focused: bool,
    pressed: bool,
) -> ai_game_ui::document_v2::style::Colors {
    if let Some(style) = node.style {
        return style.colors(node.enabled, pressed, focused);
    }
    let mut text = theme.text;
    if !node.enabled {
        text[3] *= 0.5;
    }
    ai_game_ui::document_v2::style::Colors {
        background: background(node.kind, focused, theme),
        text,
        border: [0.; 4],
    }
}
fn paint_rect(
    items: &mut Vec<RenderItem>,
    bounds: Rect,
    clip: Rect,
    viewport: [f64; 2],
    color: [f32; 4],
) -> Result<(), String> {
    let region = clipped(bounds, clip)?;
    if region.width <= 0. || region.height <= 0. {
        return Ok(());
    }
    items.push(RenderItem::UiPrimitive(GpuPrimitive {
        position: [
            (region.x * 1280. / viewport[0]) as f32,
            ((viewport[1] - region.y - region.height) * 720. / viewport[1]) as f32,
        ],
        size: [
            (region.width * 1280. / viewport[0]) as f32,
            (region.height * 720. / viewport[1]) as f32,
        ],
        layer: 0.,
        color,
        basis: [1., 0., 0., 1.],
    }));
    Ok(())
}
fn clipped(bounds: Rect, clip: Rect) -> Result<Rect, String> {
    bounds
        .intersect(clip)
        .map_err(|_| "NATIVE_UI_PAINT_GEOMETRY".into())
}
fn raster(
    items: &mut Vec<RenderItem>,
    source: Source,
    bounds: Rect,
    clip: Rect,
    viewport: [f64; 2],
    alpha: f32,
) -> Result<(), String> {
    let region = clipped(bounds, clip)?;
    if region.width <= 0. || region.height <= 0. {
        return Ok(());
    }
    if items.len() >= PAINT_LIMIT {
        return Err("NATIVE_UI_PAINT_LIMIT".into());
    }
    items.push(RenderItem::Sprite(SpriteDraw {
        upload_identity: None,
        cache_key: source.key().to_owned(),
        ui_raster: Some(source),
        expected_hash: None,
        project_path: String::new(),
        filter: ai_game_rendering::visual::draw::FilterMode::Linear,
        atlas_region: None,
        atlas_pixels: false,
        affine_basis: None,
        screen_space: true,
        gpu: GpuSprite {
            position: [
                (region.x * 1280. / viewport[0]) as f32,
                ((viewport[1] - region.y) * 720. / viewport[1]) as f32,
            ],
            size: [
                (region.width * 1280. / viewport[0]) as f32,
                (region.height * 720. / viewport[1]) as f32,
            ],
            layer: 0.,
            rotation: 0.,
            pivot: [0., 0.],
            tint: [1., 1., 1., alpha],
            uv_origin: [
                ((region.x - bounds.x) / bounds.width) as f32,
                ((region.y - bounds.y) / bounds.height) as f32,
            ],
            uv_size: [
                (region.width / bounds.width) as f32,
                (region.height / bounds.height) as f32,
            ],
        },
    }));
    Ok(())
}
fn paint(
    node: &ResolvedNode,
    images: &BTreeMap<String, Source>,
    glyphs: &mut TextServer,
    viewport: [f64; 2],
    dpi: f32,
    missing_glyph: MissingGlyph,
    theme: ai_game_ui::document_v2::Theme,
) -> Result<Paint, String> {
    let mut result = Paint {
        items: Vec::new(),
        background: false,
        borders: 0..0,
        text: 0..0,
        colors: None,
    };
    let clip = clipped(
        node.clipped,
        Rect::new(0., 0., viewport[0], viewport[1]).map_err(|_| "NATIVE_UI_VIEWPORT")?,
    )?;
    if !node.visible || clip.width <= 0. || clip.height <= 0. {
        return Ok(result);
    }
    let colors = paint_colors(node, theme, false, false);
    if matches!(node.kind, Kind::Panel | Kind::Button) {
        result.background = true;
        paint_rect(
            &mut result.items,
            node.bounds,
            clip,
            viewport,
            colors.background,
        )?;
    }
    if let Some(style) = node.style {
        let b = node.bounds;
        let w = style.border_width.min(b.width / 2.).min(b.height / 2.);
        let start = result.items.len();
        if w > 0. {
            for r in [
                Rect::new(b.x, b.y, b.width, w),
                Rect::new(b.x, b.y + b.height - w, b.width, w),
                Rect::new(b.x, b.y + w, w, (b.height - 2. * w).max(0.)),
                Rect::new(b.x + b.width - w, b.y + w, w, (b.height - 2. * w).max(0.)),
            ] {
                paint_rect(
                    &mut result.items,
                    r.map_err(|_| "NATIVE_UI_PAINT_GEOMETRY")?,
                    clip,
                    viewport,
                    colors.border,
                )?;
            }
        }
        result.borders = start..result.items.len();
    }
    if let Some(image) = &node.image {
        let source = images
            .get(&image.resource)
            .ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
        let mut bounds = node.bounds;
        if image.fit == ImageFit::Contain {
            let [w, h] = source.dimensions();
            let scale = (bounds.width / f64::from(w)).min(bounds.height / f64::from(h));
            let width = f64::from(w) * scale;
            let height = f64::from(h) * scale;
            bounds = Rect::new(
                bounds.x + (bounds.width - width) / 2.,
                bounds.y + (bounds.height - height) / 2.,
                width,
                height,
            )
            .map_err(|_| "NATIVE_UI_PAINT_GEOMETRY")?;
        }
        raster(
            &mut result.items,
            source.clone(),
            bounds,
            clip,
            viewport,
            if node.enabled { 1. } else { 0.5 },
        )?;
    }
    if let Some(style) = node.text_style
        && !node.text.is_empty()
    {
        let [top, right, bottom, left] = node.style.map_or([0.; 4], |s| s.padding);
        let text_bounds = Rect::new(
            node.bounds.x + left,
            node.bounds.y + top,
            (node.bounds.width - left - right).max(0.),
            (node.bounds.height - top - bottom).max(0.),
        )
        .map_err(|_| "NATIVE_UI_PAINT_GEOMETRY")?;
        let text_clip = if node.style.is_some() {
            clipped(clip, text_bounds)?
        } else {
            clip
        };
        let text_start = result.items.len();
        let (align, x) = match style.align {
            Align::Left => (ai_game_text::run::Align::Left, text_bounds.x),
            Align::Center => (
                ai_game_text::run::Align::Center,
                text_bounds.x + text_bounds.width / 2.,
            ),
            Align::Right => (
                ai_game_text::run::Align::Right,
                text_bounds.x + text_bounds.width,
            ),
        };
        let run = if let Some(layout) = &node.text_layout {
            ai_game_text::run::prepare_layout(glyphs, layout, style.size as f32, dpi, 0, align)?
        } else if let Some(fonts)=glyphs.fonts().cloned() {
            use ai_game_core::text::{Measurement,Flow,FlowVersion,Wrap,Overflow};
            let layout=fonts.layout(&node.text,Flow{version:FlowVersion::V1,wrap:Wrap::None,overflow:Overflow::Clip,max_lines:256},style.size as f32,text_bounds.width,None,missing_glyph)?.0;
            ai_game_text::run::prepare_layout(glyphs,&layout,style.size as f32,dpi,0,align)?
        } else {
            let (display_text, _) = resolve_text(&node.text, missing_glyph)?;
            ai_game_text::run::prepare(glyphs, &display_text, style.size as f32, dpi, 0, align)?
        };
        for glyph in run.glyphs {
            if glyph.glyph.width == 0 || glyph.glyph.height == 0 {
                continue;
            }
            let bounds = Rect::new(
                x + f64::from(glyph.left),
                text_bounds.y + f64::from(glyph.top),
                f64::from(glyph.glyph.width) / f64::from(dpi),
                f64::from(glyph.glyph.height) / f64::from(dpi),
            )
            .map_err(|_| "NATIVE_UI_PAINT_GEOMETRY")?;
            let before_glyph = result.items.len();
            raster(
                &mut result.items,
                Source::glyph(glyph.glyph),
                bounds,
                text_clip,
                viewport,
                if node.enabled { 1. } else { 0.5 },
            )?;
            if let Some(RenderItem::Sprite(sprite)) = result.items.get_mut(before_glyph) {
                sprite.gpu.tint = colors.text;
            }
        }
        result.text = text_start..result.items.len();
    }
    Ok(result)
}
