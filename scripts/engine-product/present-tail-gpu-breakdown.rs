//! Extra timestamps only in the isolated attribution build, read after retirement.
use serde_json::{Value,json};
use std::{cell::Cell,time::Instant};
const PER_SET:u32=(wgpu::QUERY_SET_MAX_QUERIES/4/32)*32;
#[derive(Debug)]
pub struct Breakdown{queries:Vec<wgpu::QuerySet>,limit:u32,mask:Cell<u8>,masks:Vec<u8>}
impl Breakdown{
    pub fn new(device:&wgpu::Device,limit:u32)->Result<Option<Self>,String>{
        if std::env::var("N08_GPU_PASS_BREAKDOWN").ok().as_deref()!=Some("1"){return Ok(None)}
        if !device.features().contains(wgpu::Features::TIMESTAMP_QUERY_INSIDE_PASSES){return Err("GPU_BREAKDOWN_FEATURE_UNAVAILABLE".into())}
        let queries=(0..limit.div_ceil(PER_SET)).map(|chunk|device.create_query_set(&wgpu::QuerySetDescriptor{
            label:Some("isolated-gpu-pass-breakdown"),ty:wgpu::QueryType::Timestamp,count:(limit-chunk*PER_SET).min(PER_SET)*4})).collect();
        Ok(Some(Self{queries,limit,mask:Cell::new(0),masks:Vec::with_capacity(limit as usize)}))
    }
    pub fn mark(&self,frame:u32,pass:&mut wgpu::RenderPass<'_>,marker:u32)->Result<(),String>{
        if frame>=self.limit{return Ok(())}
        if marker>=3||self.mask.get()&(1<<marker)!=0{return Err("GPU_BREAKDOWN_DUPLICATE_MARKER".into())}
        self.mask.set(self.mask.get()|(1<<marker));
        pass.write_timestamp(&self.queries[(frame/PER_SET) as usize],(frame%PER_SET)*4+marker);Ok(())
    }
    pub fn encoder_start(&self,frame:u32,encoder:&mut wgpu::CommandEncoder)->Result<(),String>{
        if frame>=self.limit{return Ok(())}
        if self.mask.get()&8!=0{return Err("GPU_BREAKDOWN_DUPLICATE_ENCODER".into())}
        self.mask.set(self.mask.get()|8);
        encoder.write_timestamp(&self.queries[(frame/PER_SET) as usize],(frame%PER_SET)*4+3);Ok(())
    }
    pub fn reset(&self){self.mask.set(0);}
    pub fn submitted(&mut self){self.masks.push(self.mask.get());self.mask.set(0);}
    pub fn finish(&self,device:&wgpu::Device,queue:&wgpu::Queue,deadline:Instant,samples:&mut [Value])->Result<(),String>{
        if samples.len()!=self.masks.len()||samples.is_empty()||self.masks.iter().any(|m|*m!=15){return Err("GPU_BREAKDOWN_COVERAGE".into())}
        let size=samples.len() as u64*32;
        let resolved=device.create_buffer(&wgpu::BufferDescriptor{label:Some("isolated-breakdown-resolve"),size,
            usage:wgpu::BufferUsages::QUERY_RESOLVE|wgpu::BufferUsages::COPY_SRC,mapped_at_creation:false});
        let mapped=device.create_buffer(&wgpu::BufferDescriptor{label:Some("isolated-breakdown-readback"),size,
            usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
        let mut encoder=device.create_command_encoder(&Default::default());
        for(chunk,query)in self.queries.iter().enumerate(){let first=chunk as u32*PER_SET;let count=(samples.len() as u32).saturating_sub(first).min(PER_SET);
            if count>0{encoder.resolve_query_set(query,0..count*4,&resolved,u64::from(first)*32);}}
        encoder.copy_buffer_to_buffer(&resolved,0,&mapped,0,size);let submission=queue.submit(Some(encoder.finish()));
        let(tx,rx)=std::sync::mpsc::channel();mapped.slice(..).map_async(wgpu::MapMode::Read,move|r|{let _=tx.send(r);});
        let remaining=||deadline.checked_duration_since(Instant::now()).filter(|d|!d.is_zero()).ok_or("GPU_BREAKDOWN_DEADLINE".to_owned());
        let result=(||{device.poll(wgpu::PollType::Wait{submission_index:Some(submission),timeout:Some(remaining()?)}).map_err(|e|e.to_string())?;
            rx.recv_timeout(remaining()?).map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
            let view=mapped.slice(..).get_mapped_range().map_err(|e|e.to_string())?;
            let period=f64::from(queue.get_timestamp_period());
            for(bytes,sample)in view.chunks_exact(32).zip(samples){
                let points=[sample["rawStart"].as_str().ok_or("GPU_BREAKDOWN_SOURCE")?.parse::<u64>().map_err(|e|e.to_string())?,
                    u64::from_le_bytes(bytes[0..8].try_into().unwrap()),u64::from_le_bytes(bytes[8..16].try_into().unwrap()),
                    u64::from_le_bytes(bytes[16..24].try_into().unwrap()),
                    sample["rawEnd"].as_str().ok_or("GPU_BREAKDOWN_SOURCE")?.parse::<u64>().map_err(|e|e.to_string())?];
                let ms=decode(points,period)?;
                let encoder_start=u64::from_le_bytes(bytes[24..32].try_into().unwrap());
                if encoder_start>points[0]{return Err("GPU_BREAKDOWN_ENCODER_ORDER".into())}
                let prepass=(points[0]-encoder_start) as f64*period/1e6;
                sample["breakdown"]=json!({"encoderStart":encoder_start.to_string(),"prepassMs":prepass,"raw":points.map(|p|p.to_string()),"clearMs":ms[0],"meshesMs":ms[1],"overlaysMs":ms[2],"resolveStoreMs":ms[3]});
            }Ok(())})();mapped.unmap();result
    }
}
fn decode(points:[u64;5],period:f64)->Result<[f64;4],String>{
    if !period.is_finite()||period<=0.||points.windows(2).any(|p|p[1]<p[0]){return Err("GPU_BREAKDOWN_TIMESTAMP_ORDER".into())}
    Ok(std::array::from_fn(|i|(points[i+1]-points[i])as f64*period/1e6))
}
#[cfg(test)]mod tests{
    #[test]fn alignment_and_exact_interval_reconstruction(){
        for frame in 0..4200u32{let chunk=frame/super::PER_SET;let offset=u64::from(chunk*super::PER_SET)*32;
            assert_eq!(offset%wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT,0);assert!((frame%super::PER_SET)*3+2<wgpu::QUERY_SET_MAX_QUERIES);}
        let d=super::decode([10,20,50,80,110],1000.).unwrap();assert!((d.iter().sum::<f64>()-0.1).abs()<1e-12);
        assert!(super::decode([10,20,19,80,110],1.).is_err());assert!(super::decode([0;5],f64::NAN).is_err());
    }
}
