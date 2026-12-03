//! OS accessibility bridge values; UI owns semantic content, Interaction owns focus.
pub use ai_game_core::accessibility::{Action, Request, Tree};
#[derive(Clone,Debug,PartialEq)]
/// accessibility-tree/1 exposes committed text for reading and focus only.
/// UI retains its editable document and Interaction retains IME/focus tickets.
/// No system SetValue, caret or selection mutation is supported by this port.
pub struct TextEntry { pub value:String, pub focused:bool, pub bounds:[f64;4] }
#[derive(Clone,Debug)]
pub struct Frame { pub title:String, pub language:String, pub tree:Option<Tree>, pub text:Option<TextEntry>, pub scale:f64 }
impl Frame {
    pub fn same(&self,other:&Self)->bool {
        self.title==other.title && self.language==other.language && self.text==other.text && self.scale==other.scale && match (&self.tree,&other.tree){
            (None,None)=>true,(Some(a),Some(b))=>a.owner==b.owner && a.revision==b.revision && a.focus==b.focus && std::sync::Arc::ptr_eq(&a.nodes,&b.nodes),_=>false}
    }
    pub fn validate(&self)->Result<(),&'static str>{
        if self.title.len()>4096 || self.language.len()>64 || !self.scale.is_finite() || self.scale<=0. || self.scale>64. {return Err("ACCESSIBILITY_FRAME_INVALID");}
        if let Some(tree)=&self.tree{tree.validate()?;}
        if self.text.as_ref().is_some_and(|t|t.value.len()>4096 || t.bounds.iter().any(|v|!v.is_finite() || v.abs()>1_000_000_000.) || t.bounds[2]<0. || t.bounds[3]<0.) {return Err("ACCESSIBILITY_TEXT_LIMIT");} Ok(())
    }
}
#[derive(Clone,Debug)]
pub enum Event { Ui(Request), TextFocus }
