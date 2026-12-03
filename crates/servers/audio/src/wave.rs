//! Audio WAV admission and decode, executed on a CPU resource job.
use crate::decode::{MAX_INPUT_BYTES, decode_with_layout};
use ai_game_platform_api::files::{Files, ReadStream};
use std::{ops::Range, path::Path};
use symphonia::core::formats::Packet;
pub const MAX_DECODED_BYTES: u64 = 64 * 1024 * 1024;
pub const MAX_TOTAL_DECODED_BYTES: u64 = 256 * 1024 * 1024;

pub(crate) struct WaveLayout {
    data: Range<usize>,
    block_align: usize,
    pub(crate) decoded_bytes: u64,
}

impl WaveLayout {
    pub(crate) fn packets<'a>(
        &self,
        bytes: &'a [u8],
        track: u32,
        max_frames: usize,
    ) -> impl Iterator<Item = Packet> + 'a {
        let block_align = self.block_align;
        bytes[self.data.clone()]
            .chunks(max_frames * block_align)
            .enumerate()
            .map(move |(index, encoded)| {
                let timestamp = (index * max_frames) as u64;
                let frames = (encoded.len() / block_align) as u64;
                Packet::new_from_slice(track, timestamp, frames, encoded)
            })
    }
}

pub fn wave_container(bytes: &[u8]) -> Result<u64, String> {
    wave_layout(bytes).map(|layout| layout.decoded_bytes)
}

pub(crate) fn wave_layout(bytes: &[u8]) -> Result<WaveLayout, String> {
    if bytes.get(..4) != Some(b"RIFF")
        || bytes.get(8..12) != Some(b"WAVE")
        || bytes
            .get(4..8)
            .map(|size| u64::from(u32::from_le_bytes(size.try_into().unwrap())) + 8)
            != Some(bytes.len() as u64)
    {
        return Err("NATIVE_AUDIO_WAVE_CONTAINER".into());
    }
    let mut offset = 12usize;
    let mut format = false;
    let mut data = None;
    let mut block_align = 0u32;
    let mut sample_rate = 0u32;
    let mut channels = 0u32;
    while offset < bytes.len() {
        let header = bytes
            .get(offset..offset + 8)
            .ok_or("NATIVE_AUDIO_WAVE_CONTAINER")?;
        let size = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
        let end = offset
            .checked_add(8)
            .and_then(|v| v.checked_add(size))
            .ok_or("NATIVE_AUDIO_WAVE_CONTAINER")?;
        if end > bytes.len() {
            return Err("NATIVE_AUDIO_WAVE_CONTAINER".into());
        }
        match &header[..4] {
            b"fmt " => {
                if format || size < 16 {
                    return Err("NATIVE_AUDIO_WAVE_CONTAINER".into());
                }
                let fields = &bytes[offset + 8..end];
                channels = u32::from(u16::from_le_bytes(fields[2..4].try_into().unwrap()));
                sample_rate = u32::from_le_bytes(fields[4..8].try_into().unwrap());
                let byte_rate = u32::from_le_bytes(fields[8..12].try_into().unwrap());
                block_align = u32::from(u16::from_le_bytes(fields[12..14].try_into().unwrap()));
                let bits = u32::from(u16::from_le_bytes(fields[14..16].try_into().unwrap()));
                if !(1..=2).contains(&channels)
                    || !(8000..=192000).contains(&sample_rate)
                    || !(8..=64).contains(&bits)
                    || bits % 8 != 0
                {
                    return Err("AUDIO_FORMAT_UNSUPPORTED".into());
                }
                if block_align != channels * bits / 8 || byte_rate != sample_rate * block_align {
                    return Err("NATIVE_AUDIO_WAVE_ALIGNMENT".into());
                }
                format = true;
            }
            b"data" => {
                if data.is_some() || !format {
                    return Err("NATIVE_AUDIO_WAVE_CONTAINER".into());
                }
                if size % block_align as usize != 0 {
                    return Err("NATIVE_AUDIO_WAVE_ALIGNMENT".into());
                }
                data = Some(offset + 8..end);
            }
            _ => {}
        }
        offset = end
            .checked_add(size % 2)
            .ok_or("NATIVE_AUDIO_WAVE_CONTAINER")?;
        if offset > bytes.len() {
            return Err("NATIVE_AUDIO_WAVE_CONTAINER".into());
        }
    }
    let data = data.ok_or("NATIVE_AUDIO_WAVE_CONTAINER")?;
    let frames = (data.len() / block_align as usize) as u64;
    if frames > u64::from(sample_rate) * 601 {
        return Err("AUDIO_DURATION_EXCEEDED".into());
    }
    Ok(WaveLayout {
        data,
        block_align: block_align as usize,
        decoded_bytes: frames * u64::from(channels) * 4,
    })
}

/// Cold-path resource admission shared by verification and async residency.
/// The decoded-output budget is checked before allocating PCM storage.
pub fn read_wave<F: Files<Path = Path, PathBuf = std::path::PathBuf>>(
    root: &Path,
    project_path: &str,
    expected: &str,
    budget: u64,
) -> Result<(Vec<u8>, u64), String> {
    ai_game_resources::identity::validate_hash(expected)?;
    let canonical_root = F::canonicalize(root).map_err(|e| format!("NATIVE_AUDIO_ROOT: {e}"))?;
    let path = F::canonicalize(&root.join(project_path))
        .map_err(|e| format!("NATIVE_AUDIO_READ: {project_path}: {e}"))?;
    if !path.starts_with(&canonical_root) {
        return Err(format!("NATIVE_AUDIO_PATH_ESCAPE: {project_path}"));
    }
    let file = ai_game_resources::source::open::<F>(&path)
        .map_err(|e| format!("NATIVE_AUDIO_READ: {project_path}: {e}"))?;
    let metadata = file
        .metadata()
        .map_err(|e| format!("NATIVE_AUDIO_READ: {project_path}: {e}"))?;
    if !metadata.is_file() || metadata.len() > MAX_INPUT_BYTES as u64 {
        return Err(format!("AUDIO_SIZE_INVALID: {project_path}"));
    }
    let bytes = ai_game_resources::source::read_stream(file, MAX_INPUT_BYTES, 0, || false)
        .map_err(|error| match error {
            ai_game_resources::source::Error::Io(error) => {
                format!("NATIVE_AUDIO_READ: {project_path}: {error}")
            }
            _ => format!("AUDIO_SIZE_INVALID: {project_path}"),
        })?;
    ai_game_resources::source::verify(&bytes, expected)
        .map_err(|_| format!("RESOURCE_CONTENT_HASH_MISMATCH: {project_path}"))?;
    // The catalog says WAV. Do not let automatic codec probing silently
    // accept another format merely because the file has a .wav suffix.
    let decoded_bytes = wave_container(&bytes).map_err(|e| format!("{e}: {project_path}"))?;
    if decoded_bytes > budget {
        return Err(format!("AUDIO_DECODED_BUDGET_EXCEEDED: {project_path}"));
    }
    Ok((bytes, decoded_bytes))
}

pub fn decode_wave(
    bytes: Vec<u8>,
    decoded_bytes: u64,
    budget: u64,
    visit: impl FnMut(&[f32], u32, usize, u64),
) -> Result<crate::decode::AudioInspection, String> {
    let result = decode_with_layout(bytes, budget, Some(decoded_bytes), visit)?;
    if !result.codec.starts_with("pcm") {
        return Err("NATIVE_AUDIO_CODEC_UNSUPPORTED".into());
    }
    if result.decoded_samples * 4 != decoded_bytes {
        return Err("NATIVE_AUDIO_SAMPLE_COUNT".into());
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chunk(wave: &mut Vec<u8>, name: &[u8; 4], data: &[u8]) {
        wave.extend_from_slice(name);
        wave.extend_from_slice(&(data.len() as u32).to_le_bytes());
        wave.extend_from_slice(data);
        if data.len() % 2 != 0 {
            wave.push(0);
        }
    }

    fn riff(format: u16, channels: u16, bits: u16, data: &[u8]) -> Vec<u8> {
        let rate = 48_000u32;
        let align = channels * bits / 8;
        let mut wave = b"RIFF\0\0\0\0WAVE".to_vec();
        let mut fmt = Vec::new();
        fmt.extend_from_slice(&format.to_le_bytes());
        fmt.extend_from_slice(&channels.to_le_bytes());
        fmt.extend_from_slice(&rate.to_le_bytes());
        fmt.extend_from_slice(&(rate * u32::from(align)).to_le_bytes());
        fmt.extend_from_slice(&align.to_le_bytes());
        fmt.extend_from_slice(&bits.to_le_bytes());
        chunk(&mut wave, b"fmt ", &fmt);
        chunk(&mut wave, b"JUNK", &[7; 13]);
        chunk(&mut wave, b"data", data);
        chunk(&mut wave, b"JUNK", &[0xff; 9]);
        let size = (wave.len() as u32 - 8).to_le_bytes();
        wave[4..8].copy_from_slice(&size);
        wave
    }

    #[test]
    fn stereo_pcm_crosses_stream_buffers_and_visits_each_frame_once() {
        let frames = 96_001usize;
        let samples: Vec<i16> = (0..frames * 2).map(|i| (i * 337) as i16).collect();
        let data: Vec<_> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let wave = riff(1, 2, 16, &data);
        let expected = wave_container(&wave).unwrap();
        let mut visited = 0;
        let report = decode_wave(wave, expected, expected, |chunk, rate, channels, offset| {
            assert_eq!((rate, channels, offset), (48_000, 2, visited as u64 / 2));
            for &value in chunk {
                assert_eq!(value, f32::from(samples[visited]) / 32_768.0);
                visited += 1;
            }
        })
        .unwrap();
        assert_eq!(visited, samples.len());
        assert_eq!(report.decoded_samples, samples.len() as u64);
    }

    #[test]
    fn fixed_pcm_checks_range_metadata_budget_and_float_samples() {
        let samples = [-1.0f32, -0.25, 0.0, 0.5, 1.0];
        let data: Vec<_> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
        let wave = riff(3, 1, 32, &data);
        let mut visited = Vec::new();
        let result = decode_wave(wave.clone(), 20, 20, |chunk, _, _, _| {
            visited.extend_from_slice(chunk)
        })
        .unwrap();
        assert_eq!(
            (result.decoded_samples, visited.as_slice()),
            (5, samples.as_slice())
        );
        let no_delivery =
            |_: &[f32], _: u32, _: usize, _: u64| panic!("unexpected sample delivery");
        assert_eq!(
            decode_wave(wave.clone(), 16, 20, no_delivery).unwrap_err(),
            "NATIVE_AUDIO_SAMPLE_COUNT"
        );
        assert_eq!(
            decode_wave(wave.clone(), 20, 19, no_delivery).unwrap_err(),
            "AUDIO_DECODED_BUDGET_EXCEEDED"
        );
        assert_eq!(
            decode_wave(riff(1, 2, 16, &[0; 5]), 4, 20, no_delivery).unwrap_err(),
            "NATIVE_AUDIO_WAVE_ALIGNMENT"
        );
        let mut truncated = wave;
        truncated.pop();
        assert_eq!(
            decode_wave(truncated, 20, 20, no_delivery).unwrap_err(),
            "NATIVE_AUDIO_WAVE_CONTAINER"
        );
    }
}
