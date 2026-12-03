//! Cold source-definition identity; excludes evolved state and backend handles.
use crate::{Result, error};
use ciborium::Value;
use serde::Serialize;
use sha2::{Digest, Sha256};

pub(super) fn fingerprint(value: &impl Serialize) -> Result<[u8; 32]> {
    let mut bytes = Vec::new();
    ciborium::into_writer(value, &mut bytes)
        .map_err(|_| error("PHYSICS_DEFINITION_INVALID", None))?;
    Ok(Sha256::digest(bytes).into())
}

pub(super) fn body(
    dimension: u8,
    body: &impl Serialize,
    collider: &impl Serialize,
) -> Result<[u8; 32]> { body_with_motion(dimension,body,collider,None) }
pub(super) fn body_with_motion(dimension:u8,body:&impl Serialize,collider:&impl Serialize,motion:Option<&str>)->Result<[u8;32]>{
    // The definition has always excluded live state. Select its exact existing
    // fields before converting to CBOR values, instead of walking whole bodies.
    let mut values = vec![Value::Text("physics-body-definition/1".into()), Value::Integer(dimension.into())];
    values.extend(body.serialize(Fields::new(&[
        ("body_type",None),("damping",None),("forces",Some("gravity_scale")),
    ])).map_err(|_|error("PHYSICS_DEFINITION_INVALID",None))?);
    values.extend(collider.serialize(Fields::new(&[
        ("shape",None),("material",None),("coll_type",None),("flags",None),
        ("mprops",None),("contact_skin",None),("parent",Some("pos_wrt_parent")),
    ])).map_err(|_|error("PHYSICS_DEFINITION_INVALID",None))?);
    if let Some(motion)=motion {values[2]=Value::Text(motion.into());}
    fingerprint(&Value::Array(values))
}

// Private projection of trusted, version-pinned backend Serialize structs.
// It never parses external state or replaces solver/source validation.
type FieldSpec<'a> = &'a [(&'static str, Option<&'static str>)];
type FieldError = ciborium::value::Error;
struct Fields<'a> {spec:FieldSpec<'a>,values:Vec<Option<Value>>}
fn field_error()->FieldError { <FieldError as serde::ser::Error>::custom("Incompatible physics definition fields") }
impl<'a> Fields<'a> {
    fn new(spec:FieldSpec<'a>)->Self{Self{spec,values:vec![None;spec.len()]}}
}
impl serde::ser::SerializeStruct for Fields<'_> {
    type Ok=Vec<Value>;type Error=FieldError;
    fn serialize_field<T:Serialize+?Sized>(&mut self,key:&'static str,value:&T)->std::result::Result<(),FieldError>{
        if let Some(index)=self.spec.iter().position(|(name,_)|*name==key) {
            if self.values[index].is_some(){return Err(field_error());}
            self.values[index]=Some(match self.spec[index].1 {
                Some(child)=>value.serialize(Fields::new(&[(child,None)]))?.pop().ok_or_else(field_error)?,
                None=>Value::serialized(value)?,
            });
        }
        Ok(())
    }
    fn end(self)->std::result::Result<Vec<Value>,FieldError>{
        self.values.into_iter().map(|v|v.ok_or_else(field_error)).collect()
    }
}
macro_rules! unsupported_scalar {
    ($($name:ident($t:ty)),* $(,)?) => {$ (
        fn $name(self,_value:$t)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    )*};
}
impl<'a> serde::Serializer for Fields<'a> {
    type Ok=Vec<Value>;type Error=FieldError;
    type SerializeSeq=serde::ser::Impossible<Self::Ok,Self::Error>;
    type SerializeTuple=serde::ser::Impossible<Self::Ok,Self::Error>;
    type SerializeTupleStruct=serde::ser::Impossible<Self::Ok,Self::Error>;
    type SerializeTupleVariant=serde::ser::Impossible<Self::Ok,Self::Error>;
    type SerializeMap=serde::ser::Impossible<Self::Ok,Self::Error>;
    type SerializeStruct=Self;
    type SerializeStructVariant=serde::ser::Impossible<Self::Ok,Self::Error>;
    unsupported_scalar!(serialize_bool(bool),serialize_i8(i8),serialize_i16(i16),serialize_i32(i32),serialize_i64(i64),serialize_i128(i128),serialize_u8(u8),serialize_u16(u16),serialize_u32(u32),serialize_u64(u64),serialize_u128(u128),serialize_f32(f32),serialize_f64(f64),serialize_char(char),serialize_str(&str),serialize_bytes(&[u8]));
    fn serialize_none(self)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    fn serialize_unit(self)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    fn serialize_unit_struct(self,_name:&'static str)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    fn serialize_unit_variant(self,_name:&'static str,_index:u32,_variant:&'static str)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    fn serialize_some<T:Serialize+?Sized>(self,value:&T)->std::result::Result<Self::Ok,Self::Error>{value.serialize(self)}
    fn serialize_newtype_struct<T:Serialize+?Sized>(self,_name:&'static str,value:&T)->std::result::Result<Self::Ok,Self::Error>{value.serialize(self)}
    fn serialize_newtype_variant<T:Serialize+?Sized>(self,_name:&'static str,_index:u32,_variant:&'static str,_value:&T)->std::result::Result<Self::Ok,Self::Error>{Err(field_error())}
    fn serialize_seq(self,_len:Option<usize>)->std::result::Result<Self::SerializeSeq,Self::Error>{Err(field_error())}
    fn serialize_tuple(self,_len:usize)->std::result::Result<Self::SerializeTuple,Self::Error>{Err(field_error())}
    fn serialize_tuple_struct(self,_name:&'static str,_len:usize)->std::result::Result<Self::SerializeTupleStruct,Self::Error>{Err(field_error())}
    fn serialize_tuple_variant(self,_name:&'static str,_index:u32,_variant:&'static str,_len:usize)->std::result::Result<Self::SerializeTupleVariant,Self::Error>{Err(field_error())}
    fn serialize_map(self,_len:Option<usize>)->std::result::Result<Self::SerializeMap,Self::Error>{Err(field_error())}
    fn serialize_struct(self,_name:&'static str,_len:usize)->std::result::Result<Self::SerializeStruct,Self::Error>{Ok(self)}
    fn serialize_struct_variant(self,_name:&'static str,_index:u32,_variant:&'static str,_len:usize)->std::result::Result<Self::SerializeStructVariant,Self::Error>{Err(field_error())}
    fn is_human_readable(&self)->bool{false}
}

#[cfg(test)]
mod projection_tests {
    use super::*;
    #[derive(Serialize)] struct Incomplete {other:u32}
    struct Duplicate;
    impl Serialize for Duplicate {
        fn serialize<S:serde::Serializer>(&self,s:S)->std::result::Result<S::Ok,S::Error>{
            use serde::ser::SerializeStruct;
            let mut fields=s.serialize_struct("Duplicate",2)?;
            fields.serialize_field("required",&1)?;fields.serialize_field("required",&2)?;fields.end()
        }
    }
    #[test]
    fn selected_field_projection_rejects_missing_duplicate_and_incompatible_records(){
        let spec=&[("required",None)];
        assert!(Incomplete{other:1}.serialize(Fields::new(spec)).is_err());
        assert!(Duplicate.serialize(Fields::new(spec)).is_err());
        assert!(Option::<Incomplete>::None.serialize(Fields::new(spec)).is_err());
        assert!(vec![1,2].serialize(Fields::new(spec)).is_err());
    }
}
