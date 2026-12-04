//! Rebuildable model textures. The compiled package pins the immutable index;
//! the render resource owner explicitly transfers it to its existing CPU jobs.
use super::mip::{Chain, Prepared};
use ai_game_platform_api::files::Files;
use ai_game_platform_drivers::files::NativeFiles;
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
#[path = "texture_delivery/shared.rs"]
mod shared;
#[cfg(test)]
#[path = "texture_delivery/shared_tests.rs"]
#[path = "texture_delivery/shared_tests.rs"]
mod shared_tests;
// Explicit read-only support for already selected derived packages. Ordinary
// preparation below writes only the current shared representation.
const VERSION: &str = "native-texture-delivery/1";
// Bump when codec/filter/rounding semantics change. These are exact pinned codecs.
const ALGORITHM: &str = "rgba8-image0.25.8-mip-f32/1";
const DIR: &str = ".aigame-textures";
const MODEL_LIMIT: usize = 256 * 1024 * 1024;
// Persisted package payload; independent of the device's resident allocation budget.
const TOTAL_LIMIT: u64 = 768 * 1024 * 1024;
const INDEX_LIMIT: u64 = 2 * 1024 * 1024;
const MAGIC: &[u8; 8] = b"AIGTEX01";
type Result<T> = std::result::Result<T, String>;
fn fail<T>(code: &str) -> Result<T> {
    Err(format!("TEXTURE_DELIVERY_{code}"))
}
fn io(e: std::io::Error) -> String {
    format!("TEXTURE_DELIVERY_IO: {e}")
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    version: String,
    index_sha256: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Entry {
    sha256: String,
    bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    identities: Option<Identities>,
}
const IDENTITY_ALGORITHM: &str = "rgba8-complete-chain-sha256/1";
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Identities {
    algorithm: String,
    textures: Vec<super::mip::Identity>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    version: String,
    algorithm: String,
    #[serde(deserialize_with = "unique_models")]
    models: BTreeMap<String, Entry>,
}
fn unique_models<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<BTreeMap<String, Entry>, D::Error> {
    struct Visitor;
    impl<'de> serde::de::Visitor<'de> for Visitor {
        type Value = BTreeMap<String, Entry>;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            write!(f, "unique bounded texture models")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(
            self,
            mut m: M,
        ) -> std::result::Result<Self::Value, M::Error> {
            let mut values = BTreeMap::new();
            while let Some((key, value)) = m.next_entry::<String, Entry>()? {
                if values.len() >= 1024 || values.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom(
                        "duplicate or over-budget texture models",
                    ));
                }
            }
            Ok(values)
        }
    }
    d.deserialize_map(Visitor)
}
pub struct Index(Format);
enum Format {
    Legacy {
        root: PathBuf,
        models: BTreeMap<String, Entry>,
    },
    Shared(shared::Index),
}
pub type Context = Option<Arc<Index>>;
thread_local! {static CURRENT:RefCell<Context>=const{RefCell::new(None)};}
pub struct Guard(Context, std::marker::PhantomData<std::rc::Rc<()>>);
impl Drop for Guard {
    fn drop(&mut self) {
        CURRENT.with(|c| *c.borrow_mut() = self.0.take());
    }
}
pub fn capture() -> Context {
    CURRENT.with(|c| c.borrow().clone())
}
pub fn enter(context: Context) -> Guard {
    Guard(
        CURRENT.with(|c| std::mem::replace(&mut *c.borrow_mut(), context)),
        std::marker::PhantomData,
    )
}
fn confined(root: &Path, relative: &str) -> Result<PathBuf> {
    let path = NativeFiles::canonicalize(&root.join(relative)).map_err(io)?;
    if !path.starts_with(root) {
        return fail("PATH_ESCAPE");
    }
    Ok(path)
}
fn limited(path: &Path, max: u64) -> Result<Vec<u8>> {
    let mut file = ai_game_resources::source::open::<
        ai_game_platform_drivers::files::NativePackageFiles,
    >(path)
    .map_err(io)?;
    let size = file.metadata().map_err(io)?.len();
    if size > max {
        return fail("SIZE_LIMIT");
    }
    let mut bytes = Vec::with_capacity(size as usize);
    Read::by_ref(&mut file)
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(io)?;
    if bytes.len() as u64 != size {
        return fail("FILE_CHANGED");
    }
    Ok(bytes)
}
pub fn open(root: &Path, selection: Option<&Selection>) -> Result<Context> {
    let Some(selection) = selection else {
        return Ok(None);
    };
    if !matches!(selection.version.as_str(), VERSION | shared::VERSION2 | shared::VERSION3)
        || !digest(&selection.index_sha256)
    {
        return fail("SELECTION");
    }
    let root = NativeFiles::canonicalize(root).map_err(io)?;
    let bytes = limited(&confined(&root, &format!("{DIR}/index.json"))?, INDEX_LIMIT)?;
    if hash(&bytes) != selection.index_sha256 {
        return fail("INDEX_HASH");
    }
    if selection.version != VERSION {
        return Ok(Some(Arc::new(Index(Format::Shared(shared::Index::open(
            root,
            &bytes,
            &selection.version,
        )?)))));
    }
    let manifest: Manifest =
        serde_json::from_slice(&bytes).map_err(|e| format!("TEXTURE_DELIVERY_INDEX: {e}"))?;
    if manifest.version != VERSION
        || manifest.algorithm != ALGORITHM
        || manifest.models.len() > 1024
    {
        return fail("VERSION_OR_LIMIT");
    }
    let mut total = 0u64;
    for (key, entry) in &manifest.models {
        if !digest(key) || !digest(&entry.sha256) || entry.bytes > MODEL_LIMIT as u64 {
            return fail("ENTRY");
        }
        if entry
            .identities
            .as_ref()
            .is_some_and(|i| i.algorithm != IDENTITY_ALGORITHM || i.textures.len() > 1024)
        {
            return fail("IDENTITY_DESCRIPTOR");
        }
        total = total
            .checked_add(entry.bytes)
            .ok_or("TEXTURE_DELIVERY_SIZE_LIMIT")?;
    }
    if total > TOTAL_LIMIT {
        return fail("SIZE_LIMIT");
    }
    Ok(Some(Arc::new(Index(Format::Legacy {
        root,
        models: manifest.models,
    }))))
}
pub struct Data {
    pub images: Vec<RgbaImage>,
    pub mips: Prepared,
}
struct Reader {
    file: ai_game_platform_drivers::files::NativeRead,
    hash: Sha256,
    remaining: u64,
}
impl Read for Reader {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        let max = b.len().min(self.remaining as usize);
        let read_cost = crate::render_timeline::sum_cpu_scope("image.derived.file-read");
        let n = self.file.read(&mut b[..max])?;
        drop(read_cost);
        let hash_cost = crate::render_timeline::sum_cpu_scope("image.derived.payload-hash");
        self.hash.update(&b[..n]);
        drop(hash_cost);
        self.remaining -= n as u64;
        Ok(n)
    }
}
fn u32_from(reader: &mut impl Read) -> Result<u32> {
    let mut b = [0; 4];
    reader.read_exact(&mut b).map_err(io)?;
    Ok(u32::from_le_bytes(b))
}
fn image_from(
    reader: &mut impl Read,
    remaining: &mut usize,
    expected: Option<(u32, u32)>,
) -> Result<RgbaImage> {
    let w = u32_from(reader)?;
    let h = u32_from(reader)?;
    if w == 0 || h == 0 || w > 4096 || h > 4096 || expected.is_some_and(|d| d != (w, h)) {
        return fail("DIMENSIONS");
    }
    let bytes = w as usize * h as usize * 4;
    *remaining = remaining
        .checked_sub(bytes)
        .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
    let allocation = crate::render_timeline::sum_cpu_scope("image.derived.allocate");
    let mut data = vec![0; bytes];
    drop(allocation);
    reader.read_exact(&mut data).map_err(io)?;
    RgbaImage::from_raw(w, h, data).ok_or_else(|| "TEXTURE_DELIVERY_IMAGE".into())
}
pub fn load(source: &[u8], count: usize, budget: usize) -> Result<Option<Data>> {
    if count == 0 {
        return Ok(None);
    };
    let Some(index) = capture() else {
        return Ok(None);
    };
    let _cost = crate::render_timeline::resource_scope("image.derived-read");
    let source_hash = crate::render_timeline::resource_scope("image.derived.source-hash");
    let key = hash(source);
    drop(source_hash);
    let (root, models) = match &index.0 {
        Format::Shared(shared) => return shared.load(&key, count, budget).map(Some),
        Format::Legacy { root, models } => (root, models),
    };
    let entry = models.get(&key).ok_or("TEXTURE_DELIVERY_SOURCE_MISSING")?;
    let open_cost = crate::render_timeline::resource_scope("image.derived.open-metadata");
    let file =
        ai_game_resources::source::open::<ai_game_platform_drivers::files::NativePackageFiles>(
            &confined(root, &format!("{DIR}/{key}.bin"))?,
        )
        .map_err(io)?;
    if file.metadata().map_err(io)?.len() != entry.bytes {
        return fail("FILE_CHANGED");
    }
    drop(open_cost);
    let mut reader = Reader {
        file,
        hash: Sha256::new(),
        remaining: entry.bytes,
    };
    let mut magic = [0; 8];
    reader.read_exact(&mut magic).map_err(io)?;
    let mut stored = [0; 64];
    reader.read_exact(&mut stored).map_err(io)?;
    if &magic != MAGIC || stored != key.as_bytes() {
        return fail("SOURCE_OR_FORMAT");
    }
    let n = u32_from(&mut reader)? as usize;
    if n != count || n > 256 {
        return fail("IMAGE_COUNT");
    }
    let mut remaining = budget.min(MODEL_LIMIT);
    let mut images = Vec::with_capacity(n);
    for _ in 0..n {
        images.push(image_from(&mut reader, &mut remaining, None)?);
    }
    let n = u32_from(&mut reader)? as usize;
    if n > images.len() * 2 {
        return fail("MIP_COUNT");
    }
    remaining = remaining
        .checked_sub(n * std::mem::size_of::<Chain>())
        .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
    let mut chains = Vec::with_capacity(n);
    let mut prior = None;
    for _ in 0..n {
        let image = u32_from(&mut reader)? as usize;
        let srgb = u32_from(&mut reader)?;
        if image >= images.len() || srgb > 1 || prior.is_some_and(|p| p >= (image, srgb)) {
            return fail("MIP_KEY");
        }
        prior = Some((image, srgb));
        let dimensions = images[image].dimensions();
        let (mut w, mut h) = dimensions;
        let levels_n = u32_from(&mut reader)? as usize;
        if levels_n != w.max(h).ilog2() as usize {
            return fail("MIP_COUNT");
        }
        remaining = remaining
            .checked_sub(levels_n * std::mem::size_of::<RgbaImage>())
            .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
        let mut levels = Vec::with_capacity(levels_n);
        for _ in 0..levels_n {
            w = (w / 2).max(1);
            h = (h / 2).max(1);
            levels.push(image_from(&mut reader, &mut remaining, Some((w, h)))?);
        }
        chains.push(Chain {
            image,
            srgb: srgb == 1,
            dimensions,
            levels,
        });
    }
    let mut extra = [0];
    if reader.remaining != 0 || reader.file.read(&mut extra).map_err(io)? != 0 {
        return fail("TRAILING_DATA");
    }
    if format!("{:x}", reader.hash.finalize()) != entry.sha256 {
        return fail("PAYLOAD_HASH");
    }
    Ok(Some(Data {
        images,
        mips: {
            let identities = entry.identities.as_ref().map(|i| &i.textures);
            if identities
                .is_some_and(|i| i.len() * std::mem::size_of::<super::mip::Identity>() > remaining)
            {
                return fail("ALLOCATION_LIMIT");
            }
            Prepared {
                chains,
                identities: identities.cloned().unwrap_or_default(),
                identities_pinned: identities.is_some(),
            }
        },
    }))
}
struct Writer {
    file: ai_game_platform_drivers::files::NativeWrite,
    hash: Sha256,
    bytes: u64,
}
impl Write for Writer {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        if self.bytes + b.len() as u64 > MODEL_LIMIT as u64 {
            return Err(std::io::Error::other("texture allocation limit"));
        }
        let n = self.file.write(b)?;
        self.bytes += n as u64;
        self.hash.update(&b[..n]);
        Ok(n)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}
fn put_image(writer: &mut (impl Write + ?Sized), image: &RgbaImage) -> Result<()> {
    writer.write_all(&image.width().to_le_bytes()).map_err(io)?;
    writer
        .write_all(&image.height().to_le_bytes())
        .map_err(io)?;
    writer.write_all(image.as_raw()).map_err(io)
}
#[cfg(test)]
fn store(path: &Path, key: &str, model: &crate::static_glb::StaticModel) -> Result<Entry> {
    let file = NativeFiles::create_new(path).map_err(io)?;
    let mut w = Writer {
        file,
        hash: Sha256::new(),
        bytes: 0,
    };
    w.write_all(MAGIC).map_err(io)?;
    w.write_all(key.as_bytes()).map_err(io)?;
    w.write_all(&(model.images.len() as u32).to_le_bytes())
        .map_err(io)?;
    for image in &model.images {
        put_image(&mut w, image)?;
    }
    w.write_all(&(model.texture_mips.chains.len() as u32).to_le_bytes())
        .map_err(io)?;
    for chain in &model.texture_mips.chains {
        for n in [
            chain.image as u32,
            u32::from(chain.srgb),
            chain.levels.len() as u32,
        ] {
            w.write_all(&n.to_le_bytes()).map_err(io)?;
        }
        for level in &chain.levels {
            put_image(&mut w, level)?;
        }
    }
    w.flush().map_err(io)?;
    w.file.sync_all().map_err(io)?;
    Ok(Entry {
        bytes: w.bytes,
        sha256: format!("{:x}", w.hash.finalize()),
        identities: Some(Identities {
            algorithm: IDENTITY_ALGORITHM.into(),
            textures: model.texture_mips.identities.clone(),
        }),
    })
}
/// Build-time only, on the already-staged package. No GPU/window or game names.
pub fn prepare(
    package: &Path,
    validate: impl FnOnce(&Path) -> std::result::Result<(), String>,
) -> Result<serde_json::Value> {
    let started = std::time::Instant::now();
    validate(package)?;
    let original = limited(package, 64 * 1024 * 1024)?;
    let mut payload: serde_json::Value =
        serde_json::from_slice(&original).map_err(|e| e.to_string())?;
    if payload.get("texturePreparation").is_some() {
        return fail("ALREADY_SELECTED");
    }
    let root =
        NativeFiles::canonicalize(package.parent().ok_or("TEXTURE_DELIVERY_ROOT")?).map_err(io)?;
    let lod = payload.get("meshLodPreparation").map(|v|serde_json::from_value(v.clone()))
        .transpose().map_err(|e|e.to_string())?;
    let _lod = super::mesh_lod_delivery::enter(super::mesh_lod_delivery::open(&root,lod.as_ref())?);
    let mut resources = BTreeMap::<String, String>::new();
    let native = &payload["runtime"]["native"];
    let bundles = std::iter::once(native).chain(
        native["scene_catalog"]
            .as_object()
            .into_iter()
            .flat_map(|m| m.values().map(|v| &v["native"])),
    );
    for bundle in bundles {
        for r in bundle["resources"].as_array().into_iter().flatten() {
            let Some(path) = r["projectPath"]
                .as_str()
                .filter(|p| p.to_ascii_lowercase().ends_with(".glb"))
            else {
                continue;
            };
            if r["kind"] != "mesh" {
                continue;
            }
            let sha = r
                .get("derivedHash")
                .unwrap_or(&r["sourceHash"])
                .as_str()
                .filter(|s| digest(s))
                .ok_or("TEXTURE_DELIVERY_SOURCE")?;
            if resources
                .insert(path.to_owned(), sha.to_owned())
                .is_some_and(|old| old != sha)
            {
                return fail("SOURCE_CONFLICT");
            }
        }
    }
    if resources.len() > 1024 {
        return fail("ENTRY_LIMIT");
    }
    let destination = root.join(DIR);
    if destination.exists() {
        return fail("OUTPUT_EXISTS");
    }
    let temp = root.join(format!("{DIR}.pending-{}", std::process::id()));
    NativeFiles::create_directory(&temp).map_err(io)?;
    // Owned temporary output is left identifiable on failure; callers retire their
    // entire unpublished staging directory. No partial index is selected by a game.
    let mut store = shared::Store::new(temp.clone());
    for (path, key) in resources {
        if store.contains(&key) {
            continue;
        }
        let bytes = limited(
            &confined(&root, &path)?,
            crate::static_glb::MAX_BYTES as u64,
        )?;
        if hash(&bytes) != key {
            return fail("SOURCE_HASH");
        }
        let cooked = super::mesh_lod_delivery::materialize(&bytes)?;
        let visual = cooked.as_deref().unwrap_or(&bytes);
        let container = gltf::Glb::from_slice(visual).map_err(|e| e.to_string())?;
        let json: serde_json::Value =
            serde_json::from_slice(&container.json).map_err(|e| e.to_string())?;
        if json["images"].as_array().is_none_or(Vec::is_empty) {
            continue;
        }
        let mut model = {
            let _already_materialized=super::mesh_lod_delivery::enter(None);
            crate::static_glb::decode(visual)?
        };
        model
            .texture_mips
            .identify(&model.parts, &model.images, MODEL_LIMIT)?;
        store.insert(&key, &model)?;
    }
    let (index, count, total) = store.finish()?;
    let version = shared::delivery_version(total);
    if index.len() as u64 > INDEX_LIMIT {
        return fail("SIZE_LIMIT");
    }
    NativeFiles::write_artifact(&temp.join("index.json"), &index).map_err(io)?;
    let selection = Selection {
        version: version.into(),
        index_sha256: hash(&index),
    };
    payload["texturePreparation"] = serde_json::to_value(selection).map_err(|e| e.to_string())?;
    let new_package = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    if new_package.len() > 64 * 1024 * 1024 {
        return fail("SIZE_LIMIT");
    }
    if limited(package, 64 * 1024 * 1024)? != original {
        return fail("PACKAGE_CHANGED");
    }
    NativeFiles::rename_artifact(&temp, &destination).map_err(io)?;
    // The owner has not launched this staging package; publishing selection last
    // keeps cancelled/failed output unavailable to the ordinary runtime.
    NativeFiles::write_artifact(package, &new_package).map_err(io)?;
    Ok(
        serde_json::json!({"version":version,"algorithm":ALGORITHM,"models":count,"bytes":total,"preparationMs":started.elapsed().as_secs_f64()*1000.0}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn root() -> PathBuf {
        let p = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../artifacts/g07-derived-textures-20261031/unit")
            .join(format!(
                "{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(p.join(DIR)).unwrap();
        p.canonicalize().unwrap()
    }
    fn fixture(jpeg: bool) -> Vec<u8> {
        let bytes = crate::controller_material_upload_tests::textured_glb(false);
        if !jpeg {
            return bytes;
        }
        let glb = gltf::Glb::from_slice(&bytes).unwrap();
        let mut json: serde_json::Value = serde_json::from_slice(&glb.json).unwrap();
        let mut bin = glb.bin.unwrap().into_owned();
        while bin.len() % 4 != 0 {
            bin.push(0);
        }
        let offset = bin.len();
        let mut encoded = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut encoded)
            .encode(
                &[255, 64, 2, 70, 160, 240, 6, 7, 8, 220, 230, 240],
                2,
                2,
                image::ExtendedColorType::Rgb8,
            )
            .unwrap();
        bin.extend(&encoded);
        let view = json["bufferViews"].as_array().unwrap().len();
        json["bufferViews"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"buffer":0,"byteOffset":offset,"byteLength":encoded.len()}));
        json["images"][0] = serde_json::json!({"bufferView":view,"mimeType":"image/jpeg"});
        json["buffers"][0]["byteLength"] = bin.len().into();
        crate::static_glb::tests::glb(&json, &bin)
    }
    fn install(root: &Path, bytes: &[u8]) -> (Selection, Entry) {
        let key = hash(bytes);
        let mut model = crate::static_glb::decode(bytes).unwrap();
        model
            .texture_mips
            .identify(&model.parts, &model.images, MODEL_LIMIT)
            .unwrap();
        let entry = store(&root.join(DIR).join(format!("{key}.bin")), &key, &model).unwrap();
        let index = serde_json::to_vec(&Manifest {
            version: VERSION.into(),
            algorithm: ALGORITHM.into(),
            models: BTreeMap::from([(key, entry.clone())]),
        })
        .unwrap();
        fs::write(root.join(DIR).join("index.json"), &index).unwrap();
        (
            Selection {
                version: VERSION.into(),
                index_sha256: hash(&index),
            },
            entry,
        )
    }
    #[test]
    fn derived_textures_roundtrip_preserves_pixels_geometry_and_mips() {
        for jpeg in [false, true] {
            let root = root();
            let bytes = fixture(jpeg);
            let mut expected = crate::static_glb::decode(&bytes).unwrap();
            expected
                .texture_mips
                .identify(&expected.parts, &expected.images, MODEL_LIMIT)
                .unwrap();
            let (selection, _) = install(&root, &bytes);
            let context = open(&root, Some(&selection)).unwrap();
            let weak = Arc::downgrade(context.as_ref().unwrap());
            {
                let _guard = enter(context);
                let mut actual = crate::static_glb::decode(&bytes).unwrap();
                assert!(actual.texture_mips.identities_pinned);
                actual
                    .texture_mips
                    .identify_missing(&actual.parts, &actual.images, MODEL_LIMIT)
                    .unwrap();
                assert_eq!(
                    actual.texture_mips.identities,
                    expected.texture_mips.identities
                );
                assert_eq!(actual.images, expected.images);
                assert_eq!(actual.parts.len(), expected.parts.len());
                for (a, b) in actual.parts.iter().zip(&expected.parts) {
                    assert_eq!(
                        bytemuck::cast_slice::<_, u8>(&a.vertices),
                        bytemuck::cast_slice::<_, u8>(&b.vertices)
                    );
                }
                assert_eq!(
                    actual.texture_mips.chains.len(),
                    expected.texture_mips.chains.len()
                );
                for (a, b) in actual
                    .texture_mips
                    .chains
                    .iter()
                    .zip(&expected.texture_mips.chains)
                {
                    assert_eq!(
                        (a.image, a.srgb, a.dimensions),
                        (b.image, b.srgb, b.dimensions)
                    );
                    assert_eq!(a.levels, b.levels);
                }
                assert!(
                    load(&bytes, expected.images.len(), 1)
                        .err()
                        .unwrap()
                        .contains("ALLOCATION_LIMIT")
                );
                assert!(
                    load(&bytes, expected.images.len() + 1, MODEL_LIMIT)
                        .err()
                        .unwrap()
                        .contains("IMAGE_COUNT")
                );
                let changed = fixture(!jpeg);
                assert!(
                    crate::static_glb::decode(&changed)
                        .err()
                        .unwrap()
                        .contains("SOURCE_MISSING")
                );
            }
            assert!(weak.upgrade().is_none());
            assert!(capture().is_none());
        }
    }
    #[test]
    fn aggregate_delivery_budget_accepts_boundary_and_rejects_one_byte_over() {
        let root = root();
        fs::create_dir_all(root.join(DIR)).unwrap();
        let mut manifest = Manifest {
            version: VERSION.into(),
            algorithm: ALGORITHM.into(),
            models: (0..3)
                .map(|i| {
                    (
                        format!("{i:064x}"),
                        Entry {
                            sha256: "a".repeat(64),
                            bytes: MODEL_LIMIT as u64,
                            identities: None,
                        },
                    )
                })
                .collect(),
        };
        assert_eq!(
            manifest.models.values().map(|e| e.bytes).sum::<u64>(),
            TOTAL_LIMIT
        );
        let index_path = root.join(DIR).join("index.json");
        // Index admission is lazy: test the aggregate boundary without allocating it.
        for over in [false, true] {
            if over {
                manifest.models.insert(
                    format!("{:064x}", 3),
                    Entry {
                        sha256: "b".repeat(64),
                        bytes: 1,
                        identities: None,
                    },
                );
            }
            let bytes = serde_json::to_vec(&manifest).unwrap();
            let selection = Selection {
                version: VERSION.into(),
                index_sha256: hash(&bytes),
            };
            fs::write(&index_path, bytes).unwrap();
            if over {
                assert_eq!(
                    open(&root, Some(&selection)).err().unwrap(),
                    "TEXTURE_DELIVERY_SIZE_LIMIT"
                );
            } else {
                let context = open(&root, Some(&selection)).unwrap().unwrap();
                let Format::Legacy { models, .. } = &context.0 else {
                    panic!("explicit version 1 must use its own reader");
                };
                assert_eq!(models.len(), 3);
            }
        }
    }
    #[test]
    fn pinned_identity_descriptor_validation_and_missing_descriptor_recomputation() {
        let root = root();
        let bytes = fixture(false);
        let (selection, _) = install(&root, &bytes);
        let index_path = root.join(DIR).join("index.json");
        let original = fs::read(&index_path).unwrap();
        for mode in 0..5 {
            let mut value: serde_json::Value = serde_json::from_slice(&original).unwrap();
            let entry = &mut value["models"][hash(&bytes)];
            match mode {
                0 => {
                    entry["identities"]["algorithm"] = "unknown/99".into();
                }
                1 => {
                    entry["identities"]["textures"][0]["bytes"] = 0.into();
                }
                2 => {
                    entry["identities"]["textures"] = serde_json::json!([]);
                }
                3 => {
                    entry["identities"]["textures"][0]["levels"] = 99.into();
                }
                _ => {
                    entry.as_object_mut().unwrap().remove("identities");
                }
            }
            let changed = serde_json::to_vec(&value).unwrap();
            fs::write(&index_path, &changed).unwrap();
            assert_eq!(
                open(&root, Some(&selection)).err().unwrap(),
                "TEXTURE_DELIVERY_INDEX_HASH"
            );
            let revised = Selection {
                version: VERSION.into(),
                index_sha256: hash(&changed),
            };
            if mode == 0 {
                assert_eq!(
                    open(&root, Some(&revised)).err().unwrap(),
                    "TEXTURE_DELIVERY_IDENTITY_DESCRIPTOR"
                );
                continue;
            }
            let _guard = enter(open(&root, Some(&revised)).unwrap());
            let mut model = crate::static_glb::decode(&bytes).unwrap();
            let result =
                model
                    .texture_mips
                    .identify_missing(&model.parts, &model.images, MODEL_LIMIT);
            if mode == 4 {
                assert!(result.is_ok());
                assert!(!model.texture_mips.identities.is_empty());
            } else {
                assert_eq!(result.unwrap_err(), "MODEL_TEXTURE_IDENTITY_MISMATCH");
            }
        }
    }
    #[test]
    fn derived_textures_fail_closed_on_corruption_versions_and_limits() {
        let root = root();
        let bytes = fixture(false);
        let (mut selection, entry) = install(&root, &bytes);
        let path = root.join(DIR).join(format!("{}.bin", hash(&bytes)));
        let original = fs::read(&path).unwrap();
        {
            let _guard = enter(open(&root, Some(&selection)).unwrap());
            let mut corrupt = original.clone();
            *corrupt.last_mut().unwrap() ^= 1;
            fs::write(&path, corrupt).unwrap();
            assert!(
                crate::static_glb::decode(&bytes)
                    .err()
                    .unwrap()
                    .contains("PAYLOAD_HASH")
            );
            fs::write(&path, &original[..original.len() - 1]).unwrap();
            assert!(
                crate::static_glb::decode(&bytes)
                    .err()
                    .unwrap()
                    .contains("FILE_CHANGED")
            );
            fs::remove_file(&path).unwrap();
            assert!(
                crate::static_glb::decode(&bytes)
                    .err()
                    .unwrap()
                    .contains("TEXTURE_DELIVERY_IO")
            );
        }
        let index_path = root.join(DIR).join("index.json");
        let index = fs::read(&index_path).unwrap();
        selection.index_sha256 = "0".repeat(64);
        assert!(
            open(&root, Some(&selection))
                .err()
                .unwrap()
                .contains("INDEX_HASH")
        );
        selection.index_sha256 = hash(&index);
        selection.version = "native-texture-delivery/99".into();
        assert!(open(&root, Some(&selection)).is_err());
        selection.version = VERSION.into();
        for mutate in [0, 1] {
            let mut m: Manifest = serde_json::from_slice(&index).unwrap();
            if mutate == 0 {
                m.algorithm = "different".into();
            } else {
                m.models.values_mut().next().unwrap().bytes = MODEL_LIMIT as u64 + 1;
            }
            let changed = serde_json::to_vec(&m).unwrap();
            selection.index_sha256 = hash(&changed);
            fs::write(&index_path, changed).unwrap();
            assert!(open(&root, Some(&selection)).is_err());
        }
        let key = hash(&bytes);
        let e = serde_json::to_string(&entry).unwrap();
        let duplicate = format!(
            "{{\"version\":\"{VERSION}\",\"algorithm\":\"{ALGORITHM}\",\"models\":{{\"{key}\":{e},\"{key}\":{e}}}}}"
        );
        selection.index_sha256 = hash(duplicate.as_bytes());
        fs::write(&index_path, duplicate).unwrap();
        assert!(open(&root, Some(&selection)).is_err());
        assert!(
            confined(&root, "../")
                .err()
                .unwrap()
                .contains("PATH_ESCAPE")
        );
        assert!(open(&root, None).unwrap().is_none());
    }
}
