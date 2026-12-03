//! Audio owns voices, legacy sink semantics and CPU mixing. Platform owns only
//! endpoint activation, PCM consumption and actual stream retirement.
use crate::{
    backend::{
        mixer::{self, Continuous, Mixer},
        rodio_cpu::Pcm,
    },
    device::{Backend, Endpoint, Signal},
    device_port::Device,
    residency::PcmSource,
    voices::Voices,
};
use ai_game_platform_api::audio::{self, OutputStream};
use rodio::Sink;
use std::collections::BTreeMap;
pub struct DeviceBackend<B>(pub B);
impl<B: audio::Backend> Backend for DeviceBackend<B> {
    type Output = SelectedStream<B::Stream>;
    fn inventory(&mut self) -> Result<Vec<audio::EndpointInfo>, String> {
        self.0.inventory()
    }
    fn create(&mut self, key: &str, signal: Signal) -> Result<Self::Output, String> {
        Ok(SelectedStream {
            stream: self.0.create(key, signal.clone())?,
            signal,
            voices: Voices::default(),
            mixer: None,
            graph: None,
            graph_selected: false,
        })
    }
}
pub struct SelectedStream<S: OutputStream> {
    stream: S,
    signal: Signal,
    voices: Voices,
    mixer: Option<Mixer>,
    graph: Option<crate::graph::Owner>,
    graph_selected: bool,
}
impl<S: OutputStream> SelectedStream<S> {
    /// Capability access for composition/inspection; no voice or CPU owner exposure.
    pub fn stream(&self) -> &S {
        &self.stream
    }
}
impl<S: OutputStream> Endpoint for SelectedStream<S> {
    fn activate(&mut self) -> Result<(), String> {
        self.stream.activate()?;
        let format = self.stream.format().ok_or("NATIVE_AUDIO_DEVICE_CONFIG")?;
        let (input, output) = mixer::mixer(format.channels, format.sample_rate);
        self.stream.attach(Box::new(Continuous(output)))?;
        self.mixer = Some(input);
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        self.voices.clear();
        if let Some(graph) = &mut self.graph { graph.clear(); graph.commit(); }
        self.stream.retire()?;
        self.graph = None;
        self.mixer = None;
        Ok(())
    }
}
impl<S: OutputStream> Device for SelectedStream<S> {
    fn flush_retirements(&mut self) { if let Some(graph) = &mut self.graph { graph.commit(); } }
    fn routing(&mut self, plan: Option<&crate::buses::RoutingPlan>) -> Result<(), String> {
        self.prepare()?;
        if let Some(plan) = plan {
            if let Some(graph) = &mut self.graph { graph.configure(plan)?; }
            else {
                let (graph, output) = crate::graph::create(plan, self.stream.format().ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?)?;
                self.mixer.as_ref().unwrap().add(output); self.graph = Some(graph);
            }
        } else if self.graph_selected { if let Some(graph) = &mut self.graph { graph.clear(); graph.commit(); } }
        self.graph_selected = plan.is_some(); Ok(())
    }
    fn voice_mix(&mut self, id: &str, mix: &crate::buses::VoiceMix) -> Result<(), String> {
        self.graph.as_mut().ok_or("NATIVE_AUDIO_GRAPH_UNSUPPORTED")?.mix(id, mix)
    }
    fn prepare(&mut self) -> Result<(), String> {
        if self.mixer.is_some() && self.signal.live() {
            Ok(())
        } else {
            Err("NATIVE_AUDIO_DEVICE_UNAVAILABLE".into())
        }
    }
    fn start(&mut self, id: &str, source: PcmSource, volume: f32) -> Result<(), String> {
        self.prepare()?;
        if self.graph_selected { return self.graph.as_mut().unwrap().start(id, source, volume); }
        self.voices.start(id, source, volume);
        Ok(())
    }
    fn stop(&mut self, id: &str) {
        if let Some(graph) = &mut self.graph { graph.stop(id); }
        self.voices.stop(id)
    }
    fn gain(&mut self, id: &str, volume: f32) {
        self.voices.gain(id, volume)
    }
    fn commit(&mut self) -> Result<(), String> {
        self.prepare()?;
        if let Some(graph) = &mut self.graph { graph.commit(); }
        let format = self
            .stream
            .format()
            .ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?;
        if let Some(batch) = self.voices.take(format.channels, format.sample_rate) {
            self.mixer.as_ref().unwrap().add(batch.0);
        }
        Ok(())
    }
}
#[derive(Default)]
pub struct LegacyStream<S: OutputStream> {
    stream: S,
    mixer: Option<Mixer>,
    sinks: BTreeMap<String, Sink>,
}
impl<S: OutputStream> Device for LegacyStream<S> {
    fn prepare(&mut self) -> Result<(), String> {
        if self.mixer.is_none() {
            self.stream.activate()?;
            let format = self
                .stream
                .format()
                .ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?;
            let (input, output) = mixer::mixer(format.channels, format.sample_rate);
            self.stream.attach(Box::new(Continuous(output)))?;
            self.mixer = Some(input);
        }
        Ok(())
    }
    fn start(&mut self, id: &str, source: PcmSource, volume: f32) -> Result<(), String> {
        self.prepare()?;
        self.stop(id);
        let (sink, queue) = Sink::new();
        self.mixer.as_ref().unwrap().add(queue);
        sink.pause();
        sink.set_volume(volume);
        sink.append(Pcm(source));
        sink.play();
        self.sinks.insert(id.into(), sink);
        Ok(())
    }
    fn stop(&mut self, id: &str) {
        if let Some(sink) = self.sinks.remove(id) {
            sink.stop();
        }
    }
    fn gain(&mut self, id: &str, volume: f32) {
        if let Some(sink) = self.sinks.get(id) {
            sink.set_volume(volume);
        }
    }
}
