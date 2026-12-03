//! CA01 exercises the real COM provider methods without an external application.
use accesskit::{Action, ActionRequest, Node, NodeId, Role, TreeId, TreeInfo, TreeUpdate};
use accesskit_consumer::Tree;
use std::sync::{Arc, Mutex};
use windows::{core::*, Win32::{Foundation::HWND, UI::Accessibility::*}};
use crate::{context::{ActionHandlerNoMut, Context}, node::PlatformNode, window_handle::WindowHandle};

struct Requests(Arc<Mutex<Vec<ActionRequest>>>);
impl ActionHandlerNoMut for Requests {
    fn do_action(&self, request: ActionRequest) { self.0.lock().unwrap().push(request); }
}
fn fixture(read_only: bool, writable_actions: bool) -> (Arc<Context>, ComObject<PlatformNode>, Arc<Mutex<Vec<ActionRequest>>>) {
    let mut root=Node::new(Role::Window);root.set_children([NodeId(2)]);
    let mut entry=Node::new(Role::TextInput);entry.set_value("中文🙂a\u{301}");entry.add_action(Action::Focus);
    if read_only { entry.set_read_only(); }
    if writable_actions { entry.add_action(Action::SetValue);entry.add_action(Action::SetTextSelection); }
    entry.set_children([NodeId(3)]);
    let mut run=Node::new(Role::TextRun);run.set_value("中文🙂a\u{301}");run.set_character_lengths(vec![3,3,4,1,2]);
    let tree=Tree::new(TreeUpdate{tree_id:TreeId::ROOT,tree:Some(TreeInfo::new(NodeId(1))),nodes:vec![(NodeId(1),root),(NodeId(2),entry),(NodeId(3),run)],focus:NodeId(2)},true);
    let id=tree.state().root().children().next().unwrap().id();
    let requests=Arc::new(Mutex::new(Vec::new()));
    let context=Context::new(WindowHandle(HWND::default()),tree,Arc::new(Requests(requests.clone())),false);
    let node=context.get_or_create_platform_node(id);
    (context,node,requests)
}

#[test]
fn ca01_read_only_native_value_and_range_reject_without_dispatch() {
    let (context,node,requests)=fixture(true,false);
    let value:IValueProvider=node.to_interface();
    let text:ITextProvider=node.to_interface();
    // SAFETY: these are live in-process providers; strings and interfaces outlive each call.
    unsafe {
        assert!(value.IsReadOnly().unwrap().as_bool());
        assert_eq!(value.Value().unwrap().to_string(),"中文🙂a\u{301}");
        assert_eq!(text.SupportedTextSelection().unwrap(),SupportedTextSelection_None);
        assert_eq!(value.SetValue(w!("replacement")).unwrap_err().code(),HRESULT(UIA_E_INVALIDOPERATION as i32));
        assert_eq!(text.DocumentRange().unwrap().Select().unwrap_err().code(),HRESULT(UIA_E_INVALIDOPERATION as i32));
        assert_eq!(value.Value().unwrap().to_string(),"中文🙂a\u{301}");
    }
    assert!(requests.lock().unwrap().is_empty());
    drop(context);
    // SAFETY: the COM object survives its retired Context and must report unavailable.
    unsafe { assert_eq!(value.Value().unwrap_err().code(),HRESULT(UIA_E_ELEMENTNOTAVAILABLE as i32)); }
}

#[test]
fn ca01_unsupported_actions_reject_and_declared_actions_remain_available() {
    let (_context,node,requests)=fixture(false,false);
    let value:IValueProvider=node.to_interface();
    let text:ITextProvider=node.to_interface();
    // SAFETY: all providers are in-process and their Context remains alive.
    unsafe {
        assert_eq!(value.SetValue(w!("replacement")).unwrap_err().code(),HRESULT(UIA_E_INVALIDOPERATION as i32));
        assert_eq!(text.DocumentRange().unwrap().Select().unwrap_err().code(),HRESULT(UIA_E_INVALIDOPERATION as i32));
    }
    assert!(requests.lock().unwrap().is_empty());
    let (_context,node,requests)=fixture(false,true);
    let value:IValueProvider=node.to_interface();
    let text:ITextProvider=node.to_interface();
    // SAFETY: this positive control declares writable operations on the same native provider.
    unsafe {
        value.SetValue(w!("replacement")).unwrap();
        text.DocumentRange().unwrap().Select().unwrap();
    }
    let requests=requests.lock().unwrap();
    assert_eq!(requests.len(),2);
    assert_eq!(requests[0].action,Action::SetValue);
    assert_eq!(requests[1].action,Action::SetTextSelection);
}
