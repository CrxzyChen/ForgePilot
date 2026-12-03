//! Primitive-only inspection of compiler-created lexical readers. Never evaluates
//! user expressions or traverses properties, getters, proxies or toJSON/toString.
use rquickjs::{Array, Ctx, Function, Value};
use serde_json::{Value as Json, json};

pub fn snapshot<'js>(ctx: &Ctx<'js>, provider: Function<'js>, names: &[String], watches: &[String]) -> rquickjs::Result<(Vec<Json>, usize)> {
    let rows: Array = provider.call(())?;
    if rows.len() != names.len() || names.len() > 64 { return Err(rquickjs::Exception::throw_type(ctx, "SCRIPT_DEBUG_READERS")); }
    let mut out = Vec::new(); let mut bytes = 0; let mut omitted = 0;
    for (i, name) in names.iter().enumerate() {
        if !watches.is_empty() && !watches.contains(name) { continue; }
        let row: Array = rows.get(i)?;
        if row.len()!=2 || row.get::<String>(0)? != *name { return Err(rquickjs::Exception::throw_type(ctx,"SCRIPT_DEBUG_READERS")); }
        let read: Function = row.get(1)?;
        let mut value = match read.call::<_,Value>(()) {
            Ok(v) => primitive(ctx, &v)?,
            Err(_) => {ctx.catch(); json!({"kind":"UNAVAILABLE","reason":"uninitialized lexical binding"})}
        };
        value["name"] = name.clone().into();
        let size = serde_json::to_vec(&value).expect("primitive DTO").len();
        if bytes + size > 8192 { omitted += 1; continue; }
        bytes += size;out.push(value);
    }
    for name in watches.iter().filter(|n|!names.contains(n)) {
        let value=json!({"name":name,"kind":"UNAVAILABLE","reason":"not in current lexical scope"});
        let size=serde_json::to_vec(&value).expect("primitive DTO").len();
        if bytes+size>8192{omitted+=1;}else{bytes+=size;out.push(value);}
    }
    Ok((out,omitted))
}
fn primitive<'js>(ctx:&Ctx<'js>,v:&Value<'js>)->rquickjs::Result<Json>{
    if v.is_undefined(){return Ok(json!({"kind":"undefined"}));}
    if v.is_null(){return Ok(json!({"kind":"null"}));}
    if let Some(b)=v.as_bool(){return Ok(json!({"kind":"boolean","value":b}));}
    if let Some(n)=v.as_number(){return Ok(if n.is_finite(){json!({"kind":"number","value":n})}else{json!({"kind":"number","reason":n.to_string()})});}
    if let Some(s)=v.as_string(){
        // Fixed engine expression, called only with an actual primitive string.
        // Its intrinsic length cannot invoke user properties or Proxy traps.
        let length:Function=ctx.eval("(v)=>v.length")?;
        let len:usize=length.call((v.clone(),))?;
        if len>1024{return Ok(json!({"kind":"OMITTED","reason":"string byte budget"}));}
        let value=s.to_string()?;
        return Ok(if value.len()<=1024{json!({"kind":"string","value":value})}else{json!({"kind":"OMITTED","reason":"string byte budget"})});
    }
    Ok(json!({"kind":if v.is_function(){"function"}else if v.is_array(){"array"}else if v.is_object(){"object"}else{"opaque"},"reason":"properties are not evaluated"}))
}
