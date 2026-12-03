//! Explicit AGMJPEG1 frame container. No URLs, filesystem, audio or codec fallback.
use std::{io::Cursor,ops::Range,sync::Arc};
use image::{ImageDecoder,codecs::jpeg::JpegDecoder};
pub const MAX_ENCODED:usize=64*1024*1024;
#[derive(Debug)]
pub struct Video {pub width:u32,pub height:u32,pub fps:u32,bytes:Arc<[u8]>,frames:Vec<Range<usize>>}
fn word(bytes:&[u8],offset:usize)->Result<u32,String>{Ok(u32::from_le_bytes(bytes.get(offset..offset+4).ok_or("MEDIA_VIDEO_TRUNCATED")?.try_into().unwrap()))}
impl Video {
    pub fn parse(bytes:Vec<u8>)->Result<Self,String>{
        if bytes.len()>MAX_ENCODED||bytes.get(..8)!=Some(b"AGMJPEG1"){return Err("MEDIA_VIDEO_FORMAT".into());}
        let (width,height,fps,count)=(word(&bytes,8)?,word(&bytes,12)?,word(&bytes,16)?,word(&bytes,20)?);
        if width==0||height==0||width>1280||height>720||!(1..=30).contains(&fps)||!(1..=300).contains(&count){return Err("MEDIA_VIDEO_LIMIT".into());}
        let mut frames=Vec::with_capacity(count as usize);let mut offset=24;
        for _ in 0..count {
            let length=word(&bytes,offset)? as usize;offset+=4;
            if length==0||length>4*1024*1024||length>bytes.len().saturating_sub(offset){return Err("MEDIA_VIDEO_FRAME_LIMIT".into());}
            let frame=offset..offset+length;let decoder=JpegDecoder::new(Cursor::new(&bytes[frame.clone()])).map_err(|_|"MEDIA_VIDEO_JPEG")?;
            if decoder.dimensions()!=(width,height){return Err("MEDIA_VIDEO_DIMENSIONS".into());}
            frames.push(frame);offset+=length;
        }
        if offset!=bytes.len(){return Err("MEDIA_VIDEO_TRAILING_BYTES".into());}
        Ok(Self{width,height,fps,bytes:bytes.into(),frames})
    }
    pub fn len(&self)->usize{self.frames.len()}
    pub fn decode(&self,index:usize)->Result<Arc<[u8]>,String>{
        let range=self.frames.get(index).ok_or("MEDIA_VIDEO_FRAME_INDEX")?;
        let mut decoder=JpegDecoder::new(Cursor::new(&self.bytes[range.clone()])).map_err(|_|"MEDIA_VIDEO_JPEG")?;
        let mut limits=image::Limits::default();limits.max_image_width=Some(1280);limits.max_image_height=Some(720);limits.max_alloc=Some(16*1024*1024);
        decoder.set_limits(limits).map_err(|_|"MEDIA_VIDEO_DECODE_LIMIT")?;
        let image=image::DynamicImage::from_decoder(decoder).map_err(|_|"MEDIA_VIDEO_DECODE")?;
        Ok(image.into_rgba8().into_raw().into())
    }
}
