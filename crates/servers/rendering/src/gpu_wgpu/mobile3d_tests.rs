use super::{
    drawing::{CameraUniform, GpuPrimitive, default_scene3d_uniform},
    renderer::Renderer,
};
use crate::visual::{draw::RenderItem, snapshot::snapshot_mesh_draw};
use glam::{Mat4, Vec3};
use serde_json::json;

#[test]
fn opaque_mobile_meshes_keep_depth_and_hud_painter_order() {
    let request =
        serde_json::from_value(json!({"version":"rendering-mobile3d/1","tier":"mobile3d",
        "fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}}))
        .unwrap();
    let instance = ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap();
    let mut renderer = pollster::block_on(Renderer::create_selected(
        instance,
        None,
        None,
        true,
        96,
        96,
        None,
        false,
        Some(request),
    ))
    .unwrap();
    let cube = |id, color: [f32; 4], z, scale| {
        RenderItem::Mesh3D(std::sync::Arc::new(
            snapshot_mesh_draw(
                &json!({"id":id,"primitive":"mesh3d",
            "tint":color, "transform3d":{"position":[0.,0.,z],"scale":[scale,scale,scale]}}),
                0,
            )
            .unwrap(),
        ))
    };
    let mut scene = default_scene3d_uniform();
    let view = Mat4::look_at_rh(Vec3::new(0., 0., 5.), Vec3::ZERO, Vec3::Y);
    scene.view_projection =
        (Mat4::orthographic_rh(-2., 2., -2., 2., 0.1, 10.) * view).to_cols_array_2d();
    scene.ambient_and_intensity = [1., 0., 0., 0.];
    let hud = RenderItem::UiPrimitive(GpuPrimitive {
        position: [0., 0.],
        size: [144., 96.],
        layer: 0.,
        color: [0., 0., 1., 1.],
        basis: [1., 0., 0., 1.],
    });
    // The far cube is submitted second. Both the near and far surfaces must remain visible.
    let items = [
        cube("test:front", [0., 1., 0., 1.], 1., 1.),
        cube("test:back", [1., 0., 0., 1.], 0., 2.),
        hud,
    ];
    let camera = CameraUniform {
        origin: [0., 0.],
        extent: [96., 96.],
        basis: [1., 0., 0., 1.],
    };
    let root = std::env::temp_dir().join(format!("mobile-forward-test-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let path = root.join("frame.png");
    assert!(
        renderer
            .render(&items, camera, scene, &root, Some(&path))
            .unwrap()
    );
    let frame = image::open(path).unwrap().to_rgba8();
    let center = frame.get_pixel(48, 48);
    assert!(
        center[1] > 170 && center[0] < 30,
        "near surface: {center:?}"
    );
    assert!(frame.pixels().filter(|p| p[0] > 170 && p[1] < 30).count() > 200);
    assert!(
        frame
            .pixels()
            .filter(|p| p[2] > 170 && p[0] < 30 && p[1] < 30)
            .count()
            > 12
    );
    // The mobile profile must preserve the hue of a self-lit surface in darkness.
    let mut lamp = cube("test:lamp", [0., 0., 0., 1.], 1., 1.);
    let RenderItem::Mesh3D(lamp_draw) = &mut lamp else { unreachable!() };
    std::sync::Arc::make_mut(lamp_draw).gpu.emissive = [0.9, 0.2, 0.025];
    scene.ambient_and_intensity = [0.; 4];
    let lamp_path = root.join("emissive.png");
    renderer.render(&[lamp], camera, scene, &root, Some(&lamp_path)).unwrap();
    let lamp_frame = image::open(lamp_path).unwrap().to_rgb8();
    let rgb = lamp_frame.get_pixel(48, 48);
    assert!(rgb[0] > 150 && rgb[0] > rgb[1] && rgb[1] > rgb[2], "night lamp: {rgb:?}");

    // A slanted, backlit meadow surface receives transmitted daylight at
    // every interior pixel, including those between perspective vertices.
    let mut meadow = cube("test:backlit-meadow", [0.2, 0.85, 0.2, 1.0], 0., 2.);
    let RenderItem::Mesh3D(mesh) = &mut meadow else { unreachable!() };
    std::sync::Arc::make_mut(mesh).gpu.material_factors = [-4.02, -1., 1.];
    let eye = Vec3::new(1.4, 0.8, 4.);
    scene.view_projection = (Mat4::perspective_rh(0.82, 1., 0.1, 30.)
        * Mat4::look_at_rh(eye, Vec3::ZERO, Vec3::Y)).to_cols_array_2d();
    scene.camera_position = eye.extend(1.).to_array();
    scene.light_direction = eye.normalize().extend(0.).to_array();
    scene.ambient_and_intensity = [0.02, 1., 0., 0.];
    let path = root.join("backlit-meadow.png");
    renderer.render(&[meadow], camera, scene, &root, Some(&path)).unwrap();
    let frame = image::open(path).unwrap().to_rgb8();
    for y in 40..56 {
        for x in 40..56 {
            let green = frame.get_pixel(x, y)[1];
            assert!(green >= 70, "lost transmitted light at ({x}, {y}): {green}");
        }
    }
    assert!(renderer.scene_pipeline.as_ref().is_none());
}
#[test]
fn mobile_static_casters_darken_the_receiver_under_oblique_sunlight() {
    oblique_receiver(ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),"native",false);
}

#[test]
#[ignore = "requires a functioning OpenGL ES adapter"]
fn gles_lit_plane_has_no_self_shadow_bands_and_keeps_the_cast_shadow() {
    let mut descriptor=wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends=wgpu::Backends::GL;
    oblique_receiver(wgpu::Instance::new(descriptor),"gles",false);
}

#[test]
#[ignore = "requires a functioning OpenGL ES adapter"]
fn gles_detail_shadow_keeps_ground_lit_and_caster_connected() {
    let mut descriptor=wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends=wgpu::Backends::GL;
    oblique_receiver(wgpu::Instance::new(descriptor),"gles-detail",true);
}
fn oblique_receiver(instance:wgpu::Instance,backend:&str,detail:bool) {
    let mut profile=json!({"version":"rendering-mobile3d/5","tier":"mobile3d","fallback":"reject",
        "effects":{"automaticExposure":"off","spatialLighting":"off"}});
    if detail {profile["animatedShadows"]=json!(true);}
    let request=serde_json::from_value(profile).unwrap();
    let mut renderer = pollster::block_on(Renderer::create_selected(instance,None,None,true,96,96,None,false,Some(request))).unwrap();
    let cube = |id, x, y, scale:[f32;3]| RenderItem::Mesh3D(std::sync::Arc::new(snapshot_mesh_draw(
        &json!({"id":id,"primitive":"mesh3d","tint":[0.6,0.75,0.4,1.],
            "transform3d":{"position":[x,y,0.],"scale":scale}}),0).unwrap()));
    let items=[cube("test:ground",0.,-0.1,[8.,0.2,8.]),cube("test:canopy",-1.,2.,[1.,0.8,1.2])];
    let mut scene=default_scene3d_uniform();
    let eye=Vec3::new(0.,9.,0.);
    scene.view_projection=(Mat4::orthographic_rh(-4.,4.,-4.,4.,0.1,16.)
        *Mat4::look_at_rh(eye,Vec3::ZERO,-Vec3::Z)).to_cols_array_2d();
    scene.camera_position=eye.extend(1.).to_array();
    scene.light_direction=[0.8,-1.,0.,0.];
    let camera=CameraUniform{origin:[0.;2],extent:[96.;2],basis:[1.,0.,0.,1.]};
    let root=std::env::temp_dir().join(format!("mobile-sun-{backend}-{}",std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let mut frames=Vec::new();
    for enabled in [false,true,false] {
        let mut light=json!({"kind":"directional","direction":[0.8,-1.,0.]});
        if enabled {light["shadow"]=json!({"version":1,"center":[0.,0.,0.],"radius":6.,"resolution":256,"bias":0.001});}
        renderer.configure_scene_output(Some(&json!({"payload":{"lights":[light]}}))).unwrap();
        let path=root.join(format!("{}.png",frames.len()));
        renderer.render(&items,camera,scene,&root,Some(&path)).unwrap();
        frames.push(image::open(path).unwrap().to_rgb8());
    }
    assert_eq!(frames[0],frames[2]);
    let mut darkened=0;
    for y in 40..56 { for x in 48..66 {
        darkened+=usize::from(frames[0][(x,y)][1].saturating_sub(frames[1][(x,y)][1])>20);
    }}
    assert!(darkened>30,"projected shadow pixels on the separate receiver: {darkened}");
    // This exposed strip of the same ground cannot see the overhead caster.
    // Its direct light must remain uniform when shadow mapping is enabled.
    for y in 12..32 {for x in 12..84 {
        assert!(frames[0][(x,y)][1].abs_diff(frames[1][(x,y)][1])<=2,
            "{backend} self-shadowed the illuminated plane at ({x},{y})");
    }}
}
#[test]
fn coastal_profile_draws_different_skies_on_the_forward_surface() {
    use crate::{native_day_night, native_weather};
    let request = serde_json::from_value(json!({"version":"rendering-mobile3d/4","tier":"mobile3d","fallback":"reject",
        "effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap();
    let instance = ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap();
    let mut renderer = pollster::block_on(Renderer::create_selected(instance,None,None,true,96,96,None,false,Some(request))).unwrap();
    let scene = default_scene3d_uniform();
    let camera = CameraUniform{origin:[0.;2],extent:[96.;2],basis:[1.,0.,0.,1.]};
    let root = std::env::temp_dir().join(format!("forward-weather-{}",std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let mut images = Vec::new();
    for (i,(hour,mode)) in [(12.,"clear"),(12.,"rain"),(0.,"clear")].into_iter().enumerate() {
        let mut lights = vec![json!({"kind":"directional","dayNight":native_day_night::tests::settings(hour),"weather":native_weather::tests::settings(mode)})];
        native_day_night::resolve(&mut lights, 1).unwrap();
        let snapshot=json!({"tick":1,"payload":{"lights":lights}});
        renderer.configure_scene_output(Some(&snapshot)).unwrap();
        let output=root.join(format!("{i}.png"));
        assert!(renderer.render(&[],camera,scene,&root,Some(&output)).unwrap());
        images.push(image::open(output).unwrap().to_rgb8());
    }
    let mean=|i:usize|images[i].as_raw().iter().map(|x|f64::from(*x)).sum::<f64>()/images[i].as_raw().len() as f64;
    assert!(mean(0)>mean(2)+12., "noon {}, midnight {}",mean(0),mean(2));
    assert!(images[0].pixels().zip(images[1].pixels()).filter(|(a,b)|a!=b).count()>96*48);
}

#[test]
fn distance_band_opaque_three_level_handoff_preserves_pixel_coverage() {
    let request=serde_json::from_value(json!({"version":"rendering-mobile3d/1","tier":"mobile3d","fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap();
    let mut renderer=pollster::block_on(Renderer::create_selected(ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),None,None,true,96,96,None,false,Some(request))).unwrap();
    let cube=|id,color:[f32;4],band| {
        let mut draw=snapshot_mesh_draw(&json!({"id":id,"primitive":"mesh3d","tint":color,
            "transform3d":{"position":[0.,0.,0.],"scale":[2.,2.,2.]}}),0).unwrap();
        draw.gpu.outline=band;
        RenderItem::Mesh3D(std::sync::Arc::new(draw))
    };
    let items=[cube("test:high",[1.,0.,0.,1.],[-1.,0.,4.,8.]),
        cube("test:mid",[0.,1.,0.,1.],[-5.,8.,12.,16.]),cube("test:low",[0.,0.,1.,1.],[-13.,16.,0.,0.])];
    let mut scene=default_scene3d_uniform();
    scene.view_projection=(Mat4::orthographic_rh(-2.,2.,-2.,2.,0.1,10.)*Mat4::look_at_rh(Vec3::new(0.,0.,5.),Vec3::ZERO,Vec3::Y)).to_cols_array_2d();
    scene.ambient_and_intensity=[1.,0.,0.,0.];
    let camera=CameraUniform{origin:[0.;2],extent:[96.;2],basis:[1.,0.,0.,1.]};
    let root=std::env::temp_dir().join(format!("distance-band-test-{}",std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    for (i,(eye,expected)) in [(2.,[true,false,false]),(7.,[true,true,false]),(11.,[false,true,false]),(15.,[false,true,true]),(30.,[false,false,true])].into_iter().enumerate() {
        scene.camera_position=[0.,0.,eye,1.];
        let path=root.join(format!("{i}.png"));
        assert!(renderer.render(&items,camera,scene,&root,Some(&path)).unwrap());
        let img=image::open(path).unwrap().to_rgba8();
        let mut counts=[0;3];
        for y in 36..60 {for x in 36..60 {
            let pixel=img.get_pixel(x,y);
            let channel=(0..3).find(|&c| pixel[c]>180).expect("hole in distance transition");
            counts[channel]+=1;
        }}
        assert_eq!(counts.map(|n| n>0),expected,"eye {eye}, counts {counts:?}");
    }
}

#[test]
#[ignore = "requires a functioning OpenGL ES adapter; Android fallback regression"]
fn optional_ray_profile_compiles_its_shadow_receiver_on_gles() {
    let request = serde_json::from_value(json!({"version":"rendering-mobile3d/6","tier":"mobile3d",
        "fallback":"reject","effects":{"automaticExposure":"off","spatialLighting":"off"}})).unwrap();
    let mut descriptor=wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends=wgpu::Backends::GL;
    let renderer=pollster::block_on(Renderer::create_selected(wgpu::Instance::new(descriptor),
        None,None,true,96,96,None,false,Some(request))).unwrap();
    let selection=renderer.feature_selection.unwrap();
    assert!(!selection.ray_queries_active);
    assert!(selection.reasons.contains(&"WATER_REFLECTIONS_TO_SKY"));
    assert!(selection.requested.mobile_static_shadows);
}
