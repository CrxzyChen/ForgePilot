fn private_integrated_work(r:&Renderer)->Result<Value,String>{
    let work=r.private_color_targets.work();
    let bpp:u32=match r.config.format{wgpu::TextureFormat::Rgba32Float=>16,wgpu::TextureFormat::Rgba16Float=>8,_=>4};
    Ok(json!({"colorTargets":work,"msaaColorBytes":u64::from(r.config.width)*u64::from(r.config.height)*u64::from(bpp)*u64::from(multisample_target::SAMPLE_COUNT),
        "ownedResourceGpuPayloadBytes":r.owned_resource_gpu_payload_bytes()?,"staticResourceWork":r.static_resource_work,
        "textureWork":r.static_texture_work,"animationModelDecodes":r.animation_models.decodes,"animationSourceParses":r.animation_sources.parses,
        "animationGpuUploads":r.animation_gpu.uploads,"adapter":format!("{:?}",r.adapter_info),
        "scope":"Actual private renderer counters and payload charges;frame color allocations separate;excludes driver overhead and physical VRAM."}))
}
fn private_scene_renderer(snapshot:&Value,root:&Path,width:u32,height:u32)->Result<Renderer,String>{
    validate_snapshot_resource_references(snapshot)?;validate_snapshot_images(snapshot,root)?;validate_snapshot_meshes(snapshot,root)?;
    let mut r=pollster::block_on(Renderer::offscreen(width,height))?;
    r.clear_color=snapshot_3d_clear(snapshot);r.shadow_settings=shadow_settings::ShadowSettings::from_snapshot(snapshot)?;r.configure_point_lighting(Some(snapshot))?;
    Ok(r)
}
fn main()->ExitCode{
    let run=||->Result<Value,String>{
        let args:Vec<_>=std::env::args_os().collect();if args.len()!=4{return Err("PRIVATE_INTEGRATED_ARGUMENTS".into());}
        let fixture:Value=serde_json::from_slice(&fs::read(&args[1]).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
        let root=Path::new(fixture["root"].as_str().ok_or("PRIVATE_ROOT")?);let output=Path::new(&args[2]);let task=args[3].to_str().ok_or("PRIVATE_TASK")?;
        let frames=fixture["frames"].as_array().ok_or("PRIVATE_FRAMES")?;
        let explicit=std::env::var("R16_PRIVATE_TRANSFER").as_deref()==Ok("1");let float=std::env::var("R16_PRIVATE_FLOAT32").as_deref()==Ok("1");
        if explicit&&!float{return Err("PRIVATE_TRANSFER_REQUIRES_LINEAR_FLOAT_TARGET".into());}
        match task{
            "capture"=>{
                let mut results=Vec::new();
                let encoded:Vec<u8>=(0..=255u16).flat_map(|i|[i as u8,(i*17%256)as u8,(i*37%256)as u8,i as u8]).collect();
                let decoded=private_decode_color_texture(&encoded);fs::write(output.join("neutral-srgb-decoded.raw"),&decoded).map_err(|e|e.to_string())?;
                for frame in frames{
                    let name=frame["name"].as_str().ok_or("PRIVATE_NAME")?;
                    if !["rest","morph-motion","expression-blink","expression-smile","expression-jaw-open"].contains(&name){return Err("PRIVATE_NAME_INVALID".into());}
                    let snapshot=&frame["snapshot"];let mut r=private_scene_renderer(snapshot,root,640,480)?;
                    let file=output.join(if float&&!explicit{format!("{name}.rgba32float.raw")}else{format!("{name}.png")});
                    let rendered=r.render(&snapshot_render_items(snapshot)?,snapshot_camera(snapshot,640,480),snapshot_scene3d(snapshot,640,480)?,root,Some(&file))?;
                    if !rendered{return Err("PRIVATE_CAPTURE_NOT_RENDERED".into());}
                    results.push(json!({"name":name,"width":640,"height":480,"sampleCount":multisample_target::SAMPLE_COUNT,
                        "sourceAttachmentFormat":format!("{:?}",r.config.format),"outputFormat":format!("{:?}",r.private_color_targets.capture_texture().format()),
                        "terminalTransferSamples":if explicit{1}else{0},"fileBytes":fs::metadata(&file).map_err(|e|e.to_string())?.len(),"work":private_integrated_work(&r)?}));
                }
                Ok(json!({"identity":"r16-private-color-integrated-capture/1","status":"PASS_PRIVATE_INTEGRATED_CAPTURE_ONLY","frames":results,
                    "sourceToOutputCpuReadbacks":0,"sourceToOutputCpuUploads":0,"originalNativeTestExecutions":0,"qualification":"NOT_RUN"}))
            },
            "cost"=>{
                let snapshot=&frames.iter().find(|f|f["name"]=="expression-smile").ok_or("PRIVATE_SMILE")?["snapshot"];
                let items=snapshot_render_items(snapshot)?;let mut cells=Vec::new();
                for (width,height)in[(640,480),(1280,720)]{for repeat in 1..=3{
                    let mut r=private_scene_renderer(snapshot,root,width,height)?;let before=private_integrated_work(&r)?;let mut warmed=Value::Null;let mut wall=Vec::new();
                    for frame in 1..=660{
                        let begin=std::time::Instant::now();let rendered=r.render(&items,snapshot_camera(snapshot,width,height),snapshot_scene3d(snapshot,width,height)?,root,None)?;
                        let elapsed=begin.elapsed().as_secs_f64()*1000.0;if !rendered{return Err("PRIVATE_COST_NOT_RENDERED".into());}
                        wall.push(json!({"frame":frame,"renderCallMs":elapsed}));
                        r.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;
                        if frame==60{warmed=private_integrated_work(&r)?;}
                    }
                    let after=private_integrated_work(&r)?;
                    let gpu=r.private_color_meter.as_ref().ok_or("PRIVATE_COST_METER")?.finish(&r.device,&r.queue)?;
                    cells.push(json!({"width":width,"height":height,"repeat":repeat,"warmupFrames":60,"measuredFrames":600,"workBefore":before,"workAfterWarm":warmed,"workAfterMeasured":after,"renderCallSamples":wall,"gpu":gpu,
                        "queueWaitAfterEachFrameOutsideRenderCallMs":true,"pixelReadbacksDuringCostFrames":0,"preparedSceneReuseAfterFirstFrame":true,"renderCallScope":"Cached prepared-scene render calls after first frame;animation/resource preparation bypassed privately;not full Player/Studio call cost."}));
                }}
                Ok(json!({"identity":"r16-private-color-integrated-cost/1","status":"PASS_PRIVATE_INTEGRATED_COST_COLLECTION_ONLY","cells":cells,"originalNativeTestExecutions":0,"qualification":"NOT_RUN"}))
            },
            "resize"=>{
                let snapshot=&frames[0]["snapshot"];let mut r=private_scene_renderer(snapshot,root,640,480)?;
                let mut reports=vec![private_integrated_work(&r)?];r.resize(PhysicalSize::new(640,480));reports.push(private_integrated_work(&r)?);
                r.resize(PhysicalSize::new(1280,720));reports.push(private_integrated_work(&r)?);
                r.render(&snapshot_render_items(snapshot)?,snapshot_camera(snapshot,1280,720),snapshot_scene3d(snapshot,1280,720)?,root,None)?;
                r.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;reports.push(private_integrated_work(&r)?);
                r.resize(PhysicalSize::new(640,480));reports.push(private_integrated_work(&r)?);r.device.destroy();
                Ok(json!({"identity":"r16-private-color-integrated-resize/1","status":"PASS_PRIVATE_INTEGRATED_RESIZE_COLLECTION_ONLY","reports":reports,"deviceDestroyCalled":true,"originalNativeTestExecutions":0,"qualification":"NOT_RUN"}))
            },_=>Err("PRIVATE_TASK_INVALID".into())
        }
    };
    match run(){Ok(v)=>{println!("{v}");ExitCode::SUCCESS},Err(e)=>{eprintln!("PRIVATE_INTEGRATED_FAILURE: {e}");ExitCode::FAILURE}}
}
