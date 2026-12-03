use super::media::Media;
use ai_game_core::media::{Frame,Origin};
use std::sync::Arc;
#[test]
fn retired_service_rejects_external_frame_resurrection(){
    let mut service=crate::RenderingServer::default();service.retire();
    let frame=Frame{generation:1,sequence:1,timestamp_us:0,width:1,height:1,origin:Origin::Video,rgba:Arc::from([0,0,0,255])};
    assert_eq!(service.media_frame(frame).unwrap_err(),"MEDIA_GPU_RETIRED");
}
#[test]
#[ignore="requires actual GPU; explicitly run N13-08 media pixel/retirement fixture, not device qualification"]
fn media_pixels_generations_and_retirement(){
    let renderer=pollster::block_on(crate::Renderer::offscreen(16,16)).unwrap();let device=&renderer.graphics.device;let queue=&renderer.graphics.queue;
    let mut media=Media::default();let frame=Frame{generation:1,sequence:1,timestamp_us:0,width:8,height:8,origin:Origin::Video,rgba:Arc::from([244u8,12,24,255].repeat(64))};
    media.upload(device,queue,wgpu::TextureFormat::Rgba8UnormSrgb,frame.clone()).unwrap();assert_eq!(media.report()["uploads"],1);assert!(!media.private());
    assert_eq!(media.upload(device,queue,wgpu::TextureFormat::Rgba8UnormSrgb,frame.clone()).unwrap_err(),"MEDIA_GPU_STALE_FRAME");
    let target=device.create_texture(&wgpu::TextureDescriptor{label:Some("synthetic-media-pixels"),size:wgpu::Extent3d{width:16,height:16,depth_or_array_layers:1},mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,format:wgpu::TextureFormat::Rgba8UnormSrgb,usage:wgpu::TextureUsages::COPY_SRC|wgpu::TextureUsages::RENDER_ATTACHMENT,view_formats:&[]});
    let buffer=device.create_buffer(&wgpu::BufferDescriptor{label:Some("synthetic-media-readback"),size:256*16,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
    let mut encoder=device.create_command_encoder(&Default::default());media.draw(&mut encoder,&target.create_view(&Default::default()),[16,16]);
    encoder.copy_texture_to_buffer(wgpu::TexelCopyTextureInfo{texture:&target,mip_level:0,origin:wgpu::Origin3d::ZERO,aspect:wgpu::TextureAspect::All},wgpu::TexelCopyBufferInfo{buffer:&buffer,layout:wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(256),rows_per_image:Some(16)}},wgpu::Extent3d{width:16,height:16,depth_or_array_layers:1});queue.submit([encoder.finish()]);
    let(tx,rx)=std::sync::mpsc::sync_channel(1);buffer.slice(..).map_async(wgpu::MapMode::Read,move|v|{tx.send(v).unwrap();});device.poll(wgpu::PollType::wait_indefinitely()).unwrap();rx.recv().unwrap().unwrap();
    let pixels=buffer.slice(..).get_mapped_range().unwrap();for row in pixels.chunks_exact(256){for p in row[..64].chunks_exact(4){assert!(p[0].abs_diff(244)<=1&&p[1].abs_diff(12)<=1&&p[2].abs_diff(24)<=1&&p[3]==255,"{p:?}");}}drop(pixels);buffer.unmap();
    media.clear(2).unwrap();assert_eq!(media.report()["live"],false);assert_eq!(media.report()["retired"],1);assert_eq!(media.report()["draws"],1);
    assert_eq!(media.upload(device,queue,wgpu::TextureFormat::Rgba8UnormSrgb,frame.clone()).unwrap_err(),"MEDIA_GPU_STALE_FRAME");
    let mut camera=frame;camera.generation=3;camera.origin=Origin::Camera;media.upload(device,queue,wgpu::TextureFormat::Rgba8UnormSrgb,camera).unwrap();assert!(media.private());media.clear(4).unwrap();assert!(!media.private());assert_eq!(media.report()["retired"],2);
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
}
