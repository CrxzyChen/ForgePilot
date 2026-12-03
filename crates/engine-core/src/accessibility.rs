//! Detached accessibility values. No native handles, layout, focus or device owners.
use std::{collections::BTreeSet, sync::Arc};
use serde::Serialize;

pub const MAX_NODES: usize = 4096;
pub const MAX_LABEL_BYTES: usize = 4096;
pub const MAX_TEXT_BYTES: usize = 1024 * 1024;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Role { Group, Button, Label, Image }
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Node { pub id: String, pub role: Role, pub label: String, pub bounds: [f64;4], pub enabled: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Tree { pub diagnostic:Option<&'static str>, pub owner: u64, pub revision: u64, pub nodes: Arc<Vec<Node>>, pub focus: Option<String> }
impl Tree {
    pub fn validate(&self) -> Result<(), &'static str> {
        if let Some(error)=self.diagnostic{return Err(error);}
        if self.owner==0 || self.revision==0 || self.nodes.len()>MAX_NODES { return Err("ACCESSIBILITY_TREE_LIMIT"); }
        let mut ids=BTreeSet::new(); let mut bytes=0usize;
        for n in self.nodes.iter() {
            bytes=bytes.checked_add(n.label.len()).ok_or("ACCESSIBILITY_TEXT_LIMIT")?;
            if n.id.is_empty() || n.id.len()>256 || !ids.insert(n.id.as_str()) || n.label.len()>MAX_LABEL_BYTES || bytes>MAX_TEXT_BYTES || n.bounds.iter().any(|v|!v.is_finite() || v.abs()>1_000_000_000.) || n.bounds[2]<0. || n.bounds[3]<0. {return Err("ACCESSIBILITY_NODE_INVALID");}
        }
        if self.focus.as_ref().is_some_and(|f|!self.nodes.iter().any(|n|&n.id==f && n.role==Role::Button && n.enabled)) {return Err("ACCESSIBILITY_FOCUS_INVALID");} Ok(())
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Action { Focus, Activate }
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Request { pub owner: u64, pub revision: u64, pub target: String, pub action: Action }
/// Explicit metadata fallback, never a claim about installed voices or pronunciation.
pub fn language(requested: &str) -> (&'static str,bool) {
    match requested { "und"=>("und",false),"en"=>("en",false),"zh-CN"=>("zh-CN",false),"zh-TW"=>("zh-TW",false),"ja"=>("ja",false),"ko"=>("ko",false),"ar"=>("ar",false),"he"=>("he",false),_=>("und",true) }
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn accessibility_limits_and_language_fallback_are_explicit(){
        let n=Node{id:"ok".into(),role:Role::Button,label:"中文 العربية".into(),bounds:[0.,0.,12.,12.],enabled:true};
        let mut t=Tree{diagnostic:None,owner:1,revision:1,nodes:Arc::new(vec![n.clone()]),focus:Some("ok".into())};assert_eq!(t.validate(),Ok(()));
        t.nodes=Arc::new(vec![n.clone(),n.clone()]);assert_eq!(t.validate(),Err("ACCESSIBILITY_NODE_INVALID"));
        let mut long=n.clone();long.label="x".repeat(MAX_LABEL_BYTES+1);t.nodes=Arc::new(vec![long]);assert!(t.validate().is_err());
        t.nodes=Arc::new(vec![n]);t.focus=Some("absent".into());assert_eq!(t.validate(),Err("ACCESSIBILITY_FOCUS_INVALID"));
        assert_eq!(language("zh-CN"),("zh-CN",false));assert_eq!(language("zz-unknown"),("und",true));
    }
}
