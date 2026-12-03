//! Primitive contact caches are inspected as bounded values, not backend objects.
use crate::checkpoint_numeric::{pose, real, rotation, vector};
use crate::checkpoint_storage::{arena, array, field, fields, handle, uint};
use crate::{Result, error};
use ciborium::Value;
use std::collections::BTreeSet;

fn ensure(ok: bool) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(error("PHYSICS_SAVE_CONTACT_CACHE_INVALID", None))
    }
}
fn normal(v: &Value, n: usize, required: bool) -> Result<()> {
    let len = vector(v, n)?.iter().map(|x| x * x).sum::<f64>();
    ensure((len - 1.).abs() <= 0.0001 || (!required && len == 0.))
}
fn tangent(v: &Value, n: usize) -> Result<()> {
    vector(v, n - 1)?;
    Ok(())
}
fn manifold(v: &Value, n: usize, shapes:Option<[Option<&Value>;2]>,cluster:bool) -> Result<()> {
    fields(
        v,
        &[
            "points",
            "local_n1",
            "local_n2",
            "subshape1",
            "subshape2",
            "subshape_poses",
            "data",
        ],
    )?;
    if let Some(shapes)=shapes {
        let poses=field(v,"subshape_poses")?;
        if !poses.is_null(){fields(poses,&["pos1","pos2"])?;}
        for (i,shape) in shapes.into_iter().enumerate(){
            let sub=uint(field(v,if i==0{"subshape1"}else{"subshape2"})?)? as usize;
            let p=if poses.is_null(){&Value::Null}else{field(poses,if i==0{"pos1"}else{"pos2"})?};
            if let Some(shape)=shape {
                if let Ok(compound)=field(shape,"Compound"){
                    let parts=array(field(compound,"shapes")?)?;let part=parts.get(sub).ok_or_else(||error("PHYSICS_SAVE_CONTACT_CACHE_INVALID",None))?;
                    if cluster {ensure(p.is_null())?;}else{ensure(crate::checkpoint_shapes::same(p,&array(part)?[0])?)?;}
                }else{ensure(sub==0&&p.is_null())?;}
            }else{ensure(sub<crate::MAX_PARTS)?;if !p.is_null(){pose(p,n)?;}}
        }
    }else{
        ensure(uint(field(v, "subshape1")?)? == 0 && uint(field(v, "subshape2")?)? == 0)?;
        ensure(field(v, "subshape_poses")?.is_null())?;
    }
    let points = array(field(v, "points")?)?;
    ensure(n != 2 || points.len() <= 2)?;
    for key in ["local_n1", "local_n2"] {
        normal(field(v, key)?, n, !points.is_empty())?;
    }
    for point in points {
        fields(
            point,
            &["local_p1", "local_p2", "dist", "fid1", "fid2", "data"],
        )?;
        for key in ["local_p1", "local_p2"] {
            vector(field(point, key)?, n)?;
        }
        real(field(point, "dist")?)?;
        for key in ["fid1", "fid2"] {
            ensure(uint(field(point, key)?)? <= u32::MAX as u64)?;
        }
        let data = field(point, "data")?;
        let mut names = vec![
            "impulse",
            "tangent_impulse",
            "warmstart_impulse",
            "warmstart_tangent_impulse",
            "solver_dp1",
            "solver_dp2",
        ];
        if n == 3 {
            names.extend(["warmstart_twist_impulse", "warmstart_tangent_world"]);
        }
        fields(data, &names)?;
        for key in ["impulse", "warmstart_impulse"] {
            real(field(data, key)?)?;
        }
        for key in ["tangent_impulse", "warmstart_tangent_impulse"] {
            tangent(field(data, key)?, n)?;
        }
        for key in ["solver_dp1", "solver_dp2"] {
            vector(field(data, key)?, n)?;
        }
        if n == 3 {
            real(field(data, "warmstart_twist_impulse")?)?;
            vector(field(data, "warmstart_tangent_world")?, 3)?;
        }
    }
    let data = field(v, "data")?;
    fields(
        data,
        &[
            "rigid_body1",
            "rigid_body2",
            "solver_flags",
            "solver_color",
            "solver_body_ids",
            "graph_pos",
            "normal",
            "solver_contacts",
            "relative_dominance",
            "user_data",
            "friction",
            "restitution",
        ],
    )?;
    ensure(uint(field(data, "solver_flags")?)? <= 1 && uint(field(data, "user_data")?)? == 0)?;
    for key in ["friction", "restitution"] {
        ensure((0. ..=1.).contains(&real(field(data, key)?)?))?;
    }
    let dominance = field(data, "relative_dominance")?
        .as_integer()
        .and_then(|i| i16::try_from(i).ok())
        .ok_or_else(|| error("PHYSICS_SAVE_CONTACT_CACHE_INVALID", None))?;
    ensure((-255..=255).contains(&dominance))?;
    let contacts = array(field(data, "solver_contacts")?)?;
    ensure(n != 2 || contacts.len() <= 2)?;
    normal(field(data, "normal")?, n, !contacts.is_empty())?;
    let mut ids = BTreeSet::new();
    for contact in contacts {
        let mut names = vec![
            "anchor1",
            "anchor2",
            "dist",
            "tangent_velocity",
            "contact_id",
        ];
        if n == 3 {
            names.push("padding");
        }
        fields(contact, &names)?;
        for key in ["anchor1", "anchor2", "tangent_velocity"] {
            vector(field(contact, key)?, n)?;
        }
        real(field(contact, "dist")?)?;
        if n == 3 {
            ensure(vector(field(contact, "padding")?, 1)? == [0.])?;
        }
        let id = array(field(contact, "contact_id")?)?;
        ensure(id.len() == 1)?;
        let id = uint(&id[0])?;
        ensure(id <= u32::MAX as u64)?;
        let index = id & 0x7fff_ffff;
        ensure(index < points.len() as u64 && ids.insert(index))?;
    }
    Ok(())
}
pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {validate_policy(value,dimension,false)}
pub(super) fn validate_policy(value:&Value,dimension:u8,extended:bool)->Result<()> {
    let n = dimension as usize;
    let backend = &array(value)?[3];
    let bodies_storage = field(field(backend, "bodies")?, "bodies")?;
    let bodies = arena(bodies_storage)?;
    let slots = array(field(bodies_storage, "items")?)?.len();
    let generation = uint(field(bodies_storage, "generation")?)?;
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let narrow = field(backend, "narrow_phase")?;
    let edges = array(field(
        field(field(narrow, "contact_graph")?, "graph")?,
        "edges",
    )?)?;
    for edge in edges {
        let pair = field(edge, "weight")?;
        ensure(uint(field(pair, "event_status")?)? <= 3)?;
        let collider_ids = [
            handle(field(pair, "collider1")?)?,
            handle(field(pair, "collider2")?)?,
        ];
        let rigid = field(field(pair, "contacts")?, "Rigid")?;
        let shapes=[colliders.get(&collider_ids[0]).map(|c|field(c,"shape")).transpose()?,colliders.get(&collider_ids[1]).map(|c|field(c,"shape")).transpose()?];
        if extended { workspace(rigid,shapes)?; } else { ensure(field(rigid,"workspace")?.is_null())?; }
        for key in ["manifolds", "solver_clusters"] {
            for m in array(field(rigid, key)?)? {
                let shapes=if extended{Some([colliders.get(&collider_ids[0]).map(|c|field(c,"shape")).transpose()?,colliders.get(&collider_ids[1]).map(|c|field(c,"shape")).transpose()?])}else{None};
                manifold(m, n,shapes,extended&&key=="solver_clusters")?;
                let populated = !array(field(m, "points")?)?.is_empty();
                let data = field(m, "data")?;
                for (side, key) in ["rigid_body1", "rigid_body2"].iter().enumerate() {
                    let body_id = field(data, key)?;
                    if body_id.is_null() {
                        ensure(!populated)?;
                        continue;
                    }
                    let h = handle(body_id)?;
                    if let Some(collider) = colliders.get(&collider_ids[side]) {
                        ensure(h == handle(field(field(collider, "parent")?, "handle")?)?)?;
                    } else {
                        let successor = bodies
                            .range((h.0, 0)..=(h.0, u32::MAX))
                            .next()
                            .map_or(generation, |(id, _)| id.1 as u64);
                        ensure(
                            bodies.contains_key(&h)
                                || ((h.0 as usize) < slots && (h.1 as u64) < successor),
                        )?;
                    }
                }
            }
        }
        let recycle = field(rigid, "recycle_state")?;
        if !recycle.is_null() {
            fields(
                recycle,
                &["pos12", "rot1", "rot2", "max_extent", "max_drift"],
            )?;
            pose(field(recycle, "pos12")?, n)?;
            for key in ["rot1", "rot2"] {
                rotation(field(recycle, key)?, n)?;
            }
            for key in ["max_extent", "max_drift"] {
                ensure(real(field(recycle, key)?)? >= 0.)?;
            }
        }
    }
    Ok(())
}

// Composite workspaces index the previous manifold vector directly on the next
// query. Admit only the bounded compound variants and a bijection of live IDs.
fn workspace(rigid:&Value,shapes:[Option<&Value>;2])->Result<()> {
    let w=field(rigid,"workspace")?;if w.is_null(){return Ok(());}
    let map=w.as_map().ok_or_else(||error("PHYSICS_SAVE_CONTACT_CACHE_INVALID",None))?;ensure(map.len()==1)?;
    let kind=map[0].0.as_text().unwrap_or("");let dual=kind=="CompositeShapeCompositeShapeContactManifoldsWorkspace";
    ensure(dual||kind=="CompositeShapeShapeContactManifoldsWorkspace")?;
    let body=&map[0].1;fields(body,&["timestamp","sub_detectors"])?;
    let timestamp=field(body,"timestamp")?.as_bool().ok_or_else(||error("PHYSICS_SAVE_CONTACT_CACHE_INVALID",None))?;
    let manifolds=array(field(rigid,"manifolds")?)?;
    let detectors=field(body,"sub_detectors")?.as_map().ok_or_else(||error("PHYSICS_SAVE_CONTACT_CACHE_INVALID",None))?;
    ensure(detectors.len()==manifolds.len()&&detectors.len()<=crate::MAX_PARTS*crate::MAX_PARTS)?;
    let compound=shapes.map(|s|s.and_then(|s|field(s,"Compound").ok()));
    let side=if compound[0].is_some(){0}else{1};
    if shapes.iter().all(Option::is_some){ensure(if dual{compound.iter().all(Option::is_some)}else{compound.iter().filter(|s|s.is_some()).count()==1})?;}
    let mut seen=BTreeSet::new();let mut keys=BTreeSet::new();
    for (key,d) in detectors {
        fields(d,&["manifold_id","timestamp"])?;ensure(field(d,"timestamp")?.as_bool()==Some(timestamp))?;
        let id=uint(field(d,"manifold_id")?)? as usize;ensure(id<manifolds.len()&&seen.insert(id))?;
        let m=&manifolds[id];let actual=[uint(field(m,"subshape1")?)?,uint(field(m,"subshape2")?)?];
        let expected=if dual {let k=array(key)?;ensure(k.len()==2)?;[uint(&k[0])?,uint(&k[1])?]}else{let mut k=[0;2];k[side]=uint(key)?;k};
        ensure(expected.iter().all(|k|*k<crate::MAX_PARTS as u64)&&keys.insert(expected))?;
        // The composite/composite dispatcher may traverse the larger BVH first.
        let flipped=if dual&&compound.iter().all(Option::is_some){
            let extent=|c:&Value|->Result<f64>{let aabb=field(c,"aabb")?;let min=vector(field(aabb,"mins")?,if let Some(a)=field(aabb,"mins")?.as_array(){a.len()}else{0})?;let max=vector(field(aabb,"maxs")?,min.len())?;Ok(min.iter().zip(max).map(|(a,b)|(b-a)*(b-a)).sum())};
            extent(compound[0].unwrap())?<extent(compound[1].unwrap())?
        }else{false};
        ensure(actual==if flipped{[expected[1],expected[0]]}else{expected})?;
    }
    Ok(())
}
