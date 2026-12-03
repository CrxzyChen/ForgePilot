//! System adapters consume detached semantics; no UI, Runtime or World import.
use ai_game_platform_api::accessibility::{Event,Frame};
use std::sync::Arc;
use winit::{event_loop::ActiveEventLoop,window::Window,event::WindowEvent};
pub const fn supported()->bool{cfg!(any(target_os="windows",target_os="linux",target_os="macos"))}

#[cfg(any(target_os="windows",target_os="linux",target_os="macos"))]
mod desktop {
    use super::*;
    use accesskit::{Action,ActionHandler,ActionRequest,ActivationHandler,DeactivationHandler,Node,NodeId,Role,TreeInfo,TreeUpdate};
    use ai_game_core::accessibility::{Action as Intent,Request,Role as SemanticRole};
    use std::{collections::{BTreeMap,VecDeque},sync::{Mutex,Weak}};
    const ROOT:NodeId=NodeId(1);
    struct Shared { full:TreeUpdate, actions:BTreeMap<NodeId,Event>, queue:VecDeque<Event>, rejected:u64, active:bool, closed:bool }
    struct Handler { state:Arc<Mutex<Shared>>, window:Weak<Window> }
    impl ActivationHandler for Handler { fn request_initial_tree(&mut self)->Option<TreeUpdate>{let mut s=self.state.lock().ok()?;if s.closed{return None;}s.active=true;Some(s.full.clone())} }
    impl ActionHandler for Handler { fn do_action(&mut self,r:ActionRequest){
        let Ok(mut s)=self.state.lock()else{return;};if s.closed{return;}
        if r.target_tree!=accesskit::TreeId::ROOT{s.rejected+=1;return;}
        let Some(mut e)=s.actions.get(&r.target_node).cloned()else{s.rejected+=1;return;};
        match (&mut e,r.action){(Event::Ui(v),Action::Focus)=>v.action=Intent::Focus,(Event::Ui(v),Action::Click)=>v.action=Intent::Activate,(Event::TextFocus,Action::Focus)=>{},_=>{s.rejected+=1;return;}}
        if r.data.is_some() || s.queue.len()>=32{s.rejected+=1;return;}s.queue.push_back(e);drop(s);if let Some(w)=self.window.upgrade(){w.request_redraw();}
    } }
    impl DeactivationHandler for Handler { fn deactivate_accessibility(&mut self){if let Ok(mut s)=self.state.lock(){s.active=false;s.queue.clear();}} }
    pub struct Bridge { adapter:accesskit_winit::Adapter, state:Arc<Mutex<Shared>>, previous:Option<Frame>, ids:BTreeMap<(u64,u64,String),NodeId>, next:u64, updates:u64, retired:bool }
    impl std::fmt::Debug for Bridge {fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result{f.debug_struct("AccessibilityBridge").field("updates",&self.updates).field("retired",&self.retired).finish()}}
    fn root(title:&str)->TreeUpdate{let mut n=Node::new(Role::Window);n.set_label(title);TreeUpdate{tree_id:accesskit::TreeId::ROOT,nodes:vec![(ROOT,n)],tree:Some(TreeInfo::new(ROOT)),focus:ROOT}}
    fn semantic_node(role:SemanticRole, text:&str)->Node {
        let mut node=Node::new(match role{SemanticRole::Group=>Role::GenericContainer,SemanticRole::Button=>Role::Button,SemanticRole::Label=>Role::Label,SemanticRole::Image=>Role::Image});
        // AccessKit static text is its value; label is an accessible control name.
        if role==SemanticRole::Label{node.set_value(text);}else{node.set_label(text);}
        node
    }
    fn text_run(value:&str)->Node {
        let mut node=Node::new(Role::TextRun);
        node.set_value(value);
        // The existing UI document permits selection at UTF-8 scalar boundaries.
        node.set_character_lengths(value.chars().map(|c|c.len_utf8() as u8).collect::<Vec<_>>());
        node
    }
    fn text_entry(value:&str)->Node {
        let mut node=Node::new(Role::TextInput);
        node.set_label("Text input");
        node.set_value(value);
        // This OS projection is read-only; ordinary UI keyboard/IME editing is unchanged.
        // SetValue and SetTextSelection are deliberately not advertised.
        node.set_read_only();
        node.add_action(Action::Focus);
        node
    }
    impl Bridge {
        pub fn new(e:&ActiveEventLoop,w:&Arc<Window>,title:&str)->Self{
            let state=Arc::new(Mutex::new(Shared{full:root(title),actions:BTreeMap::new(),queue:VecDeque::new(),rejected:0,active:false,closed:false}));
            let handler=||Handler{state:state.clone(),window:Arc::downgrade(w)};
            let adapter=accesskit_winit::Adapter::with_direct_handlers(e,w,handler(),handler(),handler());
            Self{adapter,state,previous:None,ids:BTreeMap::new(),next:2,updates:0,retired:false}
        }
        pub fn process(&mut self,w:&Window,event:&WindowEvent){self.adapter.process_event(w,event);}
        pub fn publish(&mut self,frame:Frame)->Result<(),String>{
            if self.retired{return Err("ACCESSIBILITY_RETIRED".into());}
            if self.previous.as_ref().is_some_and(|old|old.same(&frame)){return Ok(());}
            frame.validate().map_err(str::to_owned)?;
            let mut update=root(&frame.title);let mut children=Vec::new();let mut ids=BTreeMap::new();let mut actions=BTreeMap::new();
            let (language,_)=ai_game_core::accessibility::language(&frame.language);
            update.nodes[0].1.set_language(language);
            if let Some(tree)=&frame.tree{for n in tree.nodes.iter(){
                let key=(tree.owner,tree.revision,n.id.clone());
                let id=if let Some(id)=self.ids.get(&key){*id}else{let id=NodeId(self.next);self.next=self.next.checked_add(1).ok_or("ACCESSIBILITY_ID_EXHAUSTED")?;id};ids.insert(key,id);
                let mut node=semantic_node(n.role, &n.label);
                node.set_bounds(accesskit::Rect::new(n.bounds[0]*frame.scale,n.bounds[1]*frame.scale,(n.bounds[0]+n.bounds[2])*frame.scale,(n.bounds[1]+n.bounds[3])*frame.scale));
                if !n.enabled{node.set_disabled();}
                if n.enabled && n.role==SemanticRole::Button{node.add_action(Action::Focus);node.add_action(Action::Click);actions.insert(id,Event::Ui(Request{owner:tree.owner,revision:tree.revision,target:n.id.clone(),action:Intent::Focus}));}
                if tree.focus.as_deref()==Some(n.id.as_str()){update.focus=id;}children.push(id);update.nodes.push((id,node));
            }}
            if let Some(t)=&frame.text{
                let key=(0,0,String::from("host-text"));let id=if let Some(id)=self.ids.get(&key){*id}else{let id=NodeId(self.next);self.next=self.next.checked_add(1).ok_or("ACCESSIBILITY_ID_EXHAUSTED")?;id};ids.insert(key,id);
                let mut node=text_entry(&t.value);
                node.set_bounds(accesskit::Rect::new(t.bounds[0]*frame.scale,t.bounds[1]*frame.scale,(t.bounds[0]+t.bounds[2])*frame.scale,(t.bounds[1]+t.bounds[3])*frame.scale));
                let key=(0,0,String::from("host-text-run"));let run_id=if let Some(id)=self.ids.get(&key){*id}else{let id=NodeId(self.next);self.next=self.next.checked_add(1).ok_or("ACCESSIBILITY_ID_EXHAUSTED")?;id};ids.insert(key,run_id);
                node.set_children([run_id]);update.nodes.push((run_id,text_run(&t.value)));
                actions.insert(id,Event::TextFocus);if t.focused{update.focus=id;}children.push(id);update.nodes.push((id,node));
            }
            update.nodes[0].1.set_children(children);
            {let mut state=self.state.lock().map_err(|_|"ACCESSIBILITY_POISONED")?;state.full=update.clone();state.actions=actions;}
            self.adapter.update_if_active(||update);self.ids=ids;self.previous=Some(frame);self.updates+=1;Ok(())
        }
        pub fn drain(&mut self)->Vec<Event>{self.state.lock().map(|mut s|s.queue.drain(..).collect()).unwrap_or_default()}
        pub fn clear(&mut self){if self.retired{return;}let update=root("");if let Ok(mut s)=self.state.lock(){s.queue.clear();s.actions.clear();s.full=update.clone();}self.adapter.update_if_active(||update);self.previous=None;self.ids.clear();}
        pub fn retire(&mut self){self.clear();self.retired=true;if let Ok(mut s)=self.state.lock(){s.closed=true;s.active=false;}}
        pub fn report(&self)->serde_json::Value{let s=self.state.lock().expect("accessibility state");serde_json::json!({"supported":true,"active":s.active,"retired":self.retired,"updates":self.updates,"nodes":s.full.nodes.len(),"pending":s.queue.len(),"rejected":s.rejected,"owner":self.previous.as_ref().and_then(|f|f.tree.as_ref()).map(|t|t.owner),"revision":self.previous.as_ref().and_then(|f|f.tree.as_ref()).map(|t|t.revision),"language":self.previous.as_ref().map(|f|ai_game_core::accessibility::language(&f.language).0)})}
    }
    #[cfg(test)] mod tests {
        use super::*;
        #[test] fn accessible_text_is_read_only_without_disabling_focus_or_changing_value(){
            let node=text_entry("中文🙂a\u{301}");
            assert_eq!(node.role(),Role::TextInput);
            assert_eq!(node.value(),Some("中文🙂a\u{301}"));
            assert!(node.is_read_only());
            assert!(!node.is_disabled());
            assert!(node.supports_action(Action::Focus));
            assert!(!node.supports_action(Action::SetValue));
            assert!(!node.supports_action(Action::SetTextSelection));
            assert!(node.text_selection().is_none());
        }
        #[test] fn accessible_text_writes_and_selection_cannot_enter_focus_queue(){
            let id=NodeId(2);
            let state=Arc::new(Mutex::new(Shared{full:root("Text"),actions:[(id,Event::TextFocus)].into(),queue:VecDeque::new(),rejected:0,active:false,closed:false}));
            let mut handler=Handler{state:state.clone(),window:Weak::new()};
            for action in [Action::SetValue,Action::SetTextSelection] {
                for data in [None,Some(accesskit::ActionData::Value("unexpected".into()))] {
                    handler.do_action(ActionRequest{action,target_tree:accesskit::TreeId::ROOT,target_node:id,data});
                }
            }
            assert!(state.lock().unwrap().queue.is_empty());
            assert_eq!(state.lock().unwrap().rejected,4);
            handler.do_action(ActionRequest{action:Action::Focus,target_tree:accesskit::TreeId::ROOT,target_node:id,data:None});
            assert!(matches!(state.lock().unwrap().queue.pop_front(),Some(Event::TextFocus)));
            {let mut s=state.lock().unwrap();s.closed=true;s.actions.clear();}
            handler.do_action(ActionRequest{action:Action::Focus,target_tree:accesskit::TreeId::ROOT,target_node:id,data:None});
            assert!(state.lock().unwrap().queue.is_empty());
        }
        #[test] fn accessibility_static_text_uses_value_and_buttons_keep_names(){
            let text=semantic_node(SemanticRole::Label,"中文 العربية עברית");
            assert_eq!(text.value(),Some("中文 العربية עברית"));
            assert_eq!(text.label(),None);
            let button=semantic_node(SemanticRole::Button,"Start 开始");
            assert_eq!(button.label(),Some("Start 开始"));
            assert_eq!(button.value(),None);
        }
        #[test] fn accessibility_input_run_preserves_utf8_document_units(){
            let run=text_run("中文🙂a\u{301}");
            assert_eq!(run.value(),Some("中文🙂a\u{301}"));
            assert_eq!(run.character_lengths(),[3,3,4,1,2]);
            assert_eq!(run.character_lengths().iter().map(|v|usize::from(*v)).sum::<usize>(),run.value().unwrap().len());
            assert!(text_run("").character_lengths().is_empty());
        }
        #[test] fn accessibility_callback_is_bounded_and_retired_requests_cannot_return(){
            let id=NodeId(2);let request=Event::Ui(Request{owner:4,revision:8,target:"button".into(),action:Intent::Focus});
            let state=Arc::new(Mutex::new(Shared{full:root("Menu"),actions:[(id,request)].into(),queue:VecDeque::new(),rejected:0,active:false,closed:false}));
            let mut handler=Handler{state:state.clone(),window:Weak::new()};
            let action=|kind|ActionRequest{action:kind,target_tree:accesskit::TreeId::ROOT,target_node:id,data:None};
            assert_eq!(handler.request_initial_tree().unwrap().nodes.len(),1);
            for _ in 0..33{handler.do_action(action(Action::Click));}
            assert_eq!(state.lock().unwrap().queue.len(),32);assert_eq!(state.lock().unwrap().rejected,1);
            handler.deactivate_accessibility();assert!(state.lock().unwrap().queue.is_empty());
            handler.do_action(action(Action::SetValue));assert_eq!(state.lock().unwrap().rejected,2);
            {let mut s=state.lock().unwrap();s.closed=true;s.actions.clear();}
            handler.do_action(action(Action::Click));assert!(state.lock().unwrap().queue.is_empty());assert!(handler.request_initial_tree().is_none());
        }
    }
    impl Drop for Bridge {fn drop(&mut self){self.retire();}}
}
#[cfg(any(target_os="windows",target_os="linux",target_os="macos"))]
pub use desktop::Bridge;
#[cfg(not(any(target_os="windows",target_os="linux",target_os="macos")))]
#[derive(Debug)] pub struct Bridge;
#[cfg(not(any(target_os="windows",target_os="linux",target_os="macos")))]
impl Bridge {
    pub fn new(_e:&ActiveEventLoop,_w:&Arc<Window>,_title:&str)->Self{Self}
    pub fn process(&mut self,_w:&Window,_e:&WindowEvent){}
    pub fn publish(&mut self,_f:Frame)->Result<(),String>{Err("ACCESSIBILITY_PLATFORM_UNSUPPORTED".into())}
    pub fn drain(&mut self)->Vec<Event>{Vec::new()}
    pub fn clear(&mut self){}
    pub fn retire(&mut self){}
    pub fn report(&self)->serde_json::Value{serde_json::json!({"supported":false,"code":"ACCESSIBILITY_PLATFORM_UNSUPPORTED"})}
}
