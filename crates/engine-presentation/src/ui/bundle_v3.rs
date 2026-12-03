//! Independent UI bundle3 admission for the pending ordinary Player UI2 path.
//! Validates original source and resource closure; no new Player version is
//! registered by this module. Renderer state remains derived from these bytes.
use ai_game_core::ComponentKey;
use ai_game_runtime::native_input_schema::{InputDeclarations, InputType};
use ai_game_ui::{
    Rect,
    document_v2::{Document, Kind, MissingFace},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub node: String,
    pub action: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct StateBinding {
    pub node: String,
    pub key: ComponentKey,
    pub max_text_bytes: usize,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Source {
    pub id: String,
    pub sha256: String,
    pub bytes: usize,
    pub text: String,
    pub bindings: Vec<Binding>,
    pub state_bindings: Vec<StateBinding>,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct FontIdentity {
    pub id: String,
    pub sha256: String,
    pub bytes: usize,
    pub weight: u16,
}
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Image {
    pub id: String,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
    pub encoded_bytes: usize,
    pub decoded_bytes: usize,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(untagged)]
pub enum FontSelection { Builtin(FontIdentity), Project(ai_game_core::text_project::FontSet) }
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bundle {
    version: String,
    pub entry: String,
    pub documents: Vec<Source>,
    pub font: FontSelection,
    pub images: Vec<Image>,
}
#[derive(Debug)]
pub struct Admitted {
    bundle: Bundle,
    resources: BTreeMap<String, Value>,
    pub diagnostics: Vec<Value>,
}
impl Admitted {
    pub fn bundle(&self) -> &Bundle {
        &self.bundle
    }
    pub fn resources(&self) -> &BTreeMap<String, Value> {
        &self.resources
    }
}
fn semantic(value: &str) -> bool {
    let Some((namespace, local)) = value.split_once(':') else {
        return false;
    };
    value.len() <= 256
        && namespace
            .bytes()
            .next()
            .is_some_and(|b| b.is_ascii_lowercase())
        && namespace
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
        && local
            .bytes()
            .next()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && local
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
}
fn component(value: &str) -> bool {
    value.len() <= 256
        && value.split_once(':').is_some_and(|(a, b)| {
            !a.is_empty()
                && !b.is_empty()
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b":_-./".contains(&byte))
        })
}
pub fn admit(
    value: &Value,
    actions: &InputDeclarations,
    registry: &Value,
    resources: &[Value],
) -> Result<Admitted, String> {
    let rows = value["documents"]
        .as_array()
        .ok_or("NATIVE_UI_BUNDLE_INVALID")?;
    if rows.is_empty() || rows.len() > 64 {
        return Err("NATIVE_UI_BUNDLE_LIMIT".into());
    }
    let mut bytes = 0;
    for row in rows {
        let text = row["text"].as_str().ok_or("NATIVE_UI_BUNDLE_INVALID")?;
        bytes += text.len();
        if text.len() > 4 * 1024 * 1024 || bytes > 16 * 1024 * 1024 {
            return Err("NATIVE_UI_BUNDLE_LIMIT".into());
        }
        for key in ["bindings", "stateBindings"] {
            if row[key].as_array().is_none_or(|a| a.len() > 4096) {
                return Err("NATIVE_UI_BUNDLE_BINDING".into());
            }
        }
    }
    if value["images"].as_array().is_none_or(|a| a.len() > 1024) {
        return Err("NATIVE_UI_IMAGE_CAPACITY".into());
    }
    let bundle: Bundle =
        serde_json::from_value(value.clone()).map_err(|_| "NATIVE_UI_BUNDLE_INVALID")?;
    match (&*bundle.version,&bundle.font) {
        ("native-ui-bundle/3",FontSelection::Builtin(font))=>{
            if font.id!=ai_game_text::font::FONT_ID || font.sha256!=ai_game_text::font::FONT_SHA256 || font.bytes!=ai_game_text::font::FONT_BYTES || font.weight!=400 {return Err("NATIVE_UI_FONT_CHANGED".into());}
            ai_game_text::font::validate()?;
        },
        ("native-ui-bundle/4",FontSelection::Project(spec))=>spec.validate()?,
        _=>return Err("NATIVE_UI_BUNDLE_VERSION".into()),
    }
    let project=matches!(bundle.font,FontSelection::Project(_));
    // This is a typed UI view of a source-admitted shared catalog. Probe assets
    // remain validated metadata and never become UI image or font residency.
    let catalog =
        ai_game_rendering::native_resources::catalog_selected(resources, true, true, true, true)?;
    let mut ids = BTreeSet::new();
    let mut referenced = BTreeSet::new();
    let mut states = Vec::new();
    let mut diagnostics = Vec::new();
    for source in &bundle.documents {
        if !semantic(&source.id) || !ids.insert(source.id.clone()) {
            return Err("NATIVE_UI_BUNDLE_ID".into());
        }
        if source.bytes != source.text.len()
            || format!("{:x}", Sha256::digest(source.text.as_bytes())) != source.sha256
        {
            return Err("NATIVE_UI_BUNDLE_HASH".into());
        }
        let document = Document::parse(source.text.as_bytes(), |face,reject| if project {Err("TEXT_FONT_NOT_LOADED".into())}else{ai_game_text::select_metrics(face,reject)})
            .map_err(|e| format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;
        let policy = document.font();
        if let FontSelection::Project(spec)=&bundle.font {if policy.face!=spec.id {return Err("TEXT_FONT_SET_UNAVAILABLE".into());}}
        if !project && ai_game_text::font::resolve_face(
            &policy.face,
            policy.missing_face == MissingFace::Reject,
        )? {
            diagnostics.push(json!({"document":source.id,"code":"UI_FONT_FALLBACK","node":null,"codepoint":null}));
            if diagnostics.len() > 256 {
                return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
            }
        }
        let nodes: BTreeMap<_, _> = document.source_nodes().map(|n| (n.id, n)).collect();
        for node in nodes.values() {
            let missing = if project {Vec::new()}else{ai_game_text::font::resolve_text(&node.text, policy.missing_glyph)?.1};
            for codepoint in missing {
                diagnostics.push(json!({"document":source.id,"code":"UI_GLYPH_REPLACEMENT","node":node.id,"codepoint":codepoint}));
                if diagnostics.len() > 256 {
                    return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());
                }
            }
            if let Some(image) = node.image {
                referenced.insert(image.resource.clone());
            }
        }
        let mut bound = BTreeSet::new();
        for binding in &source.bindings {
            if nodes
                .get(binding.node.as_str())
                .is_none_or(|node| node.kind != Kind::Button)
                || !bound.insert(&binding.node)
                || !matches!(actions.get(&binding.action), Some(InputType::Number))
            {
                return Err("NATIVE_UI_BUNDLE_BINDING".into());
            }
        }
        let mut static_bytes = nodes.values().map(|n| n.text.len()).sum::<usize>();
        let mut reserved = static_bytes;
        let mut bound = BTreeSet::new();
        for binding in &source.state_bindings {
            let node = nodes
                .get(binding.node.as_str())
                .ok_or("NATIVE_UI_STATE_NODE")?;
            if !bound.insert(&binding.node)
                || binding.max_text_bytes > 65536
                || node.text.len() > binding.max_text_bytes
                || (matches!(node.kind, Kind::Panel | Kind::Image) && binding.max_text_bytes != 0)
                || !component(&binding.key.object)
                || !component(&binding.key.component)
            {
                return Err("NATIVE_UI_STATE_BINDING".into());
            }
            static_bytes -= node.text.len();
            reserved += binding.max_text_bytes - node.text.len();
            if reserved > 65536 {
                return Err("NATIVE_UI_STATE_LIMIT".into());
            }
        }
        states.push(
            json!({"id":source.id,"staticTextBytes":static_bytes,"bindings":source.state_bindings}),
        );
        // Reject offscreen layout errors as part of cold admission too.
        if !project {document
            .prepare(Rect::new(0., 0., 1280., 720.).unwrap())
            .map_err(|e| format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;}
    }
    if !ids.contains(&bundle.entry) {
        return Err("NATIVE_UI_BUNDLE_ENTRY".into());
    }
    if !matches!(
        registry["schemaVersion"].as_str(),
        Some("native-registry/3" | "native-registry/4")
    ) || registry["uiBindings"] != Value::Array(states)
    {
        return Err("NATIVE_UI_STATE_REGISTRY".into());
    }
    let mut image_ids = BTreeSet::new();
    let mut unique = BTreeMap::new();
    let mut decoded = 0usize;
    for image in &bundle.images {
        let resource = catalog.get(&image.id).ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
        if !image_ids.insert(image.id.clone())
            || resource["kind"] != "image"
            || ai_game_rendering::data::asset::artifact_hash(Some(resource))?.as_deref()
                != Some(&image.sha256)
        {
            return Err("NATIVE_UI_IMAGE_RESOURCE".into());
        }
        if image.width == 0
            || image.height == 0
            || image.width > 8192
            || image.height > 8192
            || image.encoded_bytes < 8
            || image.encoded_bytes > 25 * 1024 * 1024
            || image.decoded_bytes != image.width as usize * image.height as usize * 4
            || image.decoded_bytes > 64 * 1024 * 1024
        {
            return Err("NATIVE_UI_IMAGE_CAPACITY".into());
        }
        let path = resource["projectPath"]
            .as_str()
            .ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
        let mime = if path.to_ascii_lowercase().ends_with(".png") {
            "image/png"
        } else {
            "image/jpeg"
        };
        let identity = (
            image.width,
            image.height,
            image.encoded_bytes,
            image.decoded_bytes,
        );
        if let Some(prior) = unique.insert((image.sha256.clone(), mime), identity) {
            if prior != identity {
                return Err("NATIVE_UI_IMAGE_RESOURCE".into());
            }
        } else {
            decoded += image.decoded_bytes;
            if decoded > 256 * 1024 * 1024 {
                return Err("NATIVE_UI_IMAGE_CAPACITY".into());
            }
        }
    }
    if image_ids != referenced {
        return Err("NATIVE_UI_IMAGE_RESOURCE".into());
    }
    Ok(Admitted {
        bundle,
        resources: catalog,
        diagnostics,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceReport {
    pub images: usize,
    pub unique_decodes: usize,
    pub decoded_bytes: usize,
}
pub struct Images {
    pub pixels: BTreeMap<String, std::sync::Arc<image::RgbaImage>>,
    pub report: ResourceReport,
}
/// Host supplies file handles; Resources owns verified bytes; Text parses faces.
/// All documents, including inactive entries, must pass before the candidate is used.
pub fn load_fonts<F: super::files::ImageFiles>(admitted:&Admitted,root:&std::path::Path,mut cancelled:impl FnMut()->bool)->Result<Option<std::sync::Arc<ai_game_text::project::Fonts>>,String> {
    use ai_game_resources::source::ReadStream;
    let FontSelection::Project(spec)=&admitted.bundle.font else{return Ok(None)};
    let root=F::canonicalize(root).map_err(|_|"TEXT_FONT_ROOT")?;
    let mut bytes=Vec::new();
    for source in &spec.fonts {
        if cancelled(){return Err("TEXT_FONT_CANCELLED".into());}
        let path=F::canonicalize(&root.join(&source.path)).map_err(|_|"TEXT_FONT_MISSING")?;
        if !path.starts_with(&root){return Err("TEXT_FONT_PATH_ESCAPE".into());}
        let file=F::open_read(&path).map_err(|_|"TEXT_FONT_MISSING")?;
        let metadata=file.metadata().map_err(|_|"TEXT_FONT_MISSING")?;
        if !metadata.is_file() || metadata.len()!=source.bytes as u64{return Err("TEXT_FONT_CHANGED".into());}
        bytes.push(ai_game_resources::bytes::Lease::read(file,source.bytes,&source.sha256,&mut cancelled).map_err(|e|format!("TEXT_FONT_RESOURCE: {e:?}"))?.shared());
    }
    let fonts=ai_game_text::project::Fonts::load(spec.clone(),bytes,&mut cancelled)?;
    for source in &admitted.bundle.documents {
        if cancelled(){return Err("TEXT_FONT_CANCELLED".into());}
        let document=Document::parse(source.text.as_bytes(),|f,r|fonts.metrics(f,r)).map_err(|e|format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;
        for node in document.source_nodes(){fonts.missing(&node.text,document.font().missing_glyph)?;}
        document.prepare(Rect::new(0.,0.,1280.,720.).unwrap()).map_err(|e|format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;
    }
    Ok(Some(fonts))
}
pub fn font_diagnostics(admitted:&Admitted,fonts:Option<&ai_game_text::project::Fonts>)->Result<Vec<Value>,String> {
    let Some(fonts)=fonts else{return Ok(admitted.diagnostics.clone())};
    let mut diagnostics=Vec::new();
    for source in &admitted.bundle.documents {
        let document=Document::parse(source.text.as_bytes(),|_,_|Err("TEXT_FONT_NOT_LOADED".into())).map_err(|e|format!("NATIVE_UI_BUNDLE_DOCUMENT: {e:?}"))?;
        for node in document.source_nodes(){for codepoint in fonts.missing(&node.text,document.font().missing_glyph)?{
            diagnostics.push(json!({"document":source.id,"code":"UI_GLYPH_REPLACEMENT","node":node.id,"codepoint":codepoint}));
            if diagnostics.len()>256{return Err("NATIVE_UI_DIAGNOSTIC_CAPACITY".into());}
        }}
    }
    Ok(diagnostics)
}
pub fn load_images<F: super::files::ImageFiles>(
    admitted: &Admitted,
    root: &std::path::Path,
) -> Result<Images, String> {
    use ai_game_resources::source::ReadStream;
    let root = F::canonicalize(root).map_err(|_| "NATIVE_UI_RESOURCE_ROOT")?;
    let mut result = Images {
        pixels: BTreeMap::new(),
        report: ResourceReport {
            images: 0,
            unique_decodes: 0,
            decoded_bytes: 0,
        },
    };
    let mut decoded = BTreeMap::new();
    for image in &admitted.bundle.images {
        let resource = &admitted.resources[&image.id];
        let path = resource["projectPath"]
            .as_str()
            .ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
        let target = F::canonicalize(&root.join(path)).map_err(|_| "NATIVE_UI_IMAGE_MISSING")?;
        if !target.starts_with(&root) {
            return Err("NATIVE_UI_IMAGE_PATH_ESCAPE".into());
        }
        let file = F::open_read(&target).map_err(|_| "NATIVE_UI_IMAGE_MISSING")?;
        let metadata = file.metadata().map_err(|_| "NATIVE_UI_IMAGE_MISSING")?;
        if !metadata.is_file() || metadata.len() != image.encoded_bytes as u64 {
            return Err("NATIVE_UI_IMAGE_CHANGED".into());
        }
        let bytes = ai_game_resources::source::read_stream(file, image.encoded_bytes, 0, || false)
            .map_err(|e| match e {
                ai_game_resources::source::Error::Io(_) => "NATIVE_UI_IMAGE_MISSING",
                _ => "NATIVE_UI_IMAGE_CHANGED",
            })?;
        if bytes.len() != image.encoded_bytes
            || format!("{:x}", Sha256::digest(&bytes)) != image.sha256
        {
            return Err("NATIVE_UI_IMAGE_CHANGED".into());
        }
        let expected = if path.to_ascii_lowercase().ends_with(".png") {
            "image/png"
        } else {
            "image/jpeg"
        };
        let key = (image.sha256.clone(), expected);
        let pixels = if let Some(pixels) = decoded.get(&key) {
            std::sync::Arc::clone(pixels)
        } else {
            let (pixels, mime) = ai_game_resources::resource_decode_live::with_verified(
                path,
                &image.sha256,
                || {
                    ai_game_rendering::model_image_inspection::decode_ui_image_v2(
                        &bytes,
                        (256 * 1024 * 1024 - result.report.decoded_bytes) as u64,
                    )
                },
            )?;
            if mime != expected
                || pixels.width() != image.width
                || pixels.height() != image.height
                || pixels.as_raw().len() != image.decoded_bytes
            {
                return Err("NATIVE_UI_IMAGE_RESOURCE".into());
            }
            let pixels = std::sync::Arc::new(pixels);
            decoded.insert(key, std::sync::Arc::clone(&pixels));
            result.report.unique_decodes += 1;
            result.report.decoded_bytes += image.decoded_bytes;
            pixels
        };
        result.pixels.insert(image.id.clone(), pixels);
        result.report.images += 1;
    }
    Ok(result)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InspectionRequest {
    bundle: Value,
    actions: InputDeclarations,
    registry: Value,
    resources: Vec<Value>,
}
pub fn inspect<F: super::files::ImageFiles>(
    bytes: &[u8],
    root: &std::path::Path,
) -> Result<Value, String> {
    let request: InspectionRequest =
        serde_json::from_slice(bytes).map_err(|_| "NATIVE_UI_BUNDLE_REQUEST")?;
    let admitted = admit(
        &request.bundle,
        &request.actions,
        &request.registry,
        &request.resources,
    )?;
    let fonts = load_fonts::<F>(&admitted, root, ||false)?;
    let diagnostics=font_diagnostics(&admitted,fonts.as_deref())?;
    let images = load_images::<F>(&admitted, root)?;
    Ok(
        json!({"kind":"ui-bundle/3","documents":admitted.bundle.documents.iter().map(|d|json!({"id":d.id,"sha256":d.sha256,"bytes":d.bytes})).collect::<Vec<_>>(),
        "entry":admitted.bundle.entry,"font":admitted.bundle.font,"images":images.report,"diagnostics":diagnostics,
        "scope":"INDEPENDENT_BUNDLE_AND_IMAGE_ADMISSION_NOT_WINDOW_DELIVERY"}),
    )
}

#[cfg(test)]
#[path = "bundle_v3_tests.rs"]
mod tests;

pub fn raster_source(
    admitted: &crate::ui::bundle_v3::Admitted,
    images: &crate::ui::bundle_v3::Images,
    id: &str,
) -> Result<ai_game_rendering::data::ui_texture::Source, String> {
    let image = admitted
        .bundle()
        .images
        .iter()
        .find(|image| image.id == id)
        .ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
    let pixels = images.pixels.get(id).ok_or("NATIVE_UI_IMAGE_RESOURCE")?;
    if pixels.width() != image.width || pixels.height() != image.height {
        return Err("NATIVE_UI_IMAGE_RESOURCE".into());
    }
    Ok(ai_game_rendering::data::ui_texture::Source::admitted_image(
        format!("ui2:image:{}", image.sha256),
        std::sync::Arc::clone(pixels),
        image.id.clone(),
    ))
}
