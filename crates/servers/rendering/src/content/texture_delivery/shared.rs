//! Versioned, content-addressed base images and complete (non-base) mip chains.
//! Only persisted bytes are shared. Each model load owns its decoded allocations.
use super::*;
use std::collections::BTreeSet;

pub(super) const VERSION2: &str = "native-texture-delivery/2";
pub(super) const VERSION3: &str = "native-texture-delivery/3";
// Only persisted, content-addressed bytes count against this catalog budget.
const LARGE_CATALOG_LIMIT: u64 = 2 * 1024 * 1024 * 1024;

pub(super) fn delivery_version(bytes: u64) -> &'static str {
    if bytes <= TOTAL_LIMIT {
        VERSION2
    } else {
        VERSION3
    }
}

const BASE_MAGIC: &[u8; 8] = b"AIGBAS02";
const MIP_MAGIC: &[u8; 8] = b"AIGMIP02";
const BASE_HEADER: u64 = 16;
const MIP_HEADER: u64 = 80;
const MAX_IMAGES: usize = 256;
const MAX_CHAINS: usize = MAX_IMAGES * 2;
const MAX_LEVELS: usize = 12;
// Every entry has a 64-byte digest key, so the index byte cap is stricter.
const MAX_BLOBS: usize = INDEX_LIMIT as usize / 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Base,
    Mip,
}
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Blob {
    kind: Kind,
    bytes: u64,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Reference {
    image: usize,
    srgb: bool,
    sha256: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Model {
    #[serde(deserialize_with = "image_refs")]
    images: Vec<String>,
    #[serde(deserialize_with = "chain_refs")]
    chains: Vec<Reference>,
    #[serde(deserialize_with = "identities")]
    identities: Identities,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    version: String,
    algorithm: String,
    #[serde(deserialize_with = "models")]
    models: BTreeMap<String, Model>,
    #[serde(deserialize_with = "blobs")]
    blobs: BTreeMap<String, Blob>,
}

fn bounded<'de, D, T, const LIMIT: usize>(d: D) -> std::result::Result<Vec<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    struct Items<T, const N: usize>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>, const N: usize> serde::de::Visitor<'de> for Items<T, N> {
        type Value = Vec<T>;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            write!(f, "at most {N} texture references")
        }
        fn visit_seq<A: serde::de::SeqAccess<'de>>(
            self,
            mut a: A,
        ) -> std::result::Result<Self::Value, A::Error> {
            let mut items = Vec::new();
            while let Some(item) = a.next_element()? {
                if items.len() == N {
                    return Err(serde::de::Error::custom("texture reference limit"));
                }
                items.push(item);
            }
            Ok(items)
        }
    }
    d.deserialize_seq(Items::<T, LIMIT>(std::marker::PhantomData))
}
fn image_refs<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Vec<String>, D::Error> {
    bounded::<D, String, MAX_IMAGES>(d)
}
fn chain_refs<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Vec<Reference>, D::Error> {
    bounded::<D, Reference, MAX_CHAINS>(d)
}
fn identity_rows<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Vec<super::super::mip::Identity>, D::Error> {
    bounded::<D, super::super::mip::Identity, 1024>(d)
}
fn identities<'de, D: serde::Deserializer<'de>>(d: D) -> std::result::Result<Identities, D::Error> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Rows {
        algorithm: String,
        #[serde(deserialize_with = "identity_rows")]
        textures: Vec<super::super::mip::Identity>,
    }
    let rows = Rows::deserialize(d)?;
    Ok(Identities {
        algorithm: rows.algorithm,
        textures: rows.textures,
    })
}
fn unique<'de, D, T, const LIMIT: usize>(d: D) -> std::result::Result<BTreeMap<String, T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    struct Entries<T, const N: usize>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>, const N: usize> serde::de::Visitor<'de> for Entries<T, N> {
        type Value = BTreeMap<String, T>;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            write!(f, "unique ordered digest keys, at most {N}")
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(
            self,
            mut a: A,
        ) -> std::result::Result<Self::Value, A::Error> {
            let mut values = BTreeMap::new();
            while let Some(key) = a.next_key::<String>()? {
                if values.len() == N
                    || !digest(&key)
                    || values
                        .last_key_value()
                        .is_some_and(|(last, _)| last >= &key)
                {
                    return Err(serde::de::Error::custom(
                        "duplicate, unordered or invalid texture key",
                    ));
                }
                values.insert(key, a.next_value()?);
            }
            Ok(values)
        }
    }
    d.deserialize_map(Entries::<T, LIMIT>(std::marker::PhantomData))
}
fn models<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<BTreeMap<String, Model>, D::Error> {
    unique::<D, Model, 1024>(d)
}
fn blobs<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<BTreeMap<String, Blob>, D::Error> {
    unique::<D, Blob, MAX_BLOBS>(d)
}
fn take(remaining: &mut usize, bytes: usize) -> Result<()> {
    *remaining = remaining
        .checked_sub(bytes)
        .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
    Ok(())
}
fn metadata(model: &Model) -> Result<usize> {
    model
        .images
        .len()
        .checked_mul(std::mem::size_of::<RgbaImage>())
        .and_then(|n| n.checked_add(model.chains.len() * std::mem::size_of::<Chain>()))
        .and_then(|n| {
            n.checked_add(
                model.identities.textures.len()
                    * std::mem::size_of::<super::super::mip::Identity>(),
            )
        })
        .ok_or_else(|| "TEXTURE_DELIVERY_ALLOCATION_LIMIT".into())
}
fn maximum_mip_bytes() -> u64 {
    let mut side = 4096u64;
    let mut total = MIP_HEADER;
    while side > 1 {
        side /= 2;
        total += 8 + side * side * 4;
    }
    total
}
fn validate(manifest: &Manifest) -> Result<u64> {
    let disk_limit = match manifest.version.as_str() {
        VERSION2 => TOTAL_LIMIT,
        VERSION3 => LARGE_CATALOG_LIMIT,
        _ => return fail("VERSION_OR_LIMIT"),
    };
    if manifest.algorithm != ALGORITHM
        || manifest.models.len() > 1024
        || manifest.blobs.len() > MAX_BLOBS
    {
        return fail("VERSION_OR_LIMIT");
    }
    let mut total = 0u64;
    for (key, blob) in &manifest.blobs {
        let valid_size = match blob.kind {
            Kind::Base => (BASE_HEADER + 4..=BASE_HEADER + 4096 * 4096 * 4).contains(&blob.bytes),
            Kind::Mip => (MIP_HEADER + 12..=maximum_mip_bytes()).contains(&blob.bytes),
        };
        if !digest(key) || !valid_size {
            return fail("BLOB_DESCRIPTOR");
        }
        total = total
            .checked_add(blob.bytes)
            .ok_or("TEXTURE_DELIVERY_SIZE_LIMIT")?;
        if total > disk_limit {
            return fail("SIZE_LIMIT");
        }
    }
    let mut used = BTreeSet::new();
    for (key, model) in &manifest.models {
        if !digest(key)
            || model.images.is_empty()
            || model.images.len() > MAX_IMAGES
            || model.chains.len() > model.images.len() * 2
            || model.identities.algorithm != IDENTITY_ALGORITHM
            || model.identities.textures.len() > 1024
        {
            return fail("ENTRY");
        }
        let mut remaining = MODEL_LIMIT;
        take(&mut remaining, metadata(model)?)?;
        let mut expanded = 0u64;
        for base in &model.images {
            let blob = manifest
                .blobs
                .get(base)
                .ok_or("TEXTURE_DELIVERY_BLOB_MISSING")?;
            if blob.kind != Kind::Base {
                return fail("BLOB_ROLE");
            }
            used.insert(base.as_str());
            expanded = expanded
                .checked_add(blob.bytes)
                .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
            if expanded > MODEL_LIMIT as u64 {
                return fail("ALLOCATION_LIMIT");
            }
            take(&mut remaining, (blob.bytes - BASE_HEADER) as usize)?;
        }
        let mut previous = None;
        for reference in &model.chains {
            let key = (reference.image, reference.srgb);
            if reference.image >= model.images.len() || previous.is_some_and(|p| p >= key) {
                return fail("MIP_KEY");
            }
            previous = Some(key);
            let blob = manifest
                .blobs
                .get(&reference.sha256)
                .ok_or("TEXTURE_DELIVERY_BLOB_MISSING")?;
            if blob.kind != Kind::Mip {
                return fail("BLOB_ROLE");
            }
            used.insert(reference.sha256.as_str());
            expanded = expanded
                .checked_add(blob.bytes)
                .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
            if expanded > MODEL_LIMIT as u64 {
                return fail("ALLOCATION_LIMIT");
            }
            // Exact level count/dimensions are in the bounded blob header. This
            // lower bound rejects obvious expansion overflow before any I/O;
            // load charges the exact pixels and level containers before allocation.
            take(
                &mut remaining,
                blob.bytes
                    .saturating_sub(MIP_HEADER + (MAX_LEVELS * 8) as u64) as usize,
            )?;
        }
    }
    if used.len() != manifest.blobs.len() {
        return fail("UNREFERENCED_BLOB");
    }
    Ok(total)
}

pub(super) struct Index {
    root: PathBuf,
    manifest: Manifest,
}
impl Index {
    pub(super) fn open(root: PathBuf, index_bytes: &[u8], selected_version: &str) -> Result<Self> {
        if index_bytes.len() as u64 > INDEX_LIMIT {
            return fail("SIZE_LIMIT");
        }
        let manifest: Manifest = serde_json::from_slice(index_bytes)
            .map_err(|e| format!("TEXTURE_DELIVERY_INDEX: {e}"))?;
        if manifest.version != selected_version {
            return fail("SELECTION");
        }
        validate(&manifest)?;
        Ok(Self {
            root: root.canonicalize().map_err(io)?,
            manifest,
        })
    }
    fn reader(&self, key: &str, kind: Kind) -> Result<Reader> {
        let blob = self
            .manifest
            .blobs
            .get(key)
            .ok_or("TEXTURE_DELIVERY_BLOB_MISSING")?;
        if blob.kind != kind {
            return fail("BLOB_ROLE");
        }
        let open_cost = crate::render_timeline::resource_scope("image.derived.open-metadata");
        let file = ai_game_resources::source::open::<
            ai_game_platform_drivers::files::NativePackageFiles,
        >(&confined(&self.root, &format!("{DIR}/{key}.bin"))?)
        .map_err(io)?;
        if file.metadata().map_err(io)?.len() != blob.bytes {
            return fail("FILE_CHANGED");
        }
        drop(open_cost);
        Ok(Reader {
            file,
            hash: Sha256::new(),
            remaining: blob.bytes,
        })
    }
    pub(super) fn load(&self, key: &str, count: usize, budget: usize) -> Result<Data> {
        let model = self
            .manifest
            .models
            .get(key)
            .ok_or("TEXTURE_DELIVERY_SOURCE_MISSING")?;
        if count != model.images.len() || count > MAX_IMAGES {
            return fail("IMAGE_COUNT");
        }
        let mut remaining = budget.min(MODEL_LIMIT);
        take(&mut remaining, metadata(model)?)?;
        let mut images = Vec::with_capacity(count);
        for key in &model.images {
            let mut reader = self.reader(key, Kind::Base)?;
            magic(&mut reader, BASE_MAGIC)?;
            let image = image_from(&mut reader, &mut remaining, None)?;
            finish_reader(reader, key)?;
            images.push(image);
        }
        let mut chains = Vec::with_capacity(model.chains.len());
        for reference in &model.chains {
            let mut reader = self.reader(&reference.sha256, Kind::Mip)?;
            magic(&mut reader, MIP_MAGIC)?;
            let mut base = [0u8; 64];
            reader.read_exact(&mut base).map_err(io)?;
            if base != model.images[reference.image].as_bytes()
                || u32_from(&mut reader)? != u32::from(reference.srgb)
            {
                return fail("MIP_BINDING");
            }
            let dimensions = images[reference.image].dimensions();
            let (mut w, mut h) = dimensions;
            let count = u32_from(&mut reader)? as usize;
            if count == 0 || count > MAX_LEVELS || count != w.max(h).ilog2() as usize {
                return fail("MIP_COUNT");
            }
            take(&mut remaining, count * std::mem::size_of::<RgbaImage>())?;
            let mut levels = Vec::with_capacity(count);
            for _ in 0..count {
                w = (w / 2).max(1);
                h = (h / 2).max(1);
                levels.push(image_from(&mut reader, &mut remaining, Some((w, h)))?);
            }
            finish_reader(reader, &reference.sha256)?;
            chains.push(Chain {
                image: reference.image,
                srgb: reference.srgb,
                dimensions,
                levels,
            });
        }
        Ok(Data {
            images,
            mips: Prepared {
                chains,
                identities: model.identities.textures.clone(),
                identities_pinned: true,
            },
        })
    }
}
fn magic(reader: &mut impl Read, expected: &[u8; 8]) -> Result<()> {
    let mut actual = [0; 8];
    reader.read_exact(&mut actual).map_err(io)?;
    if &actual != expected {
        return fail("SOURCE_OR_FORMAT");
    }
    Ok(())
}
fn finish_reader(mut reader: Reader, expected: &str) -> Result<()> {
    let mut extra = [0];
    if reader.remaining != 0 || reader.file.read(&mut extra).map_err(io)? != 0 {
        return fail("TRAILING_DATA");
    }
    if format!("{:x}", reader.hash.finalize()) != expected {
        return fail("PAYLOAD_HASH");
    }
    Ok(())
}

struct DigestWriter {
    digest: Sha256,
    bytes: u64,
}
impl Write for DigestWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        let next = self
            .bytes
            .checked_add(bytes.len() as u64)
            .filter(|n| *n <= MODEL_LIMIT as u64)
            .ok_or_else(|| std::io::Error::other("texture allocation limit"))?;
        self.digest.update(bytes);
        self.bytes = next;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
fn base_blob(writer: &mut (impl Write + ?Sized), image: &RgbaImage) -> Result<()> {
    writer.write_all(BASE_MAGIC).map_err(io)?;
    put_image(writer, image)
}
fn mip_blob(writer: &mut (impl Write + ?Sized), base: &str, chain: &Chain) -> Result<()> {
    writer.write_all(MIP_MAGIC).map_err(io)?;
    writer.write_all(base.as_bytes()).map_err(io)?;
    writer
        .write_all(&u32::from(chain.srgb).to_le_bytes())
        .map_err(io)?;
    writer
        .write_all(&(chain.levels.len() as u32).to_le_bytes())
        .map_err(io)?;
    for image in &chain.levels {
        put_image(writer, image)?;
    }
    Ok(())
}

pub(super) struct Store {
    temp: PathBuf,
    manifest: Manifest,
    total: u64,
    index_bytes: usize,
    failed: bool,
}
impl Store {
    pub(super) fn new(temp: PathBuf) -> Self {
        let manifest = Manifest {
            version: VERSION2.into(),
            algorithm: ALGORITHM.into(),
            models: BTreeMap::new(),
            blobs: BTreeMap::new(),
        };
        let index_bytes = serde_json::to_vec(&manifest)
            .expect("constant empty manifest")
            .len();
        Self {
            temp,
            manifest,
            total: 0,
            index_bytes,
            failed: false,
        }
    }
    pub(super) fn contains(&self, key: &str) -> bool {
        self.manifest.models.contains_key(key)
    }
    fn index_addition(&self, key: &str, value: &impl Serialize, nonempty: bool) -> Result<usize> {
        let bytes =
            serde_json::to_vec(value).map_err(|e| format!("TEXTURE_DELIVERY_INDEX: {e}"))?;
        let next = self
            .index_bytes
            .checked_add(key.len() + 3 + usize::from(nonempty))
            .and_then(|n| n.checked_add(bytes.len()))
            .ok_or("TEXTURE_DELIVERY_SIZE_LIMIT")?;
        if next as u64 > INDEX_LIMIT {
            return fail("SIZE_LIMIT");
        }
        Ok(next)
    }
    fn blob(&mut self, kind: Kind, emit: impl Fn(&mut dyn Write) -> Result<()>) -> Result<String> {
        let mut digest = DigestWriter {
            digest: Sha256::new(),
            bytes: 0,
        };
        emit(&mut digest)?;
        let key = format!("{:x}", digest.digest.finalize());
        let blob = Blob {
            kind,
            bytes: digest.bytes,
        };
        if let Some(old) = self.manifest.blobs.get(&key) {
            if old != &blob {
                return fail("BLOB_CONFLICT");
            }
            return Ok(key);
        }
        if self.manifest.blobs.len() >= MAX_BLOBS {
            return fail("ENTRY_LIMIT");
        }
        let total = self
            .total
            .checked_add(blob.bytes)
            .ok_or("TEXTURE_DELIVERY_SIZE_LIMIT")?;
        if total > LARGE_CATALOG_LIMIT {
            return fail("SIZE_LIMIT");
        }
        let index_bytes = self.index_addition(&key, &blob, !self.manifest.blobs.is_empty())?;
        let file = NativeFiles::create_new(&self.temp.join(format!("{key}.bin"))).map_err(io)?;
        let mut writer = Writer {
            file,
            hash: Sha256::new(),
            bytes: 0,
        };
        emit(&mut writer)?;
        writer.flush().map_err(io)?;
        writer.file.sync_all().map_err(io)?;
        if writer.bytes != blob.bytes || format!("{:x}", writer.hash.finalize()) != key {
            return fail("FILE_CHANGED");
        }
        self.manifest.blobs.insert(key.clone(), blob);
        self.total = total;
        self.index_bytes = index_bytes;
        Ok(key)
    }
    pub(super) fn insert(
        &mut self,
        key: &str,
        model: &crate::static_glb::StaticModel,
    ) -> Result<()> {
        if self.failed {
            return fail("PREPARATION_FAILED");
        }
        let result = self.insert_model(key, model);
        if result.is_err() {
            self.failed = true;
        }
        result
    }
    fn insert_model(&mut self, key: &str, model: &crate::static_glb::StaticModel) -> Result<()> {
        if !digest(key)
            || self.contains(key)
            || self.manifest.models.len() >= 1024
            || model.images.is_empty()
            || model.images.len() > MAX_IMAGES
            || model.texture_mips.chains.len() > model.images.len() * 2
            || model.texture_mips.identities.len() > 1024
        {
            return fail("ENTRY");
        }
        model
            .texture_mips
            .validate(&model.parts, &model.images, MODEL_LIMIT)?;
        let mut remaining = MODEL_LIMIT;
        take(
            &mut remaining,
            model.images.len() * std::mem::size_of::<RgbaImage>(),
        )?;
        take(&mut remaining, model.texture_mips.allocation_bytes())?;
        for image in &model.images {
            if image.width() == 0
                || image.height() == 0
                || image.width() > 4096
                || image.height() > 4096
            {
                return fail("DIMENSIONS");
            }
            take(&mut remaining, image.as_raw().capacity())?;
        }
        let mut images = Vec::with_capacity(model.images.len());
        let mut expanded = 0u64;
        for image in &model.images {
            let key = self.blob(Kind::Base, |writer| base_blob(writer, image))?;
            expanded = expanded
                .checked_add(self.manifest.blobs[&key].bytes)
                .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
            if expanded > MODEL_LIMIT as u64 {
                return fail("ALLOCATION_LIMIT");
            }
            images.push(key);
        }
        let mut chains = Vec::with_capacity(model.texture_mips.chains.len());
        for chain in &model.texture_mips.chains {
            let base = images.get(chain.image).ok_or("TEXTURE_DELIVERY_MIP_KEY")?;
            if chain.levels.is_empty() || chain.levels.len() > MAX_LEVELS {
                return fail("MIP_COUNT");
            }
            let sha256 = self.blob(Kind::Mip, |writer| mip_blob(writer, base, chain))?;
            expanded = expanded
                .checked_add(self.manifest.blobs[&sha256].bytes)
                .ok_or("TEXTURE_DELIVERY_ALLOCATION_LIMIT")?;
            if expanded > MODEL_LIMIT as u64 {
                return fail("ALLOCATION_LIMIT");
            }
            chains.push(Reference {
                image: chain.image,
                srgb: chain.srgb,
                sha256,
            });
        }
        let entry = Model {
            images,
            chains,
            identities: Identities {
                algorithm: IDENTITY_ALGORITHM.into(),
                textures: model.texture_mips.identities.clone(),
            },
        };
        let index_bytes = self.index_addition(key, &entry, !self.manifest.models.is_empty())?;
        self.manifest.models.insert(key.to_owned(), entry);
        self.index_bytes = index_bytes;
        Ok(())
    }
    pub(super) fn finish(mut self) -> Result<(Vec<u8>, usize, u64)> {
        if self.failed {
            return fail("PREPARATION_FAILED");
        }
        self.manifest.version = delivery_version(self.total).into();
        let total = validate(&self.manifest)?;
        let bytes = serde_json::to_vec(&self.manifest)
            .map_err(|e| format!("TEXTURE_DELIVERY_INDEX: {e}"))?;
        if bytes.len() != self.index_bytes
            || bytes.len() as u64 > INDEX_LIMIT
            || total != self.total
        {
            return fail("SIZE_LIMIT");
        }
        Ok((bytes, self.manifest.models.len(), total))
    }
}
