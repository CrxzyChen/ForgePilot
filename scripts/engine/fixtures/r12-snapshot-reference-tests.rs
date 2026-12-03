// Compiled only in the source-bound diagnostic copy, never in the product.
struct CountingAllocator;
std::thread_local! {
    static ALLOCATIONS: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
}
#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator;
fn allocated() { let _ = ALLOCATIONS.try_with(|n| { if let Some(v)=n.get(){n.set(Some(v+1));} }); }
unsafe impl std::alloc::GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self,l:std::alloc::Layout)->*mut u8 { allocated();unsafe{std::alloc::System.alloc(l)} }
    unsafe fn alloc_zeroed(&self,l:std::alloc::Layout)->*mut u8 { allocated();unsafe{std::alloc::System.alloc_zeroed(l)} }
    unsafe fn realloc(&self,p:*mut u8,l:std::alloc::Layout,n:usize)->*mut u8 {allocated();unsafe{std::alloc::System.realloc(p,l,n)} }
    unsafe fn dealloc(&self,p:*mut u8,l:std::alloc::Layout){unsafe{std::alloc::System.dealloc(p,l)} }
}
fn observed<T>(f:impl FnOnce()->T)->(T,u64){
    ALLOCATIONS.with(|n|n.set(Some(0)));let value=f();
    let count=ALLOCATIONS.with(|n|n.replace(None).unwrap());(value,count)
}
fn mesh(id:usize)->Value {
    json!({"id":format!("render:neutral-{id}"),"objectId":format!("object:neutral-{id}"),"space":"3d","primitive":"mesh3d","visible":true,
      "asset":{"projectPath":"resources/model.glb","derivedHash":"a".repeat(64)},
      "texture":{"projectPath":"resources/image.png","derivedHash":"b".repeat(64)},
      "worldMatrix":[1,0,0,0,0,1,0,0,0,0,1,0,id as f64,0,0,1],
      "transform3d":{"position":[id,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]},"tint":[1,0.5,0.25,1]})
}
fn compare(snapshot:&Value){
    assert_eq!(format!("{:?}",super::snapshot_render_items(snapshot)),format!("{:?}",original::snapshot_render_items(snapshot)));
    for (width,height) in [(1280,720),(720,1280),(0,0)] {
        assert_eq!(bytemuck::bytes_of(&super::snapshot_camera(snapshot,width,height)),bytemuck::bytes_of(&original::snapshot_camera(snapshot,width,height)));
        assert_eq!(format!("{:?}",super::snapshot_scene3d(snapshot,width,height)),format!("{:?}",original::snapshot_scene3d(snapshot,width,height)));
    }
    assert_eq!(format!("{:?}",super::snapshot_3d_clear(snapshot)),format!("{:?}",original::snapshot_3d_clear(snapshot)));
}
#[test]
fn projections_and_error_equivalence(){
    let rows=vec![mesh(0),mesh(1),json!({"id":"render:shape","space":"2d","primitive":"rectangle","layer":3,"tint":[1,0,0,1],"size":[8,12],"transform2d":{"position":[2,3],"scale":[-1,2],"matrix":[1,0,0,1,2,3]}}),
       json!({"id":"render:sprite","space":"2d","primitive":"sprite2d","asset":{"projectPath":"sprite.png","sourceHash":"c".repeat(64)},"transform2d":{"position":[1,2],"scale":[2,3],"matrix":[1,0,0,1,1,2]},"size":[4,5],"atlasRegion":[0,0,1,1]}),
       json!({"id":"render:text","space":"2d","primitive":"text2d","text":"ABC","size":[2,2],"layer":2}),
       json!({"id":"render:ui","space":"ui","primitive":"ui-text","text":"菜单","size":[16,16]})];
    let base=json!({"tick":42,"payload":{"drawables":rows,"cameras":[{"id":"camera:main","space":"3d","primary":true,"transform3d":{"position":[0,3,9],"rotation":[0,0,0,1]},"clearColor":[0.1,0.4,0.9,1]},{"id":"camera:2d","space":"2d","primary":true,"transform2d":{"position":[2,4]},"viewBasis2d":[1,0,0,1]}],"lights":[{"kind":"directional","direction":[1,-1,1],"color":[1,1,1,1],"intensity":1}]}});
    compare(&base);
    let values=vec![Value::Null,json!([]),json!([0]),json!({}),json!(true),json!(1),json!("invalid")];
    let paths=["/payload","/payload/drawables","/payload/cameras","/payload/lights","/payload/drawables/0/asset","/payload/drawables/0/texture","/payload/drawables/0/transform3d","/payload/drawables/0/worldMatrix","/payload/drawables/0/asset/derivedHash","/payload/drawables/0/texture/derivedHash","/payload/drawables/3/transform2d","/payload/cameras/0/transform3d","/payload/cameras/1/transform2d"];
    for path in paths { for value in &values {let mut input=base.clone();*input.pointer_mut(path).unwrap()=value.clone();compare(&input);} }
    for field in ["asset","texture","transform3d","worldMatrix","id","visible","tint"] {let mut input=base.clone();input["payload"]["drawables"][0].as_object_mut().unwrap().remove(field);compare(&input);}
    for generation in 0..20 {
        let mut input=base.clone();input["tick"]=json!(generation);
        input["payload"]["drawables"][0]["worldMatrix"][12]=json!(generation as f64 *0.25);
        input["payload"]["drawables"][0]["texture"]["derivedHash"]=json!(format!("{generation:064x}"));
        input["payload"]["drawables"][1]["visible"]=json!(generation%2==0);
        input["payload"]["drawables"].as_array_mut().unwrap().reverse();compare(&input);
    }
    let mut input=base.clone();input["payload"]["controller"]=json!({});compare(&input);
    let mut input=base.clone();input["payload"]["drawables"][0]["animation"]=json!({"schemaVersion":"1.8.0"});compare(&input);
    println!("snapshot-reference:121 input variants; exact item/camera/color/error comparisons");
}
#[test]
fn full_scale_projection_reduces_temporary_allocations(){
    let snapshot=json!({"tick":123,"payload":{"drawables":(0..1024).map(mesh).collect::<Vec<_>>()}});
    let (before,old_count)=observed(||original::snapshot_render_items(&snapshot).unwrap());
    let (after,new_count)=observed(||super::snapshot_render_items(&snapshot).unwrap());
    assert_eq!(format!("{before:?}"),format!("{after:?}"));assert_eq!(after.len(),1024);
    assert!(old_count>new_count+1024*20,"old {old_count} new {new_count}");
    println!("snapshot-allocation-work:{}",json!({"drawables":1024,"before":old_count,"after":new_count,"saved":old_count-new_count}));
}
