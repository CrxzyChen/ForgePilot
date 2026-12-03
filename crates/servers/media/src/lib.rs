//! CPU media state. Platform owns capture; Rendering owns uploaded textures.
pub mod video;
use ai_game_core::media::{Frame,Origin};
use ai_game_platform_api::camera::{Backend,Endpoint,Format,Permit,Stream};
use std::sync::Arc;
enum Source<S:Stream> {
    Camera{key:String,format:Format,permit:Permit,stream:Option<S>,pixels:Vec<u8>,last:u64},
    Video{video:video::Video,start:u64,offset:u64,index:Option<usize>},
}
pub struct Media<B:Backend>{backend:B,source:Option<Source<B::Stream>>,generation:u64,sequence:u64,paused:bool,latest:Option<Frame>,frames:u64,overwritten:u64,status:&'static str}
impl<B:Backend> Media<B> {
    pub fn new(backend:B)->Self{Self{backend,source:None,generation:0,sequence:0,paused:false,latest:None,frames:0,overwritten:0,status:"idle"}}
    pub fn inventory(&mut self,permit:&Permit)->Result<Vec<Endpoint>,String>{if !permit.live(){return Err("CAMERA_PERMISSION_DENIED".into());}let result=self.backend.inventory()?;if result.len()>16{return Err("CAMERA_ENDPOINT_LIMIT".into());}Ok(result)}
    fn advance(&mut self)->Result<(),String>{self.generation=self.generation.checked_add(1).ok_or("MEDIA_GENERATION_EXHAUSTED")?;self.sequence=0;self.latest=None;Ok(())}
    pub fn camera(&mut self,key:&str,format:Format,permit:Permit)->Result<(),String>{
        if !permit.live(){return Err("CAMERA_PERMISSION_DENIED".into());}format.validate()?;self.retire("switched")?;
        let stream=self.backend.open(key,format,permit.clone())?;self.advance()?;
        self.source=Some(Source::Camera{key:key.into(),format,permit,stream:Some(stream),pixels:vec![0;format.bytes()],last:0});self.paused=false;self.status="camera";Ok(())
    }
    pub fn video(&mut self,bytes:Vec<u8>,now:u64)->Result<(),String>{let video=video::Video::parse(bytes)?;self.retire("switched")?;self.advance()?;self.source=Some(Source::Video{video,start:now,offset:0,index:None});self.paused=false;self.status="video";Ok(())}
    pub fn pause(&mut self,now:u64)->Result<(),String>{
        if self.paused{return Ok(());}
        match self.source.as_mut(){
            Some(Source::Camera{stream,..})=>{if let Some(stream)=stream{stream.retire()?;}stream.take();},
            Some(Source::Video{start,offset,..})=>{*offset=offset.saturating_add(now.saturating_sub(*start));},None=>return Err("MEDIA_NOT_ACTIVE".into()),
        }
        self.advance()?;self.paused=true;self.status="paused";Ok(())
    }
    pub fn resume(&mut self,now:u64)->Result<(),String>{
        if !self.paused{return Ok(());}
        match self.source.as_mut(){
            Some(Source::Camera{key,format,permit,stream,last,..})=>{if !permit.live(){return Err("CAMERA_PERMISSION_DENIED".into());}*stream=Some(self.backend.open(key,*format,permit.clone())?);*last=0;},
            Some(Source::Video{start,index,..})=>{*start=now;*index=None;},None=>return Err("MEDIA_NOT_ACTIVE".into()),
        }
        self.advance()?;self.paused=false;self.status="playing";Ok(())
    }
    pub fn seek(&mut self,frame:usize,now:u64)->Result<(),String>{
        let Some(Source::Video{video,start,offset,index})=self.source.as_mut()else{return Err("MEDIA_SEEK_VIDEO_ONLY".into());};
        if frame>=video.len(){return Err("MEDIA_VIDEO_FRAME_INDEX".into());}*offset=(frame as u64*1_000_000).div_ceil(u64::from(video.fps));*start=now;*index=None;self.advance()
    }
    pub fn poll(&mut self,now:u64)->Result<(),String>{
        if self.paused{return Ok(());}let candidate=match self.source.as_mut(){
            Some(Source::Camera{format,permit,stream,pixels,last,..})=>{
                if !permit.live(){self.retire("permission-expired")?;return Ok(());}
                let Some(stamp)=stream.as_mut().ok_or("CAMERA_STREAM_MISSING")?.poll(pixels)?else{return Ok(());};
                if stamp.sequence<=*last{return Err("CAMERA_FRAME_STALE".into());}*last=stamp.sequence;
                (format.width,format.height,stamp.timestamp_us,Origin::Camera,Arc::from(pixels.as_slice()))
            },
            Some(Source::Video{video,start,offset,index})=>{
                let elapsed=offset.saturating_add(now.saturating_sub(*start));let next=(elapsed.saturating_mul(u64::from(video.fps))/1_000_000)as usize;
                if next>=video.len(){self.retire("ended")?;return Ok(());}if *index==Some(next){return Ok(());}
                let rgba=video.decode(next)?;*index=Some(next);(video.width,video.height,elapsed,Origin::Video,rgba)
            },None=>return Ok(()),
        };
        self.sequence=self.sequence.checked_add(1).ok_or("MEDIA_SEQUENCE_EXHAUSTED")?;
        let (width,height,timestamp_us,origin,rgba)=candidate;let frame=Frame{generation:self.generation,sequence:self.sequence,timestamp_us,width,height,origin,rgba};frame.validate()?;
        if self.latest.is_some(){self.overwritten+=1;}self.latest=Some(frame);self.frames+=1;Ok(())
    }
    pub fn take(&mut self)->Option<Frame>{self.latest.take()}
    pub fn generation(&self)->u64{self.generation}
    pub fn active(&self)->bool{self.source.is_some()&&!self.paused}
    pub fn status(&self)->(&'static str,u64,u64,u64){(self.status,self.generation,self.frames,self.overwritten)}
    pub fn retire(&mut self,reason:&'static str)->Result<(),String>{
        self.latest=None;
        if let Some(Source::Camera{permit,stream,pixels,..})=self.source.as_mut(){permit.revoke();pixels.fill(0);if let Some(s)=stream{s.retire()?;}}
        if self.source.is_some(){self.advance()?;}self.source=None;self.paused=false;self.status=reason;Ok(())
    }
}
impl<B:Backend> Drop for Media<B>{fn drop(&mut self){let _=self.retire("dropped");}}
pub fn declaration()->ai_game_core::capabilities::Declaration{ai_game_core::capabilities::Declaration{id:"server:media-video",contract:1,provider:"ai-game-media",scope:"Host-only bounded AGMJPEG1 video and CPU RGBA frame generations; no audio/URL/guest API/performance qualification",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[]}}
pub fn camera_declaration()->ai_game_core::capabilities::Declaration{ai_game_core::capabilities::Declaration{id:"server:media-camera",contract:1,provider:"ai-game-media",scope:"Host-only single camera source with explicit expiring consent; no recording/upload/device qualification",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("platform:camera-input",1)]}}
#[cfg(test)] mod tests;
