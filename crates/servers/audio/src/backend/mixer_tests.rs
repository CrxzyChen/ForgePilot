use super::*;
use rodio::{Sink, Source, buffer::SamplesBuffer};
fn samples(channels: u16, rate: u32, offset: usize) -> SamplesBuffer {
    SamplesBuffer::new(
        channels,
        rate,
        (0..10001 * usize::from(channels))
            .map(|n| (((n + offset) * 17 % 1009) as f32 - 504.) / 1024.)
            .collect::<Vec<_>>(),
    )
}
#[test]
fn cpu_mixer_matches_original_pcm_order_resampling_and_channel_alignment() {
    for channels in [1, 2, 6] {
        for rate in [8000, 44100, 48000] {
            let (old, mut reference) = rodio::mixer::mixer(channels, rate);
            let (new, mut actual) = mixer(channels, rate);
            for step in 0..40000 {
                if [0, 1, 7, 129, 8193, 9999].contains(&step) {
                    for voice in 0..32 {
                        let source = samples(
                            if voice % 2 == 0 { 1 } else { 2 },
                            if voice % 3 == 0 { 48000 } else { 44100 },
                            voice,
                        );
                        old.add(source.clone());
                        new.add(source);
                    }
                }
                assert_eq!(
                    actual.next().map(f32::to_bits),
                    reference.next().map(f32::to_bits),
                    "{channels}/{rate}/{step}"
                );
                assert!(actual.current.len() <= actual.current.capacity());
                assert!(actual.scratch.is_empty());
            }
        }
    }
}
#[test]
fn legacy_sink_pcm_pause_gain_stop_keep_original_periodic_control() {
    let (old, mut reference) = rodio::mixer::mixer(2, 44100);
    let (new, mut actual) = mixer(2, 44100);
    let mut sinks = vec![];
    for voice in 0..32 {
        let original = Sink::connect_new(&old);
        let (extracted, queue) = Sink::new();
        new.add(queue);
        for sink in [&original, &extracted] {
            sink.pause();
            sink.set_volume(0.025);
            sink.append(samples(2, 48000, voice).repeat_infinite());
            sink.play();
        }
        sinks.push((original, extracted));
    }
    for sample in 0..24000 {
        if sample == 1111 {
            for (a, b) in &sinks {
                a.set_volume(0.075);
                b.set_volume(0.075);
            }
        }
        if sample == 3333 {
            for (a, b) in &sinks {
                a.pause();
                b.pause();
            }
        }
        if sample == 7777 {
            for (a, b) in &sinks {
                a.play();
                b.play();
            }
        }
        if sample == 10001 {
            for (a, b) in sinks.drain(..16) {
                a.stop();
                b.stop();
            }
        }
        if sample == 18001 {
            for (a, b) in sinks.drain(..) {
                a.stop();
                b.stop();
            }
        }
        assert_eq!(
            actual.next().map(f32::to_bits),
            reference.next().map(f32::to_bits),
            "sample {sample}"
        );
    }
}
#[test]
fn owner_prepares_all_mixer_growth_before_callback_and_retired_sources_release() {
    let (input, mut output) = mixer(2, 48000);
    for round in 0..24 {
        for voice in 0..128 {
            input.add(SamplesBuffer::new(2, 48000, vec![voice as f32; 8]));
        }
        let published = input.0.pending.lock().unwrap();
        let capacity = published
            .growth
            .as_ref()
            .map_or(output.current.capacity(), |(a, _)| a.capacity());
        assert!(capacity >= output.current.len() + published.sources.len());
        drop(published);
        for _ in 0..round % 2 {
            output.next();
        }
        for _ in 0..12 {
            output.next();
            assert_eq!(output.current.capacity(), capacity);
            assert_eq!(output.scratch.capacity(), capacity);
        }
        assert_eq!(input.0.count.load(Ordering::Acquire), 0);
        assert!(output.current.is_empty());
        assert!(input.0.pending.lock().unwrap().sources.is_empty());
    }
}
