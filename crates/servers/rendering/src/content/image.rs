//! Domain-owned implementation extracted from the former application root.
use crate::resource_decode_cost;
use std::path::Path;
pub fn decode_sprite_image(source: &[u8], path: &Path) -> Result<(Vec<u8>, [u32; 2]), String> {
    decode_sprite_image_with_budget(source, path, 256 * 1024 * 1024, 8192)
}

pub fn decode_sprite_image_with_budget(
    source: &[u8],
    path: &Path,
    budget: u64,
    max_dimension: u32,
) -> Result<(Vec<u8>, [u32; 2]), String> {
    resource_decode_cost::measure(
        "sprite-image-decode",
        source.len(),
        || decode_sprite_image_with_budget_inner(source, path, budget, max_dimension),
        |value| {
            (
                value.0.len() as u64,
                u64::from(value.1[0]) * u64::from(value.1[1]),
            )
        },
    )
}
pub fn decode_sprite_image_with_budget_inner(
    source: &[u8],
    path: &Path,
    budget: u64,
    max_dimension: u32,
) -> Result<(Vec<u8>, [u32; 2]), String> {
    let admit = |width: u32, height: u32| -> Result<(), String> {
        if width == 0
            || height == 0
            || width > max_dimension
            || height > max_dimension
            || u64::from(width)
                .checked_mul(u64::from(height))
                .and_then(|n| n.checked_mul(4))
                .is_none_or(|n| n > budget)
        {
            return Err(
                "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED: texture dimensions or RGBA payload".into(),
            );
        }
        Ok(())
    };
    let is_svg = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("svg"))
        || source
            .iter()
            .copied()
            .skip_while(u8::is_ascii_whitespace)
            .take(4)
            .eq(b"<svg".iter().copied());
    if is_svg {
        let options = resvg::usvg::Options {
            resources_dir: path.parent().map(Path::to_path_buf),
            ..resvg::usvg::Options::default()
        };
        let tree = resvg::usvg::Tree::from_data(source, &options)
            .map_err(|error| format!("failed to parse SVG sprite {}: {error}", path.display()))?;
        let size = tree.size().to_int_size();
        admit(size.width(), size.height())?;
        let mut pixmap = resvg::tiny_skia::Pixmap::new(size.width(), size.height())
            .ok_or_else(|| format!("SVG sprite has invalid dimensions: {}", path.display()))?;
        resvg::render(
            &tree,
            resvg::tiny_skia::Transform::default(),
            &mut pixmap.as_mut(),
        );
        return Ok((pixmap.data().to_vec(), [pixmap.width(), pixmap.height()]));
    }
    let reader = || {
        image::ImageReader::new(std::io::Cursor::new(source))
            .with_guessed_format()
            .map_err(|error| error.to_string())
    };
    let (width, height) = reader()?
        .into_dimensions()
        .map_err(|error| error.to_string())?;
    admit(width, height)?;
    let mut decoder = reader()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(max_dimension);
    limits.max_image_height = Some(max_dimension);
    limits.max_alloc = Some(256 * 1024 * 1024);
    decoder.limits(limits);
    let decoded = decoder
        .decode()
        .map_err(|error| format!("failed to decode sprite {}: {error}", path.display()))?
        .to_rgba8();
    let dimensions = [decoded.width(), decoded.height()];
    admit(dimensions[0], dimensions[1])?;
    Ok((decoded.into_raw(), dimensions))
}
