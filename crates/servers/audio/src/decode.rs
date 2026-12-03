//! Bounded, device-free media inspection using the Player's codec backend.
use serde::Serialize;
use std::{
    io::Cursor,
    sync::Arc,
    time::{Duration, Instant},
};
use symphonia::core::{
    audio::SampleBuffer,
    codecs::{CODEC_TYPE_NULL, DecoderOptions},
    errors::Error,
    formats::FormatOptions,
    io::{MediaSourceStream, MediaSourceStreamOptions},
    meta::MetadataOptions,
    probe::Hint,
};

pub const MAX_INPUT_BYTES: usize = 25 * 1024 * 1024;

/// The codec probe and WAV packet iterator share one immutable input allocation.
#[derive(Clone)]
struct EncodedAudio(Arc<Vec<u8>>);

impl AsRef<[u8]> for EncodedAudio {
    fn as_ref(&self) -> &[u8] {
        &self.0
    }
}

#[cfg(any(test, feature = "inspection"))]
pub mod counters {
    thread_local! { static DECODES: std::cell::Cell<u64> = const { std::cell::Cell::new(0) }; }
    pub fn reset() {
        DECODES.set(0);
    }
    pub fn calls() -> u64 {
        DECODES.get()
    }
    pub(super) fn begin() {
        DECODES.set(DECODES.get() + 1);
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioInspection {
    pub kind: &'static str,
    pub codec: String,
    pub duration_ms: u64,
    pub sample_rate_hz: u32,
    pub channels: usize,
    pub decoded_samples: u64,
    pub peak: f64,
    pub rms: f64,
}

pub fn inspect_audio(bytes: Vec<u8>) -> Result<AudioInspection, String> {
    decode_audio(bytes, |_, _, _, _| {})
}

pub fn decode_audio(
    bytes: Vec<u8>,
    mut visit: impl FnMut(&[f32], u32, usize, u64),
) -> Result<AudioInspection, String> {
    decode_audio_with_budget(bytes, u64::MAX, |samples, rate, channels, offset| {
        visit(samples, rate, channels, offset);
    })
}

/// The limit covers interleaved f32 output, independently of encoded file size.
/// Check before conversion/visitor delivery; callers never accumulate over budget.
pub fn decode_audio_with_budget(
    bytes: Vec<u8>,
    max_decoded_bytes: u64,
    visit: impl FnMut(&[f32], u32, usize, u64),
) -> Result<AudioInspection, String> {
    decode_with_layout(bytes, max_decoded_bytes, None, visit)
}

pub(crate) fn decode_with_layout(
    bytes: Vec<u8>,
    max_decoded_bytes: u64,
    required_wave_bytes: Option<u64>,
    visit: impl FnMut(&[f32], u32, usize, u64),
) -> Result<AudioInspection, String> {
    ai_game_resources::resource_decode_cost::measure(
        "audio-decode",
        bytes.len(),
        || decode_audio_with_budget_inner(bytes, max_decoded_bytes, required_wave_bytes, visit),
        |value| (value.decoded_samples * 4, value.decoded_samples),
    )
}

fn decode_audio_with_budget_inner(
    bytes: Vec<u8>,
    max_decoded_bytes: u64,
    required_wave_bytes: Option<u64>,
    mut visit: impl FnMut(&[f32], u32, usize, u64),
) -> Result<AudioInspection, String> {
    #[cfg(any(test, feature = "inspection"))]
    counters::begin();
    if bytes.is_empty() || bytes.len() > MAX_INPUT_BYTES {
        return Err("AUDIO_SIZE_INVALID: input must be 1 byte to 25 MiB".into());
    }
    let start = Instant::now();
    let layout = if let Some(expected) = required_wave_bytes {
        let layout = crate::wave::wave_layout(&bytes)?;
        if layout.decoded_bytes != expected {
            return Err("NATIVE_AUDIO_SAMPLE_COUNT".into());
        }
        Some(layout)
    } else if bytes.starts_with(b"RIFF") {
        crate::wave::wave_layout(&bytes).ok()
    } else {
        None
    };
    let bytes = EncodedAudio(Arc::new(bytes));
    let media = MediaSourceStream::new(
        Box::new(Cursor::new(bytes.clone())),
        MediaSourceStreamOptions::default(),
    );
    let mut format = symphonia::default::get_probe()
        .format(
            &Hint::new(),
            media,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|_| "AUDIO_DECODE_FAILED: unsupported or malformed container")?
        .format;
    let track = format
        .tracks()
        .iter()
        .find(|track| track.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or("AUDIO_TRACK_MISSING")?;
    let track_id = track.id;
    let codecs = symphonia::default::get_codecs();
    let codec = codecs
        .get_codec(track.codec_params.codec)
        .ok_or("AUDIO_CODEC_UNSUPPORTED")?
        .short_name
        .to_owned();
    let mut decoder = codecs
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|_| "AUDIO_CODEC_UNSUPPORTED")?;
    // Fixed-frame PCM already has authoritative chunk boundaries in the RIFF
    // layout. Keep header interpretation and sample conversion with Symphonia.
    // Other supported media retain the format reader's packetization.
    let wave = layout.filter(|_| codec.starts_with("pcm"));
    let max_frames = track
        .codec_params
        .max_frames_per_packet
        .unwrap_or(1152)
        .clamp(1, 1152);
    let mut pcm_packets = wave
        .as_ref()
        .map(|layout| layout.packets(bytes.as_ref(), track_id, max_frames as usize));
    let mut rate = 0;
    let mut channels = 0;
    let mut samples = 0_u64;
    let mut peak = 0.0_f64;
    let mut squares = 0.0;
    loop {
        if start.elapsed() > Duration::from_secs(15) {
            return Err("AUDIO_DECODE_TIMEOUT".into());
        }
        let packet = if let Some(packets) = pcm_packets.as_mut() {
            let Some(packet) = packets.next() else { break };
            packet
        } else {
            match format.next_packet() {
                Ok(packet) => packet,
                Err(Error::IoError(error)) if error.kind() == std::io::ErrorKind::UnexpectedEof => {
                    break;
                }
                Err(_) => return Err("AUDIO_DECODE_FAILED: malformed packet".into()),
            }
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = decoder
            .decode(&packet)
            .map_err(|_| "AUDIO_DECODE_FAILED: corrupt audio frame")?;
        if pcm_packets.is_some() && decoded.frames() as u64 != packet.dur() {
            return Err("NATIVE_AUDIO_SAMPLE_COUNT".into());
        }
        let spec = *decoded.spec();
        let count = spec.channels.count();
        if !(8_000..=192_000).contains(&spec.rate) || !(1..=2).contains(&count) {
            return Err("AUDIO_FORMAT_UNSUPPORTED: expected mono/stereo at 8–192 kHz".into());
        }
        if samples > 0 && (rate != spec.rate || channels != count) {
            return Err("AUDIO_FORMAT_CHANGED".into());
        }
        rate = spec.rate;
        channels = count;
        if decoded.capacity() > 192_000 {
            return Err("AUDIO_FRAME_TOO_LARGE".into());
        }
        let next_samples = samples
            .checked_add(
                (decoded.frames() as u64)
                    .checked_mul(count as u64)
                    .ok_or("AUDIO_DECODED_BUDGET_EXCEEDED")?,
            )
            .ok_or("AUDIO_DECODED_BUDGET_EXCEEDED")?;
        if next_samples
            .checked_mul(4)
            .is_none_or(|bytes| bytes > max_decoded_bytes)
        {
            return Err("AUDIO_DECODED_BUDGET_EXCEEDED".into());
        }
        if next_samples > u64::from(rate) * channels as u64 * 601 {
            return Err(
                "AUDIO_DURATION_EXCEEDED: maximum 601 seconds including codec padding".into(),
            );
        }
        let mut buffer = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        buffer.copy_interleaved_ref(decoded);
        for &sample in buffer.samples() {
            if !sample.is_finite() {
                return Err("AUDIO_SAMPLE_INVALID".into());
            }
            let sample = f64::from(sample);
            peak = peak.max(sample.abs());
            squares += sample * sample;
        }
        visit(buffer.samples(), rate, channels, samples / channels as u64);
        samples = next_samples;
    }
    if samples == 0 || rate == 0 || channels == 0 {
        return Err("AUDIO_EMPTY".into());
    }
    Ok(AudioInspection {
        kind: "audio",
        codec,
        duration_ms: samples * 1000 / (u64::from(rate) * channels as u64),
        sample_rate_hz: rate,
        channels,
        decoded_samples: samples,
        peak,
        rms: (squares / samples as f64).sqrt(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_and_fake_mp3_are_not_media() {
        assert!(inspect_audio(vec![]).is_err());
        assert!(inspect_audio(b"ID3P29-DETERMINISTIC-AUDIO".to_vec()).is_err());
        assert!(inspect_audio(vec![0; MAX_INPUT_BYTES + 1]).is_err());
    }
    #[test]
    fn measured_mp3_metadata_is_not_the_request_duration() {
        let hex = include_str!("../../../player/tests/fixtures/tone.mp3.hex")
            .split_whitespace()
            .collect::<String>();
        let bytes = (0..hex.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
            .collect();
        let report = inspect_audio(bytes).unwrap();
        assert_eq!(report.codec, "mp3");
        assert_eq!(report.sample_rate_hz, 44_100);
        assert_eq!(report.channels, 1);
        assert!((100..=160).contains(&report.duration_ms));
        assert!(report.peak > 0.1 && report.rms > 0.05);
    }
}
