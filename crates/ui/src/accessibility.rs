//! UI semantic projection from resolved, clipped geometry. No OS or focus owner.
use ai_game_core::accessibility::{Node,Role};
fn node(id:&str,role:Role,label:&str,b:crate::Rect,visible:bool,enabled:bool)->Option<Node>{
    (visible && b.width>0. && b.height>0.).then(||Node{id:id.into(),role,label:label.into(),bounds:[b.x,b.y,b.width,b.height],enabled})
}
pub fn legacy(nodes:&[crate::document::ResolvedNode])->Result<Vec<Node>, &'static str>{
    use crate::document::Kind;
    budget(nodes.iter().map(|n|n.text.as_str()))?;
    Ok(nodes.iter().filter_map(|n|node(&n.id,match n.kind{Kind::Panel=>Role::Group,Kind::Button=>Role::Button,Kind::Label=>Role::Label},&n.text,n.clipped,n.visible,n.enabled)).collect())
}
pub fn styled(nodes:&[crate::document_v2::ResolvedNode])->Result<Vec<Node>, &'static str>{
    use crate::document_v2::Kind;
    budget(nodes.iter().map(|n|n.text.as_str()))?;
    Ok(nodes.iter().filter_map(|n|node(&n.id,match n.kind{Kind::Panel=>Role::Group,Kind::Button=>Role::Button,Kind::Label=>Role::Label,Kind::Image=>Role::Image},&n.text,n.clipped,n.visible,n.enabled)).collect())
}

fn budget<'a>(labels:impl Iterator<Item=&'a str>)->Result<(),&'static str>{
    let mut bytes=0usize;let mut count=0usize;
    for label in labels{count+=1;bytes=bytes.checked_add(label.len()).ok_or("ACCESSIBILITY_TEXT_LIMIT")?;
        if count>ai_game_core::accessibility::MAX_NODES || label.len()>ai_game_core::accessibility::MAX_LABEL_BYTES || bytes>ai_game_core::accessibility::MAX_TEXT_BYTES{return Err("ACCESSIBILITY_TEXT_LIMIT");}}
    Ok(())
}
