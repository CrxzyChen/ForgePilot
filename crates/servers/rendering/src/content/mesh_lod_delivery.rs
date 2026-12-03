//! Optional build-time render geometry. Source catalogs and World save identities always name the authored GLB.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    io::Read,
    path::{Path, PathBuf},
    sync::Arc,
};

#[derive(Clone, Debug, Deserialize)]
#[serde(transparent)]
pub struct Selection {
    delivery: Delivery,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "version", deny_unknown_fields)]
enum Delivery {
    #[serde(rename = "static-mesh-lod-delivery/1")]
    Geometry { models: Vec<Model> },
    #[serde(rename = "static-mesh-lod-delivery/2")]
    Paired { models: Vec<Model>, handoffs: Vec<Handoff> },
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Handoff {
    object: String,
    source_hashes: [String; 2],
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Model {
    source_hash: String,
    source_bytes: usize,
    output_hash: String,
    output_bytes: usize,
    delta_bytes: usize,
}
pub struct Index {
    root: PathBuf,
    by_size: BTreeMap<usize, BTreeMap<String, Model>>,
    // File bytes may be shared across objects. Only the selected object's
    // two exact admitted GLB revisions can hand off to one another.
    handoffs: BTreeMap<String, BTreeMap<String, Arc<[String; 2]>>>,
}
pub type Context = Option<Arc<Index>>;
const LIMIT: usize = 64 * 1024 * 1024;
fn digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
pub fn open(root: &Path, selection: Option<&Selection>) -> Result<Context, String> {
    let Some(s) = selection else { return Ok(None) };
    let (models, pairs) = match &s.delivery {
        Delivery::Geometry { models } if !models.is_empty() => (models, &[][..]),
        Delivery::Paired { models, handoffs } if (1..=512).contains(&handoffs.len()) => {
            (models, handoffs.as_slice())
        }
        _ => return Err("MESH_LOD_SELECTION".into()),
    };
    if models.len() > 1024 {
        return Err("MESH_LOD_SELECTION".into());
    }
    let mut handoffs = BTreeMap::<_, BTreeMap<_, _>>::new();
    for pair in pairs {
        if pair.object.is_empty() || pair.object.len() > 256 || pair.source_hashes[0] == pair.source_hashes[1] {
            return Err("MESH_LOD_HANDOFF".into());
        }
        let [first, second] = &pair.source_hashes;
        let keys = Arc::new([
            crate::static_mesh_gpu::versioned_key("model.glb", first)?,
            crate::static_mesh_gpu::versioned_key("model.glb", second)?,
        ]);
        let by_mesh = handoffs.entry(pair.object.clone()).or_default();
        for key in keys.iter() {
            if by_mesh.insert(key.clone(), Arc::clone(&keys)).is_some() {
                return Err("MESH_LOD_HANDOFF".into());
            }
        }
    }
    let mut by_size: BTreeMap<usize, BTreeMap<String, Model>> = BTreeMap::new();
    for m in models {
        if !digest(&m.source_hash)
            || !digest(&m.output_hash)
            || !(28..=LIMIT).contains(&m.source_bytes)
            || !(28..=LIMIT).contains(&m.output_bytes)
            || !(28..=m.output_bytes).contains(&m.delta_bytes)
            || by_size
                .entry(m.source_bytes)
                .or_default()
                .insert(m.source_hash.clone(), m.clone())
                .is_some()
        {
            return Err("MESH_LOD_SELECTION".into());
        }
    }
    Ok(Some(Arc::new(Index {
        root: root.join("render-lod"),
        by_size,
        handoffs,
    })))
}
thread_local! {static CURRENT:RefCell<Context>=const{RefCell::new(None)};}
/// Lookup during conversion of a changed static draw. Residency and the
/// actual transition remain with the native two-resource handoff.
pub(crate) fn handoff_keys(object: Option<&str>, active_key: &str) -> Option<Vec<String>> {
    CURRENT.with_borrow(|context| {
        let keys = context.as_ref()?.handoffs.get(object?)?.get(active_key)?;
        Some(keys.to_vec())
    })
}
pub(crate) fn handoff_identity() -> std::sync::Weak<Index> {
    CURRENT.with_borrow(|context| {
        context.as_ref().filter(|i| !i.handoffs.is_empty()).map(Arc::downgrade).unwrap_or_default()
    })
}
pub struct Guard(Context, std::marker::PhantomData<std::rc::Rc<()>>);
pub fn capture() -> Context {
    CURRENT.with(|c| c.borrow().clone())
}
pub fn enter(context: Context) -> Guard {
    Guard(
        CURRENT.with(|c| c.replace(context)),
        std::marker::PhantomData,
    )
}
impl Drop for Guard {
    fn drop(&mut self) {
        CURRENT.with(|c| c.replace(self.0.take()));
    }
}
fn bin_start(b: &[u8]) -> Option<usize> {
    let length = u32::from_le_bytes(b.get(12..16)?.try_into().ok()?) as usize;
    let start = length.checked_add(28)?;
    (start <= b.len() && b.get(..4) == Some(b"glTF") && b.get(start - 4..start) == Some(b"BIN\0"))
        .then_some(start)
}
/// The delta contains the new JSON/header followed by additional triangle indices. The original embedded image
/// and vertex bytes are reused exactly. Verify the result before the ordinary model decoder sees any bytes.
pub fn materialize(source: &[u8]) -> Result<Option<Vec<u8>>, String> {
    let Some(index) = capture() else {
        return Ok(None);
    };
    let Some(group) = index.by_size.get(&source.len()) else {
        return Ok(None);
    };
    let source_hash = format!("{:x}", Sha256::digest(source));
    let Some(m) = group.get(&source_hash) else {
        return Ok(None);
    };
    let path = index.root.join(format!("{}.indices", m.output_hash));
    let file =
        ai_game_resources::source::open::<ai_game_platform_drivers::files::NativePackageFiles>(
            &path,
        )
        .map_err(|e| format!("MESH_LOD_IO: {e}"))?;
    let mut delta = Vec::with_capacity(m.delta_bytes);
    file.take(m.delta_bytes as u64 + 1)
        .read_to_end(&mut delta)
        .map_err(|e| format!("MESH_LOD_IO: {e}"))?;
    let original = bin_start(source).ok_or("MESH_LOD_SOURCE")?;
    let header = bin_start(&delta).ok_or("MESH_LOD_DELTA")?;
    if delta.len() != m.delta_bytes || delta.len() + source.len() - original != m.output_bytes {
        return Err("MESH_LOD_SIZE".into());
    }
    let mut out = Vec::with_capacity(m.output_bytes);
    out.extend_from_slice(&delta[..header]);
    out.extend_from_slice(&source[original..]);
    out.extend_from_slice(&delta[header..]);
    if format!("{:x}", Sha256::digest(&out)) != m.output_hash {
        return Err("MESH_LOD_HASH".into());
    }
    Ok(Some(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scripted_lod_is_scoped_to_object_and_both_exact_resources() {
        use serde_json::{from_value, json};
        let a = "a".repeat(64);
        let b = "b".repeat(64);
        let pair = json!({"object":"fixture:tree","sourceHashes":[a,b]});
        let doc = json!({"version":"static-mesh-lod-delivery/2","models":[],"handoffs":[pair]});
        let selection = from_value(doc.clone()).unwrap();
        let get = |object: &str, revision: &str| {
            let key = crate::static_mesh_gpu::versioned_key("fixture.glb", revision).unwrap();
            handoff_keys(Some(object), &key)
        };
        {
            let _guard = enter(open(Path::new("."), Some(&selection)).unwrap());
            let keys = get("fixture:tree", &a).unwrap();
            assert_eq!(keys.len(), 2);
            assert_eq!(get("fixture:tree", &b), Some(keys));
            assert!(get("fixture:house", &a).is_none());
            assert!(get("fixture:tree", &"c".repeat(64)).is_none());
        }
        assert!(get("fixture:tree", &a).is_none());
        let mut legacy = doc.clone();
        legacy["version"] = json!("static-mesh-lod-delivery/1");
        assert!(from_value::<Selection>(legacy).is_err());
        for invalid in [json!([]), json!([pair, pair]), json!([{"object":"tree","sourceHashes":[a,a]}]),
            json!([{"object":"tree","sourceHashes":[a,"stale"]}])] {
            let mut v = doc.clone();
            v["handoffs"] = invalid;
            assert!(open(Path::new("."), Some(&from_value(v).unwrap())).is_err());
        }
    }
    #[test]
    fn reconstructs_only_selected_source_and_rejects_corrupted_indices() {
        let mut source = vec![0u8; 32];
        source[..4].copy_from_slice(b"glTF");
        source[24..28].copy_from_slice(b"BIN\0");
        source[28..].copy_from_slice(b"mesh");
        let mut expected = source.clone();
        expected.extend_from_slice(b"face");
        let sha = |b: &[u8]| format!("{:x}", Sha256::digest(b));
        let digest = sha(&expected);
        let root = std::env::temp_dir().join(format!("lod-delta-test-{}", std::process::id()));
        std::fs::create_dir_all(root.join("render-lod")).unwrap();
        let path = root.join("render-lod").join(format!("{digest}.indices"));
        let mut delta = source[..28].to_vec();
        delta.extend_from_slice(b"face");
        std::fs::write(&path, &delta).unwrap();
        let selection = Selection {
            delivery: Delivery::Geometry {
                models: vec![Model {
                    source_hash: sha(&source),
                    source_bytes: 32,
                    output_hash: digest,
                    output_bytes: 36,
                    delta_bytes: 32,
                }],
            },
        };
        let _guard = enter(open(&root, Some(&selection)).unwrap());
        assert_eq!(materialize(&source).unwrap().unwrap(), expected);
        assert!(materialize(&[0; 32]).unwrap().is_none());
        delta[31] ^= 1;
        std::fs::write(&path, delta).unwrap();
        assert_eq!(materialize(&source).unwrap_err(), "MESH_LOD_HASH");
        std::fs::remove_file(path).unwrap();
    }
}
