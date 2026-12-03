//! Device-free model texture inspection using the same codecs as the native Player.
use image::{DynamicImage, ImageDecoder, ImageFormat, Limits};
use serde::Serialize;
use std::io::Cursor;

pub const MAX_INPUT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelImageInspection {
    pub kind: &'static str,
    pub mime_type: &'static str,
    pub width: u32,
    pub height: u32,
    pub decoded_bytes: usize,
    pub has_transparency: bool,
}

pub fn decode_model_image(bytes: &[u8]) -> Result<(image::RgbaImage, &'static str), String> {
    decode_model_image_with_budget(bytes, 256 * 1024 * 1024)
}

pub fn decode_model_image_with_budget(
    bytes: &[u8],
    remaining_rgba_bytes: u64,
) -> Result<(image::RgbaImage, &'static str), String> {
    decode_with_limits(bytes, remaining_rgba_bytes, 4096, MAX_INPUT_BYTES)
}

fn decode_with_limits(
    bytes: &[u8],
    remaining_rgba_bytes: u64,
    max_dimension: u32,
    max_input_bytes: usize,
) -> Result<(image::RgbaImage, &'static str), String> {
    crate::resource_decode_cost::measure(
        "model-image-decode",
        bytes.len(),
        || decode_with_limits_inner(bytes, remaining_rgba_bytes, max_dimension, max_input_bytes),
        |value| {
            (
                value.0.as_raw().len() as u64,
                u64::from(value.0.width()) * u64::from(value.0.height()),
            )
        },
    )
}

fn decode_with_limits_inner(
    bytes: &[u8],
    remaining_rgba_bytes: u64,
    max_dimension: u32,
    max_input_bytes: usize,
) -> Result<(image::RgbaImage, &'static str), String> {
    let _image_cost = crate::render_timeline::resource_scope("image.decode-total");
    if bytes.is_empty() || bytes.len() > max_input_bytes {
        return Err("MODEL_IMAGE_SIZE_INVALID".into());
    }
    let format = image::guess_format(bytes).map_err(|_| "MODEL_IMAGE_FORMAT_INVALID")?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(max_dimension);
    limits.max_image_height = Some(max_dimension);
    // Decoder allocation accounting is best effort; dimension limits are strict.
    limits.max_alloc = Some(256 * 1024 * 1024);
    let error = |e: image::ImageError| format!("MODEL_IMAGE_DECODE_FAILED: {e}");
    let (decoded, mime_type) = match format {
        ImageFormat::Png => {
            if !bytes.ends_with(&[0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]) {
                return Err("MODEL_IMAGE_PNG_END_INVALID".into());
            }
            let decoder = image::codecs::png::PngDecoder::with_limits(Cursor::new(bytes), limits)
                .map_err(error)?;
            if decoder.is_apng().map_err(error)? {
                return Err("MODEL_IMAGE_ANIMATION_UNSUPPORTED".into());
            }
            (decode_pixels(decoder, remaining_rgba_bytes)?, "image/png")
        }
        ImageFormat::Jpeg => {
            if !bytes.ends_with(&[255, 217]) {
                return Err("MODEL_IMAGE_JPEG_END_INVALID".into());
            }
            let mut decoder =
                image::codecs::jpeg::JpegDecoder::new(Cursor::new(bytes)).map_err(error)?;
            decoder.set_limits(limits).map_err(error)?;
            (decode_pixels(decoder, remaining_rgba_bytes)?, "image/jpeg")
        }
        _ => return Err("MODEL_IMAGE_FORMAT_UNSUPPORTED".into()),
    };
    let rgba = {
        let _rgba_cost = crate::render_timeline::resource_scope("image.rgba-conversion");
        decoded.into_rgba8()
    };
    if rgba.width() == 0
        || rgba.height() == 0
        || rgba.width() > max_dimension
        || rgba.height() > max_dimension
    {
        return Err("MODEL_IMAGE_DIMENSIONS_INVALID".into());
    }
    Ok((rgba, mime_type))
}

fn decode_pixels(
    decoder: impl ImageDecoder,
    remaining_rgba_bytes: u64,
) -> Result<DynamicImage, String> {
    let _pixel_cost = crate::render_timeline::resource_scope("image.pixel-decode");
    let (width, height) = decoder.dimensions();
    let bytes = u64::from(width)
        .checked_mul(u64::from(height))
        .and_then(|pixels| pixels.checked_mul(4));
    if bytes.is_none_or(|bytes| bytes > remaining_rgba_bytes) {
        return Err("MODEL_IMAGE_DECODED_BUDGET_EXCEEDED".into());
    }
    #[cfg(test)]
    PIXEL_DECODES.with(|count| count.set(count.get() + 1));
    DynamicImage::from_decoder(decoder).map_err(|e| format!("MODEL_IMAGE_DECODE_FAILED: {e}"))
}

#[cfg(test)]
thread_local! { static PIXEL_DECODES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }

pub fn inspect_model_image(bytes: &[u8]) -> Result<ModelImageInspection, String> {
    let (rgba, mime_type) = decode_model_image(bytes)?;
    Ok(ModelImageInspection {
        kind: "model-image",
        mime_type,
        width: rgba.width(),
        height: rgba.height(),
        decoded_bytes: rgba.as_raw().len(),
        has_transparency: rgba.pixels().any(|pixel| pixel.0[3] != 255),
    })
}

pub const UI_V2_MAX_INPUT_BYTES: usize = 25 * 1024 * 1024;
pub const UI_V2_MAX_DECODED_BYTES: u64 = 64 * 1024 * 1024;

/// Shared UI2 admission/render decoder. Limits are distinct from existing model
/// image admission; callers account aggregate unique-resource residency first.
pub fn decode_ui_image_v2(
    bytes: &[u8],
    remaining_rgba_bytes: u64,
) -> Result<(image::RgbaImage, &'static str), String> {
    decode_with_limits(
        bytes,
        remaining_rgba_bytes.min(UI_V2_MAX_DECODED_BYTES),
        8192,
        UI_V2_MAX_INPUT_BYTES,
    )
    .map_err(|error| error.replacen("MODEL_IMAGE_", "NATIVE_UI_IMAGE_", 1))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiImageInspectionV2 {
    pub kind: &'static str,
    pub mime_type: &'static str,
    pub width: u32,
    pub height: u32,
    pub encoded_bytes: usize,
    pub decoded_bytes: usize,
}

pub fn inspect_ui_image_v2(
    bytes: &[u8],
    remaining_rgba_bytes: u64,
) -> Result<UiImageInspectionV2, String> {
    let (rgba, mime_type) = decode_ui_image_v2(bytes, remaining_rgba_bytes)?;
    Ok(UiImageInspectionV2 {
        kind: "ui-image/2",
        mime_type,
        width: rgba.width(),
        height: rgba.height(),
        encoded_bytes: bytes.len(),
        decoded_bytes: rgba.as_raw().len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ExtendedColorType, ImageEncoder};

    fn png(width: u32, pixels: &[u8]) -> Vec<u8> {
        let mut bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(pixels, width, 1, ExtendedColorType::Rgba8)
            .unwrap();
        bytes
    }

    #[test]
    fn png_jpeg_decode_without_window_or_device() {
        let bytes = png(2, &[255, 0, 0, 255, 0, 255, 0, 0]);
        let report = inspect_model_image(&bytes).unwrap();
        assert_eq!(
            (report.width, report.height, report.decoded_bytes),
            (2, 1, 8)
        );
        assert!(report.has_transparency);
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
            .encode(&[255, 0, 0, 0, 255, 0], 2, 1, ExtendedColorType::Rgb8)
            .unwrap();
        let report = inspect_model_image(&jpeg).unwrap();
        assert_eq!(report.mime_type, "image/jpeg");
        assert_eq!(report.decoded_bytes, 8);
        assert!(!report.has_transparency);
        assert!(inspect_model_image(&jpeg[..jpeg.len() - 2]).is_err());
    }

    #[test]
    fn malformed_and_oversized_images_rejected() {
        assert!(inspect_model_image(b"not an image").is_err());
        let bytes = png(1, &[0, 0, 0, 255]);
        assert!(inspect_model_image(&bytes[..bytes.len() - 12]).is_err());
        let oversized = png(4097, &vec![0; 4097 * 4]);
        assert!(inspect_model_image(&oversized).is_err());
    }

    #[test]
    fn remaining_image_budget_rejects_before_pixel_decode() {
        let png = png(2, &[255, 0, 0, 255, 0, 255, 0, 0]);
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
            .encode(&[255, 0, 0, 0, 255, 0], 2, 1, ExtendedColorType::Rgb8)
            .unwrap();
        for bytes in [&png, &jpeg] {
            let expected = decode_model_image(bytes).unwrap();
            PIXEL_DECODES.with(|count| count.set(0));
            assert_eq!(
                decode_model_image_with_budget(bytes, 7).unwrap_err(),
                "MODEL_IMAGE_DECODED_BUDGET_EXCEEDED"
            );
            assert_eq!(PIXEL_DECODES.with(std::cell::Cell::get), 0);
            assert_eq!(decode_model_image_with_budget(bytes, 8).unwrap(), expected);
            assert_eq!(PIXEL_DECODES.with(std::cell::Cell::get), 1);
        }
    }

    #[test]
    fn ui_v2_dimensions_and_remaining_budget_are_independent_of_model_v1() {
        let wide = png(8192, &vec![0; 8192 * 4]);
        assert!(inspect_model_image(&wide).is_err());
        PIXEL_DECODES.with(|count| count.set(0));
        assert_eq!(
            decode_ui_image_v2(&wide, 8192 * 4 - 1).unwrap_err(),
            "NATIVE_UI_IMAGE_DECODED_BUDGET_EXCEEDED"
        );
        assert_eq!(PIXEL_DECODES.with(std::cell::Cell::get), 0);
        let report = inspect_ui_image_v2(&wide, 8192 * 4).unwrap();
        assert_eq!(
            (report.width, report.height, report.decoded_bytes),
            (8192, 1, 32768)
        );
        assert_eq!(report.encoded_bytes, wide.len());
        assert_eq!(PIXEL_DECODES.with(std::cell::Cell::get), 1);
        let too_wide = png(8193, &vec![0; 8193 * 4]);
        assert!(inspect_ui_image_v2(&too_wide, UI_V2_MAX_DECODED_BYTES).is_err());
        assert!(inspect_ui_image_v2(&wide[..wide.len() - 12], UI_V2_MAX_DECODED_BYTES).is_err());
        assert!(
            inspect_ui_image_v2(&vec![0; UI_V2_MAX_INPUT_BYTES + 1], UI_V2_MAX_DECODED_BYTES)
                .is_err()
        );
    }
}
