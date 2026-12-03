//! Explicit /2 tree conversion. The old scalar SDK conversion is unchanged.
use super::{
    error,
    structured::{self, Budget},
};
use ai_game_script_quickjs::rquickjs::{Array, Atom, Object, Value, object::Filter};
use ai_game_script_quickjs::world_bindings::binding::throw;
use serde_json::Value as Json;

pub(super) fn from_js<'js>(v: &Value<'js>) -> ai_game_script_quickjs::rquickjs::Result<Json> {
    let plain = Object::new(v.ctx().clone())?.get_prototype();
    let array = Array::new(v.ctx().clone())?.as_object().get_prototype();
    copy(
        v,
        0,
        &mut Budget::default(),
        &mut Vec::new(),
        &plain,
        &array,
    )
}
fn copy<'js>(
    v: &Value<'js>,
    depth: usize,
    b: &mut Budget,
    stack: &mut Vec<Object<'js>>,
    plain: &Option<Object<'js>>,
    array_proto: &Option<Object<'js>>,
) -> ai_game_script_quickjs::rquickjs::Result<Json> {
    let ctx = v.ctx();
    let invalid = || throw(ctx, error("SDK_GAME_FLOW_SCHEMA"));
    b.node(depth).map_err(|e| throw(ctx, e))?;
    if let Some(v) = v.as_bool() {
        return Ok(Json::Bool(v));
    }
    if let Some(n) = v.as_number() {
        if !n.is_finite() || (n.fract() == 0.0 && n.abs() > 9_007_199_254_740_991.0) {
            return Err(invalid());
        }
        if n.fract() == 0.0 {
            #[allow(clippy::cast_possible_truncation)]
            let n = n as i64;
            return Ok(Json::Number(n.into()));
        }
        return Ok(Json::Number(
            serde_json::Number::from_f64(n).ok_or_else(invalid)?,
        ));
    }
    if let Some(s) = v.as_string() {
        let s = s.to_string()?;
        if s.len() > 8192 {
            return Err(invalid());
        }
        b.text(s.len()).map_err(|e| throw(ctx, e))?;
        return Ok(Json::String(s));
    }
    if v.is_function() {
        return Err(invalid());
    }
    let o = v.as_object().ok_or_else(invalid)?;
    if stack.contains(o) {
        return Err(invalid());
    }
    let a = v.as_array();
    let proto = o.get_prototype();
    if a.is_some() {
        if &proto != array_proto {
            return Err(invalid());
        }
    } else if proto.is_some() && &proto != plain {
        return Err(invalid());
    }
    let mut keys = Vec::new();
    for atom in o.own_keys::<Atom>(Filter::new().string().symbol()) {
        let atom = atom?;
        if !atom.to_value()?.is_string() {
            return Err(invalid());
        }
        let k = atom.to_string()?;
        if a.is_some() && k == "length" {
            continue;
        }
        if keys.len() >= if a.is_some() || depth == 0 { 256 } else { 64 } {
            return Err(invalid());
        }
        keys.push(k);
    }
    if o.keys::<Atom>().count() != keys.len() {
        return Err(invalid());
    }
    stack.push(o.clone());
    let result = if let Some(a) = a {
        b.array(a.len()).map_err(|e| throw(ctx, e))?;
        if keys.len() != a.len()
            || keys.iter().any(|k| {
                k.parse::<usize>()
                    .ok()
                    .is_none_or(|n| n >= a.len() || n.to_string() != *k)
            })
        {
            return Err(invalid());
        }
        let mut out = Vec::with_capacity(a.len());
        for item in a.iter::<Value>() {
            out.push(copy(&item?, depth + 1, b, stack, plain, array_proto)?);
        }
        Json::Array(out)
    } else {
        let mut out = serde_json::Map::new();
        for k in keys {
            if !structured::key(&k) {
                return Err(invalid());
            }
            b.text(k.len()).map_err(|e| throw(ctx, e))?;
            let value = o.get::<_, Value>(k.as_str())?;
            out.insert(k, copy(&value, depth + 1, b, stack, plain, array_proto)?);
        }
        Json::Object(out)
    };
    stack.pop();
    Ok(result)
}
