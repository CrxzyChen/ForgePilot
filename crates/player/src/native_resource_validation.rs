//! Cold package validation for the static resources admitted by each scene. Ordinary
//! window residency continues to use bounded asynchronous readers, not this path.
use ai_game_application::source::{supports_audio_resources, supports_image_resources};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

#[derive(Default)]
pub struct Counts {
    pub images: usize,
    pub meshes: usize,
}

pub(crate) fn catalog(source: &Value) -> Result<BTreeMap<String, Value>, String> {
    let version = source["version"].as_str().ok_or("NATIVE_RESOURCE_VERSION")?;
    let entries = match source.get("resources") {
        None => &[][..],
        Some(value) => value
            .as_array()
            .ok_or("NATIVE_RESOURCE_CATALOG")?
            .as_slice(),
    };
    if version == "native-player/2" && !entries.is_empty() {
        return Err("NATIVE_RESOURCE_VERSION".into());
    }
    crate::native_resources::catalog_selected(
        entries,
        supports_audio_resources(version),
        supports_image_resources(version),
        ai_game_rendering::native_light_probes::admit_source(source)?,
        ai_game_rendering::native_reflection_probes::admit_source(source)?,
    )
}

#[cfg(test)]
pub fn validate(program: &Value, root: &Path) -> Result<Counts, String> {
    validate_static_resources(program, root, &BTreeSet::new(), None, None)
}

/// Include bindings on disabled components and prefab definitions: gameplay can
/// enable or instantiate either after the verifier's initial ticks.
fn scene_texture_ids<'a>(program: &'a Value) -> BTreeSet<&'a str> {
    let mut ids = BTreeSet::new();
    let mut visit = |component: &'a Value| {
        let fields: &[&str] = match component["component_type"].as_str() {
            Some(ai_game_presentation::projection::sprites::TYPE) => &["texture"],
            Some(ai_game_rendering::native_material_selected::TYPE) => {
                &["texture", "normalTexture", "metallicRoughnessTexture"]
            }
            Some(ai_game_rendering::data::environment::TYPE) => &["image"],
            _ => return,
        };
        for field in fields {
            if let Some(id) = component["value"][*field]
                .as_str()
                .filter(|id| !id.is_empty())
            {
                ids.insert(id);
            }
        }
    };
    if let Some(rows) = program["components"].as_array() {
        for row in rows {
            visit(&row[1]);
        }
    }
    if let Some(prefabs) = program.pointer("/registry/prefabs").and_then(Value::as_object) {
        for prefab in prefabs.values() {
            for object in prefab["objects"].as_array().into_iter().flatten() {
                if let Some(components) = object["components"].as_object() {
                    for component in components.values() {
                        visit(component);
                    }
                }
            }
        }
    }
    ids
}

pub(crate) fn validate_static_resources(
    program: &Value,
    root: &Path,
    checked_ui_paths: &BTreeSet<String>,
    controllers: Option<&crate::native_controller_resources::Batch>,
    catalog_limit: Option<usize>,
) -> Result<Counts, String> {
    let version = program["version"].as_str().ok_or("NATIVE_RESOURCE_VERSION")?;
    let mut sources = vec![program];
    if let Some(scenes) = program.get("scene_catalog").and_then(Value::as_object) {
        sources.extend(scenes.values().map(|s| &s["native"]));
    }
    let mut paths = BTreeMap::new();
    let mut identities = BTreeMap::new();
    let mut checked_mesh_paths = BTreeSet::new();
    let mut ordinary_image_paths = BTreeSet::new();
    for source in sources {
        let catalog = catalog(source)?;
        let scene_images = if checked_ui_paths.is_empty() {
            BTreeSet::new()
        } else {
            scene_texture_ids(&source["program"])
        };
        if let (Some(batch), Some(selected)) = (controllers, source.pointer("/controller/catalog")) {
            let verified = batch.version(selected)?;
            let parts = verified.catalog()["parts"]
                .as_array()
                .ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?;
            for part in parts {
                let id = part["resource"]
                    .as_str()
                    .ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?;
                let path = catalog
                    .get(id)
                    .and_then(|r| r["projectPath"].as_str())
                    .ok_or("NATIVE_CONTROLLER_PLAYER_RESOURCE_INVALID")?;
                checked_mesh_paths.insert(path.to_owned());
            }
        }
        for (id, resource) in catalog {
            let path = resource["projectPath"]
                .as_str()
                .ok_or("NATIVE_RESOURCE_PATH")?
                .to_owned();
            if resource["kind"] == "image" && scene_images.contains(id.as_str()) {
                ordinary_image_paths.insert(path.clone());
            }
            if identities
                .insert(id, resource.clone())
                .is_some_and(|old| old != resource)
            {
                return Err("NATIVE_SCENE_RESOURCE_CONFLICT".into());
            }
            let hash = crate::static_mesh_gpu::artifact_hash(Some(&resource))?
                .ok_or("RESOURCE_HASH_INVALID")?;
            let kind = resource["kind"]
                .as_str()
                .ok_or("NATIVE_RESOURCE_ENTRY")?
                .to_owned();
            let identity = (kind, hash);
            if paths
                .insert(path, identity.clone())
                .is_some_and(|old| old != identity)
            {
                return Err("NATIVE_RESOURCE_PATH_CONFLICT".into());
            }
        }
    }
    if paths.is_empty() {
        return Ok(Counts::default());
    }
    let root = root
        .canonicalize()
        .map_err(|e| format!("NATIVE_RESOURCE_ROOT: {e}"))?;
    let mut counts = Counts::default();
    // /9 and /10 have a legacy aggregate ceiling. A versioned project budget
    // explicitly selects catalog-wide admission in addition to the per-kind readers.
    let catalog_limit = catalog_limit.map(|bytes| bytes as u64).or_else(||
        matches!(version, "native-player/9" | "native-player/10").then_some(256 * 1024 * 1024)
    );
    if let Some(limit) = catalog_limit {
        let mut total = 0_u64;
        for path in paths.keys() {
            let resolved = root
                .join(path)
                .canonicalize()
                .map_err(|e| format!("NATIVE_RESOURCE_MISSING: {path}: {e}"))?;
            if !resolved.starts_with(&root) {
                return Err("NATIVE_RESOURCE_PATH_ESCAPE".into());
            }
            let bytes = resolved.metadata().map_err(|e| e.to_string())?.len();
            if bytes > 64 * 1024 * 1024 {
                return Err("NATIVE_RESOURCE_FILE_BUDGET".into());
            }
            total = total
                .checked_add(bytes)
                .filter(|n| *n <= limit)
                .ok_or("NATIVE_RESOURCE_PROJECT_BUDGET")?;
        }
    }
    for (path, (kind, hash)) in paths {
        if checked_mesh_paths.contains(&path) {
            continue;
        }
        match kind.as_str() {
            "mesh" => {
                crate::static_mesh_gpu::read_model(&path, &root, Some(&hash))?;
                counts.meshes += 1;
            }
            "image" => {
                if !checked_ui_paths.contains(&path) || ordinary_image_paths.contains(&path) {
                    // Cold verification has no resident GPU allocation or device limit.
                    // The ordinary reader still enforces its own byte and dimension caps.
                    crate::static_texture_source::decode(
                        &path,
                        &root,
                        Some(&hash),
                        u64::MAX,
                        u32::MAX,
                    )?;
                }
                counts.images += 1;
            }
            // Audio and probe bindings have separate domain admission.
            "audio" | "light-probes" | "reflection-probes" => {}
            _ => return Err("NATIVE_RESOURCE_ENTRY".into()),
        }
    }
    Ok(counts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sha2::{Digest, Sha256};

    #[test]
    fn verifies_legacy_meshes_in_entry_and_secondary_scenes() {
        let root = std::env::temp_dir().join(format!("player-legacy-mesh-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = "secondary.obj";
        let triangle = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
        let truncated = "v 0 0 0\nv 1 0 0\nf 1 2 3\n";
        let entry = |bytes: &str| json!({
            "id": "fixture:mesh", "kind": "mesh", "projectPath": path,
            "sourceHash": format!("{:x}", Sha256::digest(bytes.as_bytes()))
        });
        for (single, multi) in [
            ("native-player/3", "native-player/4"),
            ("native-player/5", "native-player/6"),
            ("native-player/7", "native-player/8"),
        ] {
            let scene = |bytes| json!({"version":single, "resources":[entry(bytes)]});
            let catalog = |secondary: Value| json!({
                "version": multi, "scene_catalog": {"fixture:other": {"native":secondary}}
            });
            let meshes = |native: &Value| validate(native, &root).map(|c| c.meshes);
            std::fs::write(root.join(path), triangle).unwrap();
            assert_eq!(meshes(&scene(triangle)), Ok(1));
            let mut bundled = catalog(scene(triangle));
            assert_eq!(meshes(&bundled), Ok(1));
            let mut alias = entry(triangle);
            alias["id"] = json!("fixture:alias");
            bundled["resources"] = json!([alias]);
            assert_eq!(meshes(&bundled), Ok(1));
            std::fs::write(root.join(path), truncated).unwrap();
            assert!(meshes(&bundled).unwrap_err().contains("HASH_MISMATCH"));
            assert!(meshes(&catalog(scene(truncated))).unwrap_err().contains("OBJ index 3 is out of range"));
            std::fs::remove_file(root.join(path)).unwrap();
            assert!(meshes(&bundled).unwrap_err().contains(path));
        }
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn shared_ui_image_retains_ordinary_texture_limits_across_aliases_and_scenes() {
        let root = std::env::temp_dir().join(format!(
            "native-player-shared-image-{}-{}",
            std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        let path = "shared.png";
        let checked_ui_paths = BTreeSet::from([path.to_owned()]);
        for width in [4096, 4097] {
            image::RgbaImage::new(width, 1).save(root.join(path)).unwrap();
            let hash = format!("{:x}", Sha256::digest(std::fs::read(root.join(path)).unwrap()));
            let resource = |id: &str| json!({
                "id":id, "kind":"image", "projectPath":path, "sourceHash":hash
            });
            let resources = [resource("image:ui"), resource("image:alias")];
            let scene = json!({"version":"native-player/15","resources":resources});
            let mut package = json!({"version":"native-player/16","resources":resources,
                "scene_catalog":{"fixture:other":{"native":scene}}});
            let verify = |source: &Value| {
                validate_static_resources(source, &root, &checked_ui_paths, None, None)
                    .map(|counts| counts.images)
            };
            // Unused aliases do not impose an ordinary-reader limit on UI images.
            assert_eq!(verify(&package), Ok(1));
            for (kind, field, image) in [
                ("render:material", "texture", "image:ui"),
                ("render:material", "normalTexture", "image:alias"),
                ("render:material", "metallicRoughnessTexture", "image:alias"),
                ("render:sprite2d", "texture", "image:alias"),
                (ai_game_rendering::data::environment::TYPE, "image", "image:ui"),
            ] {
                let component = json!({"component_type":kind,"enabled":false,"value":{(field):image}});
                let programs = [
                    json!({"components":[[{"object":"fixture:o","component":"fixture:c"},component]]}),
                    json!({"registry":{"prefabs":{"prefab:p":{"objects":[{"components":{"fixture:c":component}}]}}}}),
                ];
                for program in programs {
                    package["scene_catalog"]["fixture:other"]["native"]["program"] = program;
                    let result = verify(&package);
                    if width == 4096 {
                        assert_eq!(result, Ok(1), "{kind}.{field}");
                    } else {
                        assert!(result.unwrap_err().contains("BUDGET_EXCEEDED"), "{kind}.{field}");
                    }
                }
            }
            let mut conflict = scene.clone();
            conflict["resources"][1]["sourceHash"] = json!("0".repeat(64));
            assert_eq!(verify(&conflict).unwrap_err(), "NATIVE_RESOURCE_PATH_CONFLICT");
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn image_closure_validates_formats_hashes_inactive_sources_and_capacity_before_decode() {
        let root = std::env::temp_dir().join(format!(
            "r12-native-closure-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        image::RgbaImage::from_pixel(2, 2, image::Rgba([10, 80, 120, 255]))
            .save(root.join("image.png"))
            .unwrap();
        image::RgbImage::from_pixel(2, 2, image::Rgb([10, 80, 120]))
            .save(root.join("image.jpg"))
            .unwrap();
        std::fs::write(
            root.join("mesh.obj"),
            "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n",
        )
        .unwrap();
        let entry = |id: &str, kind: &str, path: &str| json!({"id":id,"kind":kind,"projectPath":path,"sourceHash":format!("{:x}",Sha256::digest(std::fs::read(root.join(path)).unwrap()))});
        let png = entry("fixture:png", "image", "image.png");
        let jpeg = entry("fixture:jpeg", "image", "image.jpg");
        let mesh = entry("fixture:mesh", "mesh", "mesh.obj");
        let program = json!({"version":"native-player/9","resources":[mesh,png,jpeg]});
        let counts = validate(&program, &root).unwrap();
        assert_eq!((counts.meshes, counts.images), (1, 2));
        for version in ["native-player/11", "native-player/12", "native-player/13",
                        "native-player/14", "native-player/15", "native-player/16"] {
            let mut later = program.clone();
            later["version"] = json!(version);
            let counts = validate(&later, &root).unwrap();
            assert_eq!((counts.meshes, counts.images), (1, 2), "{version}");
            assert_eq!(crate::native_audio_validation::validate(&later, &root).unwrap(), 0);
            for (index, path) in [(0, "missing.obj"), (1, "missing.png")] {
                let mut incomplete = later.clone();
                incomplete["resources"][index]["projectPath"] = json!(path);
                assert!(validate(&incomplete, &root).is_err(), "{version} {path}");
            }
        }
        let mut wrong = program.clone();
        wrong["resources"][1]["sourceHash"] = json!("0".repeat(64));
        assert!(
            validate(&wrong, &root)
                .err()
                .unwrap()
                .contains("HASH_MISMATCH")
        );
        wrong = program.clone();
        wrong["resources"][1]["projectPath"] = json!("missing.png");
        assert!(
            validate(&wrong, &root)
                .err()
                .unwrap()
                .contains("NATIVE_RESOURCE_MISSING")
        );
        wrong = program.clone();
        wrong["resources"][1]["projectPath"] = json!("../image.png");
        assert!(validate(&wrong, &root).is_err());
        let mut inactive = program.clone();
        inactive["version"] = json!("native-player/10");
        inactive["scene_catalog"] = json!({"fixture:other":{"native":{"version":"native-player/9","resources":[program["resources"][1]]}}});
        assert_eq!(validate(&inactive, &root).unwrap().images, 2);
        inactive["scene_catalog"]["fixture:other"]["native"]["resources"][0]["sourceHash"] =
            json!("1".repeat(64));
        assert_eq!(
            validate(&inactive, &root).err().unwrap(),
            "NATIVE_SCENE_RESOURCE_CONFLICT"
        );
        std::fs::write(
            root.join("image.png"),
            br#"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>"#,
        )
        .unwrap();
        let corrupt = json!({"version":"native-player/9","resources":[entry("fixture:png","image","image.png")]});
        assert!(
            validate(&corrupt, &root)
                .err()
                .unwrap()
                .contains("FORMAT_INVALID")
        );
        std::fs::copy(root.join("image.jpg"), root.join("image.png")).unwrap();
        let mismatch = json!({"version":"native-player/9","resources":[entry("fixture:png","image","image.png")]});
        assert!(
            validate(&mismatch, &root)
                .err()
                .unwrap()
                .contains("FORMAT_MISMATCH")
        );
        image::RgbaImage::new(4097, 1)
            .save(root.join("image.png"))
            .unwrap();
        let dimension = json!({"version":"native-player/9","resources":[entry("fixture:png","image","image.png")]});
        assert!(
            validate(&dimension, &root)
                .err()
                .unwrap()
                .contains("BUDGET_EXCEEDED")
        );
        let huge = std::fs::File::create(root.join("huge.png")).unwrap();
        huge.set_len(64 * 1024 * 1024 + 1).unwrap();
        drop(huge);
        let huge = json!({"version":"native-player/9","resources":[{"id":"fixture:huge","kind":"image","projectPath":"huge.png","sourceHash":"a".repeat(64)}]});
        assert_eq!(
            validate(&huge, &root).err().unwrap(),
            "NATIVE_RESOURCE_FILE_BUDGET"
        );
        let resources:Vec<_>=(0..5).map(|i| {
            let path=format!("capacity-{i}.png");let file=std::fs::File::create(root.join(&path)).unwrap();file.set_len(64*1024*1024).unwrap();
            json!({"id":format!("fixture:capacity-{i}"),"kind":"image","projectPath":path,"sourceHash":"a".repeat(64)})
        }).collect();
        assert_eq!(
            validate(
                &json!({"version":"native-player/9","resources":resources}),
                &root
            )
            .err()
            .unwrap(),
            "NATIVE_RESOURCE_PROJECT_BUDGET"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
