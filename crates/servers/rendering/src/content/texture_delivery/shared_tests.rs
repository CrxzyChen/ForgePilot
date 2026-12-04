//! Shared disk payloads must not alias mutable decoded model state.
use super::*;
use serde_json::{Value, json};

fn root() -> PathBuf {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../artifacts/c11-shared-texture-delivery-20261106/unit")
        .join(format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
    fs::create_dir_all(path.join(DIR)).unwrap();
    path.canonicalize().unwrap()
}

fn fixture(revised: bool, unused: bool) -> Vec<u8> {
    let bytes = crate::controller_material_upload_tests::textured_glb(revised);
    if !unused {
        return bytes;
    }
    let glb = gltf::Glb::from_slice(&bytes).unwrap();
    let mut document: Value = serde_json::from_slice(&glb.json).unwrap();
    let image = document["images"][0].clone();
    document["images"].as_array_mut().unwrap().push(image);
    crate::static_glb::tests::glb(&document, glb.bin.as_ref().unwrap())
}

fn model(bytes: &[u8]) -> crate::static_glb::StaticModel {
    let mut model = crate::static_glb::decode(bytes).unwrap();
    model
        .texture_mips
        .identify(&model.parts, &model.images, MODEL_LIMIT)
        .unwrap();
    model
}

fn install(root: &Path, models: &[(&str, &crate::static_glb::StaticModel)]) -> Value {
    let mut store = shared::Store::new(root.join(DIR));
    for (key, model) in models {
        assert!(!store.contains(key));
        store.insert(key, model).unwrap();
        assert!(store.contains(key));
    }
    let (bytes, count, total) = store.finish().unwrap();
    assert_eq!(count, models.len());
    let manifest: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(manifest["version"], shared::VERSION2);
    let actual: u64 = manifest["blobs"]
        .as_object()
        .unwrap()
        .iter()
        .map(|(key, descriptor)| {
            let bytes = fs::read(root.join(DIR).join(format!("{key}.bin"))).unwrap();
            assert_eq!(hash(&bytes), *key);
            assert_eq!(bytes.len() as u64, descriptor["bytes"].as_u64().unwrap());
            bytes.len() as u64
        })
        .sum();
    assert_eq!(total, actual);
    fs::write(root.join(DIR).join("index.json"), bytes).unwrap();
    manifest
}

fn select(root: &Path, value: &Value) -> Selection {
    let bytes = serde_json::to_vec(value).unwrap();
    fs::write(root.join(DIR).join("index.json"), &bytes).unwrap();
    Selection {
        version: shared::VERSION2.into(),
        index_sha256: hash(&bytes),
    }
}

fn index(root: &Path, value: &Value) -> Result<shared::Index> {
    shared::Index::open(root.to_owned(), &serde_json::to_vec(value).unwrap(), shared::VERSION2)
}

fn readdress_blob(root: &Path, manifest: &Value, old: &str, bytes: &[u8]) -> Value {
    let mut changed = manifest.clone();
    let new = hash(bytes);
    assert_ne!(new, old);
    let mut descriptor = changed["blobs"]
        .as_object_mut()
        .unwrap()
        .remove(old)
        .unwrap();
    descriptor["bytes"] = json!(bytes.len());
    changed["blobs"][&new] = descriptor;
    for model in changed["models"].as_object_mut().unwrap().values_mut() {
        for image in model["images"].as_array_mut().unwrap() {
            if image.as_str() == Some(old) {
                *image = json!(new);
            }
        }
        for chain in model["chains"].as_array_mut().unwrap() {
            if chain["sha256"] == old {
                chain["sha256"] = json!(new);
            }
        }
    }
    fs::write(root.join(DIR).join(format!("{new}.bin")), bytes).unwrap();
    changed
}

fn assert_model(
    actual: &crate::static_glb::StaticModel,
    expected: &crate::static_glb::StaticModel,
) {
    assert_eq!(actual.images, expected.images);
    assert_eq!(actual.parts.len(), expected.parts.len());
    for (actual, expected) in actual.parts.iter().zip(&expected.parts) {
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&actual.vertices),
            bytemuck::cast_slice::<_, u8>(&expected.vertices)
        );
        assert_eq!(actual.color, expected.color);
        assert_eq!(actual.pbr_factors, expected.pbr_factors);
    }
    assert_eq!(
        actual.texture_mips.identities,
        expected.texture_mips.identities
    );
    assert_eq!(
        actual.texture_mips.chains.len(),
        expected.texture_mips.chains.len()
    );
    for (actual, expected) in actual
        .texture_mips
        .chains
        .iter()
        .zip(&expected.texture_mips.chains)
    {
        assert_eq!(
            (actual.image, actual.srgb, actual.dimensions),
            (expected.image, expected.srgb, expected.dimensions)
        );
        assert_eq!(actual.levels, expected.levels);
    }
}

#[test]
fn shared_models_preserve_pixels_geometry_mips_and_release_context() {
    let root = root();
    let first = fixture(false, true);
    let second = fixture(true, true);
    let keys = [hash(&first), hash(&second)];
    assert_ne!(keys[0], keys[1]);
    let expected = [model(&first), model(&second)];
    assert_eq!(expected[0].images.len(), 2);
    assert_eq!(expected[0].images, expected[1].images);
    let manifest = install(&root, &[(&keys[0], &expected[0]), (&keys[1], &expected[1])]);
    assert_eq!(manifest["models"][&keys[0]], manifest["models"][&keys[1]]);
    let bases = manifest["blobs"]
        .as_object()
        .unwrap()
        .values()
        .filter(|blob| blob["kind"] == "base")
        .count();
    assert_eq!(
        bases, 1,
        "unused duplicate image remains a logical image, not a second blob"
    );
    let selection = select(&root, &manifest);
    let context = open(&root, Some(&selection)).unwrap();
    let weak = Arc::downgrade(context.as_ref().unwrap());
    {
        let _guard = enter(context);
        let mut actual = crate::static_glb::decode(&first).unwrap();
        assert!(actual.texture_mips.identities_pinned);
        actual
            .texture_mips
            .identify_missing(&actual.parts, &actual.images, MODEL_LIMIT)
            .unwrap();
        assert_model(&actual, &expected[0]);
        let other = crate::static_glb::decode(&second).unwrap();
        assert_model(&other, &expected[1]);
        assert_ne!(
            actual.images[0].as_raw().as_ptr(),
            other.images[0].as_raw().as_ptr()
        );
        assert_ne!(
            actual.images[0].as_raw().as_ptr(),
            actual.images[1].as_raw().as_ptr()
        );
        actual.images[0].as_mut()[0] ^= 1;
        assert_eq!(other.images, expected[1].images);
        assert_eq!(actual.images[1], expected[0].images[1]);
        let held = capture();
        {
            let _none = enter(None);
            assert!(capture().is_none());
        }
        assert!(Arc::ptr_eq(
            capture().as_ref().unwrap(),
            held.as_ref().unwrap()
        ));
    }
    assert!(capture().is_none());
    assert!(weak.upgrade().is_none());
    assert!(open(&root, None).unwrap().is_none());
}

#[test]
fn shared_blobs_keep_color_dimensions_and_mip_bindings_distinct() {
    use image::ImageEncoder;
    let root = root();
    let original = fixture(false, false);
    let glb = gltf::Glb::from_slice(&original).unwrap();
    let mut document: Value = serde_json::from_slice(&glb.json).unwrap();
    let mut bin = glb.bin.unwrap().into_owned();
    while bin.len() % 4 != 0 {
        bin.push(0);
    }
    let offset = bin.len();
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(
            &[0, 0, 0, 255, 255, 255, 255, 255].repeat(8),
            4,
            4,
            image::ExtendedColorType::Rgba8,
        )
        .unwrap();
    bin.extend(&png);
    let view = document["bufferViews"].as_array().unwrap().len();
    document["bufferViews"]
        .as_array_mut()
        .unwrap()
        .push(json!({"buffer":0,"byteOffset":offset,"byteLength":png.len()}));
    document["images"][0] = json!({"bufferView":view,"mimeType":"image/png"});
    document["buffers"][0]["byteLength"] = json!(bin.len());
    let bytes = crate::static_glb::tests::glb(&document, &bin);
    let first = model(&bytes);
    let mut second = model(&bytes);
    let pixels = second.images[0].as_raw().clone();
    let height = (pixels.len() / 4) as u32;
    assert_ne!(second.images[0].dimensions(), (1, height));
    second.images[0] = RgbaImage::from_raw(1, height, pixels).unwrap();
    second.texture_mips = Prepared::for_model(&second.parts, &second.images, MODEL_LIMIT).unwrap();
    second
        .texture_mips
        .identify(&second.parts, &second.images, MODEL_LIMIT)
        .unwrap();
    let keys = [hash(&bytes), hash(b"different-dimensions")];
    let manifest = install(&root, &[(&keys[0], &first), (&keys[1], &second)]);
    let entry = &manifest["models"][&keys[0]];
    let chains = entry["chains"].as_array().unwrap();
    assert_eq!(chains.len(), 2);
    assert_eq!(chains[0]["srgb"], false);
    assert_eq!(chains[1]["srgb"], true);
    assert_ne!(chains[0]["sha256"], chains[1]["sha256"]);
    assert_ne!(
        entry["images"][0],
        manifest["models"][&keys[1]]["images"][0]
    );
    let loaded = index(&root, &manifest).unwrap();
    let first_data = loaded.load(&keys[0], 1, MODEL_LIMIT).unwrap();
    let second_data = loaded.load(&keys[1], 1, MODEL_LIMIT).unwrap();
    assert_eq!(first_data.images, first.images);
    assert_eq!(second_data.images, second.images);
    assert_ne!(
        first_data.mips.chains[0].levels.len(),
        second_data.mips.chains[0].levels.len()
    );
    assert_ne!(
        first_data.mips.chains[0].levels,
        first_data.mips.chains[1].levels
    );
    for (actual, expected) in [(&first_data, &first), (&second_data, &second)] {
        for (a, b) in actual.mips.chains.iter().zip(&expected.texture_mips.chains) {
            assert_eq!(
                (a.image, a.srgb, a.dimensions),
                (b.image, b.srgb, b.dimensions)
            );
            assert_eq!(a.levels, b.levels);
        }
    }
    for mode in 0..3 {
        let mut changed = manifest.clone();
        match mode {
            0 => {
                changed["models"][&keys[0]]["chains"][0]["sha256"] = chains[1]["sha256"].clone();
                changed["models"][&keys[0]]["chains"][1]["sha256"] = chains[0]["sha256"].clone();
            }
            1 => {
                changed["models"][&keys[0]]["images"][0] =
                    manifest["models"][&keys[1]]["images"][0].clone();
                changed["models"][&keys[1]]["images"][0] =
                    manifest["models"][&keys[0]]["images"][0].clone();
            }
            _ => changed["models"][&keys[0]]["chains"][0]["image"] = json!(1),
        }
        if mode < 2 {
            assert!(
                index(&root, &changed).is_ok(),
                "all blobs remain referenced"
            );
        }
        let result = index(&root, &changed).and_then(|i| i.load(&keys[0], 1, MODEL_LIMIT));
        assert!(result.is_err(), "binding mutation {mode} was accepted");
    }
}

#[test]
fn shared_delivery_counts_unique_disk_bytes_and_expanded_allocation() {
    let root = root();
    let mut manifest = json!({"version":shared::VERSION2,"algorithm":ALGORITHM,
        "models":{},"blobs":{}});
    for n in 0..12 {
        let blob = format!("{:064x}", n + 1024);
        manifest["blobs"][&blob] = json!({"kind":"base","bytes":64*1024*1024});
        manifest["models"][format!("{n:064x}")] = json!({"images":[blob],"chains":[],
            "identities":{"algorithm":IDENTITY_ALGORITHM,"textures":[]}});
    }
    assert_eq!(
        manifest["blobs"]
            .as_object()
            .unwrap()
            .values()
            .map(|b| b["bytes"].as_u64().unwrap())
            .sum::<u64>(),
        TOTAL_LIMIT
    );
    assert!(index(&root, &manifest).is_ok(), "exact unique disk budget");
    let alias = format!("{:064x}", 100);
    manifest["models"][&alias] = manifest["models"][format!("{:064x}", 0)].clone();
    assert!(
        index(&root, &manifest).is_ok(),
        "another model sharing bytes costs no disk payload"
    );
    let blob = format!("{:064x}", 1024);
    let mut over = manifest.clone();
    over["blobs"][&blob]["bytes"] = json!(64 * 1024 * 1024 + 1);
    assert_eq!(
        index(&root, &over).err().unwrap(),
        "TEXTURE_DELIVERY_SIZE_LIMIT"
    );
    let mut expanded = manifest.clone();
    expanded["models"][&alias]["images"] = json!([blob, blob, blob, blob, blob]);
    assert!(
        index(&root, &expanded).is_err(),
        "shared disk bytes do not waive model expansion"
    );

    let raw = fixture(false, true);
    let model = model(&raw);
    let key = hash(&raw);
    let actual = install(&root, &[(&key, &model)]);
    let allocation = model
        .images
        .iter()
        .map(|image| image.as_raw().len())
        .sum::<usize>()
        + model.images.len() * std::mem::size_of::<RgbaImage>()
        + model.texture_mips.allocation_bytes();
    let loaded = index(&root, &actual).unwrap();
    assert_eq!(
        loaded
            .load(&key, model.images.len(), allocation)
            .unwrap()
            .images,
        model.images
    );
    assert_eq!(
        loaded
            .load(&key, model.images.len(), allocation - 1)
            .err()
            .unwrap(),
        "TEXTURE_DELIVERY_ALLOCATION_LIMIT"
    );
    assert_eq!(
        loaded
            .load(&key, model.images.len() + 1, MODEL_LIMIT)
            .err()
            .unwrap(),
        "TEXTURE_DELIVERY_IMAGE_COUNT"
    );
}

#[test]
fn shared_delivery_rejects_corrupt_missing_or_misbound_content() {
    let root = root();
    let raw = fixture(false, false);
    let model = model(&raw);
    let key = hash(&raw);
    let manifest = install(&root, &[(&key, &model)]);
    let selection = select(&root, &manifest);
    let _guard = enter(open(&root, Some(&selection)).unwrap());
    for (blob, _) in manifest["blobs"].as_object().unwrap() {
        let path = root.join(DIR).join(format!("{blob}.bin"));
        let original = fs::read(&path).unwrap();
        for mode in 0..4 {
            match mode {
                0 => {
                    let mut corrupt = original.clone();
                    *corrupt.last_mut().unwrap() ^= 1;
                    fs::write(&path, corrupt).unwrap();
                }
                1 => fs::write(&path, &original[..original.len() - 1]).unwrap(),
                2 => {
                    let mut trailing = original.clone();
                    trailing.push(0);
                    fs::write(&path, trailing).unwrap();
                }
                _ => fs::remove_file(&path).unwrap(),
            }
            let error = crate::static_glb::decode(&raw)
                .err()
                .expect("selected corruption must not decode the source image");
            assert!(error.contains("TEXTURE_DELIVERY_"), "{mode}: {error}");
            fs::write(&path, &original).unwrap();
        }
    }
    let other = fixture(true, false);
    assert!(
        crate::static_glb::decode(&other)
            .err()
            .unwrap()
            .contains("SOURCE_MISSING")
    );
    let stale = index(&root, &manifest).unwrap();
    assert_eq!(
        stale
            .load(&key, model.images.len() + 1, MODEL_LIMIT)
            .err()
            .unwrap(),
        "TEXTURE_DELIVERY_IMAGE_COUNT"
    );
    // Re-pin a malformed blob: a matching digest is necessary, not sufficient.
    for (kind, mode, expected) in [
        ("base", 0, "TEXTURE_DELIVERY_DIMENSIONS"),
        ("base", 1, "TEXTURE_DELIVERY_TRAILING_DATA"),
        ("mip", 2, "TEXTURE_DELIVERY_MIP_COUNT"),
    ] {
        let (blob, _) = manifest["blobs"]
            .as_object()
            .unwrap()
            .iter()
            .find(|(_, descriptor)| descriptor["kind"] == kind)
            .unwrap();
        let mut bytes = fs::read(root.join(DIR).join(format!("{blob}.bin"))).unwrap();
        match mode {
            0 => bytes[8..12].copy_from_slice(&0u32.to_le_bytes()),
            1 => bytes.push(0),
            _ => bytes[76..80].copy_from_slice(&0u32.to_le_bytes()),
        }
        let changed = readdress_blob(&root, &manifest, blob, &bytes);
        let candidate = index(&root, &changed).unwrap();
        assert_eq!(
            candidate
                .load(&key, model.images.len(), MODEL_LIMIT)
                .err()
                .unwrap(),
            expected
        );
    }
    assert_model(&crate::static_glb::decode(&raw).unwrap(), &model);
}

#[test]
fn shared_index_rejects_unreferenced_duplicate_and_versioned_descriptors() {
    let root = root();
    let raw = fixture(false, false);
    let model = model(&raw);
    let key = hash(&raw);
    let manifest = install(&root, &[(&key, &model)]);
    for mode in 0..8 {
        let mut bad = manifest.clone();
        match mode {
            0 => bad["version"] = json!("native-texture-delivery/99"),
            1 => bad["algorithm"] = json!("different/1"),
            2 => bad["extra"] = json!(true),
            3 => {
                bad["blobs"]["f".repeat(64)] = json!({"kind":"base","bytes":20});
            }
            4 => {
                let chain = bad["models"][&key]["chains"][0].clone();
                bad["models"][&key]["chains"]
                    .as_array_mut()
                    .unwrap()
                    .push(chain);
            }
            5 => {
                let blob = bad["models"][&key]["images"][0]
                    .as_str()
                    .unwrap()
                    .to_owned();
                bad["blobs"][blob]["kind"] = json!("mip");
            }
            6 => {
                bad["models"][&key]["identities"]["algorithm"] = json!("different/1");
            }
            _ => {
                bad["models"][&key]["images"][0] = json!("e".repeat(64));
            }
        }
        assert!(index(&root, &bad).is_err(), "invalid descriptor {mode}");
    }
    let serialized = serde_json::to_string(&manifest).unwrap();
    let entry = serde_json::to_string(&manifest["models"][&key]).unwrap();
    let unique = format!("\"{key}\":{entry}");
    let duplicate = serialized.replacen(&unique, &format!("{unique},{unique}"), 1);
    assert_ne!(duplicate, serialized);
    assert!(shared::Index::open(root.clone(), duplicate.as_bytes(), shared::VERSION2).is_err());
    let (blob, descriptor) = manifest["blobs"]
        .as_object()
        .unwrap()
        .iter()
        .next()
        .unwrap();
    let unique = format!("\"{blob}\":{}", serde_json::to_string(descriptor).unwrap());
    let duplicate = serialized.replacen(&unique, &format!("{unique},{unique}"), 1);
    assert_ne!(duplicate, serialized);
    assert!(shared::Index::open(root.clone(), duplicate.as_bytes(), shared::VERSION2).is_err());
    let mut wrong_pin = select(&root, &manifest);
    wrong_pin.index_sha256 = "0".repeat(64);
    assert_eq!(
        open(&root, Some(&wrong_pin)).err().unwrap(),
        "TEXTURE_DELIVERY_INDEX_HASH"
    );
    wrong_pin.version = "native-texture-delivery/99".into();
    assert!(open(&root, Some(&wrong_pin)).is_err());
}

#[test]
fn larger_catalog_versions_preserve_the_legacy_disk_boundary() {
    let root = root();
    let limit = 2u64 * 1024 * 1024 * 1024;
    assert_eq!(shared::delivery_version(TOTAL_LIMIT), shared::VERSION2);
    assert_eq!(shared::delivery_version(TOTAL_LIMIT + 1), shared::VERSION3);
    let mut manifest = json!({"version":shared::VERSION3,"algorithm":ALGORITHM,
        "models":{},"blobs":{}});
    for n in 0..32 {
        let key = format!("{:064x}", n + 1024);
        manifest["blobs"][&key] = json!({"kind":"base","bytes":limit / 32});
        manifest["models"][format!("{n:064x}")] = json!({"images":[key],"chains":[],
            "identities":{"algorithm":IDENTITY_ALGORITHM,"textures":[]}});
    }
    let bytes = serde_json::to_vec(&manifest).unwrap();
    assert!(shared::Index::open(root.clone(), &bytes, shared::VERSION3).is_ok());
    assert!(shared::Index::open(root.clone(), &bytes, shared::VERSION2).is_err());
    manifest["blobs"][format!("{:064x}", 1024)]["bytes"] = json!(limit / 32 + 1);
    assert_eq!(
        shared::Index::open(
            root.clone(),
            &serde_json::to_vec(&manifest).unwrap(),
            shared::VERSION3
        )
        .err()
        .unwrap(),
        "TEXTURE_DELIVERY_SIZE_LIMIT"
    );
    fs::remove_dir_all(root).unwrap();
}
