//! Host-driven recording owner. PCM is external I/O, never deterministic World state.
use ai_game_platform_api::audio::{StreamFormat, input::*};
use std::{collections::VecDeque, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU8, Ordering}}};
const MAX_SECONDS:u32=10;
struct Buffer {
    samples:Mutex<VecDeque<f32>>, capacity:usize, channels:usize,
    active:AtomicBool, failure:AtomicU8, permit:InputPermit,
}
impl Buffer {
    fn reason(&self)->Option<InputFailure> { match self.failure.load(Ordering::Acquire) {
        0=>None,1=>Some(InputFailure::PermissionDenied),2=>Some(InputFailure::DeviceLost),3=>Some(InputFailure::Overflow),4=>Some(InputFailure::InvalidPcm),_=>Some(InputFailure::Retired),
    } }
    fn erase(&self) { let mut samples=self.samples.lock().unwrap(); samples.make_contiguous().fill(0.); samples.clear(); }
}
impl InputSink for Buffer {
    fn push(&self, samples:&[f32]) {
        if !self.active.load(Ordering::Acquire) { return; }
        if !self.permit.live() { self.fail(InputFailure::PermissionDenied); return; }
        if samples.len()>self.capacity { self.fail(InputFailure::Overflow); return; }
        if samples.len()%self.channels!=0 || samples.iter().any(|s|!s.is_finite()) { self.fail(InputFailure::InvalidPcm); return; }
        let Ok(mut ring)=self.samples.try_lock() else { self.fail(InputFailure::Overflow); return; };
        // Cancellation may have won after the first check, while acquiring storage.
        if !self.active.load(Ordering::Acquire)||!self.permit.live() { return; }
        if samples.len()>self.capacity-ring.len() { self.fail(InputFailure::Overflow); return; }
        ring.extend(samples.iter().map(|v|v.clamp(-1.,1.)));
    }
    fn fail(&self, reason:InputFailure) {
        if !self.active.load(Ordering::Acquire) { return; }
        let code=match reason {InputFailure::PermissionDenied=>1,InputFailure::DeviceLost=>2,InputFailure::Overflow=>3,InputFailure::InvalidPcm=>4,InputFailure::Retired=>5};
        let _=self.failure.compare_exchange(0,code,Ordering::AcqRel,Ordering::Acquire);
        self.active.store(false,Ordering::Release); self.permit.revoke();
    }
}
struct Recording<S:InputStream> {
    stream:S, buffer:Arc<Buffer>, format:StreamFormat, samples:Vec<f32>, limit:usize,
}
/// CPU-owned completed recording. No filesystem path, network or device handle.
pub struct RecordingClip { pub format:StreamFormat, pub samples:Vec<f32>, pub generation:u64 }
impl RecordingClip {
    pub fn wav_pcm16(&self)->Result<Vec<u8>,String> {
        let f=self.format;
        if !(1..=8).contains(&f.channels) || !(8000..=192000).contains(&f.sample_rate)
            || self.samples.len()>f.sample_rate as usize*f.channels as usize*MAX_SECONDS as usize
            || self.samples.len()%f.channels as usize!=0 || self.samples.iter().any(|s|!s.is_finite()) {
            return Err("NATIVE_AUDIO_RECORDING_INVALID".into());
        }
        let extended=f.channels>2;let header=if extended{68}else{44};
        let size=(self.samples.len()*2) as u32; let mut out=Vec::with_capacity(size as usize+header);
        out.extend(b"RIFF");out.extend((size+header as u32-8).to_le_bytes());out.extend(b"WAVEfmt ");
        out.extend((if extended{40u32}else{16}).to_le_bytes());out.extend((if extended{0xfffeu16}else{1}).to_le_bytes());
        out.extend(f.channels.to_le_bytes());out.extend(f.sample_rate.to_le_bytes());out.extend((f.sample_rate*u32::from(f.channels)*2).to_le_bytes());
        out.extend((f.channels*2).to_le_bytes());out.extend(16u16.to_le_bytes());
        if extended {
            out.extend(22u16.to_le_bytes());out.extend(16u16.to_le_bytes());
            out.extend(0u32.to_le_bytes()); // Discrete microphone channels; no speaker assignment.
            out.extend([1,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113]); // PCM subtype GUID.
        }
        out.extend(b"data");out.extend(size.to_le_bytes());
        for sample in &self.samples {out.extend(((sample.clamp(-1.,1.)*32767.).round() as i16).to_le_bytes());}
        Ok(out)
    }
}
impl Drop for RecordingClip {fn drop(&mut self){self.samples.fill(0.);}}
pub struct InputServer<B:InputBackend> { backend:B, recording:Option<Recording<B::Stream>>, generation:u64 }
impl<B:InputBackend> InputServer<B> {
    pub fn new(backend:B)->Self {Self{backend,recording:None,generation:0}}
    pub fn inventory(&mut self)->Result<Vec<ai_game_platform_api::audio::EndpointInfo>,String> {self.backend.inventory()}
    /// Small owner observation; no PCM or device handle crosses the Host boundary.
    pub fn recording(&self)->Option<(u64,StreamFormat,usize)> {
        self.recording.as_ref().map(|r|(self.generation,r.format,r.samples.len()/r.format.channels as usize))
    }
    pub fn begin(&mut self,key:&str,permit:InputPermit,seconds:u32)->Result<u64,String> {
        self.begin_buffered(key,permit,seconds,None)
    }
    /// Optional latency budget in frames, bounded by 2 seconds. Saturation fails closed.
    pub fn begin_buffered(&mut self,key:&str,permit:InputPermit,seconds:u32,buffer_frames:Option<u32>)->Result<u64,String> {
        // Switching first retires the prior generation, even when the next open fails.
        self.cancel()?;
        if !permit.live(){return Err("NATIVE_AUDIO_INPUT_PERMISSION_DENIED".into());}
        if !(1..=MAX_SECONDS).contains(&seconds){return Err("NATIVE_AUDIO_RECORDING_LIMIT".into());}
        let format=self.backend.format(key)?;
        if !(1..=8).contains(&format.channels)||!(8000..=192000).contains(&format.sample_rate){return Err("NATIVE_AUDIO_INPUT_FORMAT_UNSUPPORTED".into());}
        let next=self.generation.checked_add(1).ok_or("NATIVE_AUDIO_INPUT_GENERATION")?;
        let frames=buffer_frames.unwrap_or(format.sample_rate*2);
        if !(64..=format.sample_rate*2).contains(&frames){return Err("NATIVE_AUDIO_INPUT_BUFFER_LIMIT".into());}
        let capacity=frames as usize*format.channels as usize;
        let limit=format.sample_rate as usize*format.channels as usize*seconds as usize;
        let buffer=Arc::new(Buffer{samples:Mutex::new(VecDeque::with_capacity(capacity)),capacity,channels:format.channels as usize,active:AtomicBool::new(true),failure:AtomicU8::new(0),permit:permit.clone()});
        let samples=Vec::with_capacity(limit);
        let stream=match self.backend.start(key,format,permit.clone(),buffer.clone()) {Ok(s)=>s,Err(e)=>{permit.revoke();buffer.active.store(false,Ordering::Release);buffer.erase();return Err(e)}};
        self.generation=next;
        self.recording=Some(Recording{stream,buffer,format,samples,limit});
        Ok(next)
    }
    pub fn pump(&mut self)->Result<usize,String> {
        let r=self.recording.as_mut().ok_or("NATIVE_AUDIO_INPUT_NOT_RECORDING")?;
        if !r.buffer.permit.live()&&r.buffer.reason().is_none(){r.buffer.fail(InputFailure::PermissionDenied);}
        if let Some(reason)=r.buffer.reason(){return Err(format!("NATIVE_AUDIO_INPUT_FAILED:{reason:?}"));}
        if !r.buffer.active.load(Ordering::Acquire){return Err("NATIVE_AUDIO_INPUT_RETIRED".into());}
        let mut ring=r.buffer.samples.lock().unwrap();
        if ring.len()>r.limit-r.samples.len(){r.buffer.fail(InputFailure::Overflow);return Err("NATIVE_AUDIO_RECORDING_LIMIT".into());}
        r.samples.extend(ring.drain(..));
        Ok(r.samples.len()/r.format.channels as usize)
    }
    pub fn failure(&self)->Option<InputFailure> { self.recording.as_ref().and_then(|r|r.buffer.reason()) }
    pub fn finish(&mut self)->Result<RecordingClip,String> {
        self.pump()?;
        let r=self.recording.as_mut().ok_or("NATIVE_AUDIO_INPUT_NOT_RECORDING")?;
        r.buffer.active.store(false,Ordering::Release);
        r.buffer.permit.revoke();
        // Quiesce callbacks before taking the last complete interleaved block.
        r.stream.retire()?;
        let mut r=self.recording.take().unwrap();
        let reason=r.buffer.reason();
        let mut ring=r.buffer.samples.lock().unwrap();
        if reason.is_some()||ring.len()>r.limit-r.samples.len(){
            r.samples.fill(0.);ring.make_contiguous().fill(0.);ring.clear();
            return Err("NATIVE_AUDIO_INPUT_FINISH_FAILED".into());
        }
        r.samples.extend(ring.drain(..));
        Ok(RecordingClip{format:r.format,samples:r.samples,generation:self.generation})
    }
    pub fn cancel(&mut self)->Result<(),String> {
        if let Some(r)=self.recording.as_mut(){
            r.buffer.fail(InputFailure::Retired);r.buffer.permit.revoke();r.buffer.erase();r.samples.fill(0.);r.samples.clear();
            // Keep a failed stream owner, so switching cannot overlap it and close can retry.
            r.stream.retire()?;
        }
        self.recording=None;Ok(())
    }
}
impl<B:InputBackend> Drop for InputServer<B>{fn drop(&mut self){let _=self.cancel();}}

#[cfg(test)]
#[path="input_tests.rs"]
mod tests;
