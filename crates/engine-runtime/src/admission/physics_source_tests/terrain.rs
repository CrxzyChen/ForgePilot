use super::*;
fn selected(code:&str)->Value {
    let mut v=source(true);
    let descriptor:Value=serde_json::from_str(include_str!("../../../../../schemas/native-terrain-component.json")).unwrap();
    let mut descriptor=descriptor;for f in descriptor["fields"].as_array_mut().unwrap(){f.as_object_mut().unwrap().remove("constraints");}
    let value=Value::Object(descriptor["fields"].as_array().unwrap().iter().map(|f|(f["name"].as_str().unwrap().to_owned(),f["default"].clone())).collect());
    v["registry"]["components"].as_array_mut().unwrap().push(descriptor);
    let key=json!({"object":"fixture:floor","component":"fixture:surface"});
    v["components"].as_array_mut().unwrap().push(json!([key,{"component_type":"terrain:surface","value":value}]));
    v["physics"]["world"]["bodies"][1]["shape"]=json!({"kind":"heightfield","surface":value,"component":key});
    v["modules"][0]["code"]=json!(code);v
}
#[test]
fn terrain_revision_commits_geometry_once_and_queries_observe_next_tick() {
    let code=r#"exports.run={onFixedUpdate(c){
      const h=c.queryPhysicsSnapshot({dimension:'3d',kind:'ray',origin:[0,8,0],direction:[0,-1,0],distance:20,limit:8,filter:{exclude:'fixture:body'}}).hits[0].point[1];
      if(c.tick===0){if(Math.abs(h)>.001)throw Error('cold floor');c.writeField('fixture:floor','fixture:surface','/depressions','[[0,0,5,5,2,0.5]]');c.writeField('fixture:floor','fixture:surface','/revision',1);}
      else if(Math.abs(h+2)>.001)throw Error('no depression '+h);
    }};"#;
    let mut run=open(selected(code)).unwrap();
    for tick in 0..20 {run.step(tick).unwrap();}
    assert_eq!(run.physics_work().unwrap().collider_updates,1);
    assert_eq!(run.capture_physics_checkpoint().unwrap_err().code,"TERRAIN_SAVE_UNAVAILABLE");
}
#[test]
fn terrain_stale_or_failed_guest_never_continues_as_success() {
    for (edit,expected) in [
        ("c.setComponentEnabled('fixture:floor','fixture:surface',false);","TERRAIN_SOURCE_MISMATCH"),
        ("c.writeField('fixture:floor','fixture:surface','/depressions','[[0,0,5,5,2,0.5]]');","TERRAIN_REVISION_CONFLICT"),
        ("c.writeField('fixture:floor','fixture:surface','/width',30);c.writeField('fixture:floor','fixture:surface','/revision',1);","TERRAIN_BASE_IMMUTABLE"),
        ("c.writeField('fixture:floor','fixture:surface','/depressions','[[0,0,5,5,2,0.5]]');c.writeField('fixture:floor','fixture:surface','/revision',1);throw Error('injected');","SDK_SYSTEM_FAILED")
    ] {
        let mut run=open(selected(&format!("exports.run={{onFixedUpdate(c){{{edit}}}}};"))).unwrap();
        assert_eq!(run.step(0).unwrap_err().code,expected);
        assert_eq!(run.physics_work().unwrap().collider_updates,0);
        assert_eq!(run.step(0).unwrap_err().code,"SDK_SESSION_FAILED");
    }
}

#[test]
fn terrain_excavation_settles_physical_agent_before_replanning() {
 let mut v=super::navigation_sdk::selected(r#"exports.run={onFixedUpdate(c){
  if(c.tick===0)c.navigate({agent:'agent:player',target:[2,.6,0]});
  if(c.tick===10){c.writeField('fixture:floor','fixture:surface','/depressions','[[0,0,3,3,0.8,0]]');c.writeField('fixture:floor','fixture:surface','/revision',1);}
  if(c.tick===11&&c.readField('fixture:body','fixture:transform','/position/y')>1)throw Error('floating after excavation');
  if(c.tick>10){const p=c.readField('fixture:body','fixture:transform','/position');const h=c.queryPhysicsSnapshot({dimension:'3d',kind:'ray',origin:[p.x,8,p.z],direction:[0,-1,0],distance:20,limit:8,filter:{exclude:'fixture:body'}}).hits[0].point[1];if(p.y-h>.86)throw Error('bridging concave ground '+(p.y-h));const n=c.readNavigation('agent:player');if(['outside','failed','unreachable'].includes(n.status))throw Error(JSON.stringify(n));}
  if(c.tick===240&&c.readNavigation('agent:player').following!=='Arrived')throw Error('no arrival '+JSON.stringify({p:c.readField('fixture:body','fixture:transform','/position'),n:c.readNavigation('agent:player')}));
 }};"#);
 let t=selected("");let descriptor=t["registry"]["components"].as_array().unwrap().last().unwrap().clone();
 v["registry"]["components"].as_array_mut().unwrap().push(descriptor);
 let mut component=t["components"].as_array().unwrap().last().unwrap().clone();
 for k in ["h00","h10","h01","h11"] {component[1]["value"][k]=json!(0.5);}
 v["components"].as_array_mut().unwrap().push(component.clone());
 v["physics"]["world"]["bodies"][1]["shape"]=json!({"kind":"heightfield","surface":component[1]["value"],"component":component[0]});
 let mut vertices=Vec::new();let mut triangles=Vec::new();
 for z in 0..=16 {for x in 0..=16 {vertices.push([x as f32*0.5-4.,0.5,z as f32*0.5-4.]);}}
 for z in 0..16 {for x in 0..16 {let a=z*17+x;triangles.extend([[a,a+17,a+1],[a+1,a+17,a+18]]);}}
 v["navigation"]["geometry"]=json!({"vertices":vertices,"triangles":triangles});
 let mut run=open(v).unwrap();for tick in 0..241 {run.step(tick).unwrap();}
 assert_eq!(run.navigation_work().unwrap().cooks,2);
 assert_eq!(run.physics_work().unwrap().collider_updates,1);
}
