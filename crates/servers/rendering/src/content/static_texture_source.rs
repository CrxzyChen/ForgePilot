//! Content identity for standalone sprite and material-override textures.
use ai_game_platform_api::files::Files;
use ai_game_platform_drivers::files::NativeFiles;
use ai_game_platform_drivers::files::NativePackageFiles;
use std::path::Path;

#[derive(Debug, Default, serde::Serialize)]
pub struct Work {
    pub read_attempts: u64,
    pub decoded_images: u64,
    pub gpu_uploads: u64,
    pub cache_hits: u64,
}

pub struct Decoded {
    pub pixels: Vec<u8>,
    pub dimensions: [u32; 2],
}

pub fn decode(
    path: &str,
    root: &Path,
    hash: Option<&str>,
    budget: u64,
    max_dimension: u32,
) -> Result<Decoded, String> {
    let bytes = read(path, root, hash)?;
    // The admitted PNG/JPEG extension and decoded format must agree. Do not
    // let the generic sprite reader's SVG sniffing widen the native catalog.
    let extension = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let expected = match extension.as_str() {
        "png" => Some(image::ImageFormat::Png),
        "jpg" | "jpeg" => Some(image::ImageFormat::Jpeg),
        _ => None,
    };
    if let Some(expected) = expected {
        if image::guess_format(&bytes).map_err(|_| "STATIC_TEXTURE_FORMAT_INVALID")? != expected {
            return Err("STATIC_TEXTURE_FORMAT_MISMATCH".into());
        }
    }
    let (pixels, dimensions) = crate::resource_decode_live::with_bytes(path, &bytes, hash, || {
        crate::content::image::decode_sprite_image_with_budget(
            &bytes,
            &root.join(path),
            budget.min(256 * 1024 * 1024),
            max_dimension.min(4096),
        )
    })?;
    Ok(Decoded { pixels, dimensions })
}

pub fn key(path: &str, hash: &str, filter: wgpu::FilterMode) -> Result<String, String> {
    crate::static_mesh_gpu::validate_hash(hash)?;
    let extension = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    Ok(format!("static-image/1:{extension}:{filter:?}:{hash}"))
}

pub fn read(path: &str, root: &Path, hash: Option<&str>) -> Result<Vec<u8>, String> {
    if let Some(hash) = hash {
        crate::static_mesh_gpu::validate_hash(hash)?;
    }
    let canonical_root = NativeFiles::canonicalize(root).map_err(|e| e.to_string())?;
    let target = NativeFiles::canonicalize(&canonical_root.join(path))
        .map_err(|e| format!("texture {path}: {e}"))?;
    if !target.starts_with(&canonical_root) {
        return Err("STATIC_TEXTURE_PATH_ESCAPE".into());
    }
    let bytes =
        ai_game_resources::source::read::<NativePackageFiles>(&target, 64 * 1024 * 1024, || false)
            .map_err(|error| match error {
                ai_game_resources::source::Error::Io(error) => error.to_string(),
                ai_game_resources::source::Error::Limit => {
                    "STATIC_TEXTURE_SOURCE_BUDGET_EXCEEDED".into()
                }
                _ => "RESOURCE_READ_CANCELLED".into(),
            })?;
    if let Some(hash) = hash {
        ai_game_resources::source::verify(&bytes, hash)
            .map_err(|_| "RESOURCE_CONTENT_HASH_MISMATCH")?;
    }
    Ok(bytes)
}
