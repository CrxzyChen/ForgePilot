use serde_json::Value;
use std::sync::Arc;
#[derive(Clone, Debug)]
pub struct Snapshot(
    #[cfg(not(feature = "inspection"))]
    Arc<Value>,
    #[cfg(feature = "inspection")]
    pub Arc<Value>,
    Option<Arc<crate::projection::packet::Drawables>>,
);
impl Snapshot {
    pub fn shares_header(&self, other: &Self) -> bool { Arc::ptr_eq(&self.0, &other.0) }
    pub fn make_mut(&mut self) -> &mut Value {
        if let Some(rows) = self.1.take() {
            Arc::make_mut(&mut self.0)["payload"]["drawables"] = rows.iter().cloned().collect();
        }
        Arc::make_mut(&mut self.0)
    }
}
impl Snapshot {
    pub fn header(&self) -> &Value {
        &self.0
    }
    pub fn with_drawables(
        header: Value,
        rows: Option<Arc<crate::projection::packet::Drawables>>,
    ) -> Self {
        Self(Arc::new(header), rows)
    }
    pub fn shared_drawables(&self) -> Option<&crate::projection::packet::Drawables> {
        self.1.as_deref()
    }
    pub fn stamp(&mut self, identity: &ai_game_runtime::commit::CommitIdentity) {
        crate::frame::stamp(Arc::make_mut(&mut self.0), identity);
    }
    pub fn observe(&self) -> Value {
        serde_json::to_value(self).expect("Value serialization")
    }
}
impl crate::projection::packet::DrawSource for Snapshot {
    fn header(&self) -> &Value {
        &self.0
    }
    fn draws(&self) -> crate::projection::packet::DrawIter<'_> {
        self.1.as_ref().map_or_else(|| self.0.draws(), |r| r.iter())
    }
    fn retained(
        &self,
    ) -> (
        Arc<Value>,
        Option<Arc<crate::projection::packet::Drawables>>,
    ) {
        (self.0.clone(), self.1.clone())
    }
}
impl PartialEq for Snapshot {
    fn eq(&self, other: &Self) -> bool {
        self.observe() == other.observe()
    }
}
impl From<Value> for Snapshot {
    fn from(value: Value) -> Self {
        Self(Arc::new(value), None)
    }
}
impl serde::Serialize for Snapshot {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let Some(rows) = &self.1 else {
            return self.0.as_ref().serialize(s);
        };
        struct Payload<'a>(&'a Value, &'a crate::projection::packet::Drawables);
        impl serde::Serialize for Payload<'_> {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                let fields = self
                    .0
                    .as_object()
                    .ok_or_else(|| serde::ser::Error::custom("NATIVE_DISPLAY_PAYLOAD"))?;
                let mut map = s.serialize_map(Some(fields.len()))?;
                for (k, v) in fields {
                    if k == "drawables" {
                        map.serialize_entry(k, self.1)?;
                    } else {
                        map.serialize_entry(k, v)?;
                    }
                }
                map.end()
            }
        }
        let fields = self
            .0
            .as_object()
            .ok_or_else(|| serde::ser::Error::custom("NATIVE_DISPLAY_HEADER"))?;
        let mut map = s.serialize_map(Some(fields.len()))?;
        for (k, v) in fields {
            if k == "payload" {
                map.serialize_entry(k, &Payload(v, rows))?;
            } else {
                map.serialize_entry(k, v)?;
            }
        }
        map.end()
    }
}

