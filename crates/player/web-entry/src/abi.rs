use ai_game_application::browser::{Session, MAX_MESSAGE};
use serde_json::{Value, json};
use std::cell::RefCell;
#[derive(Default)]
struct Transport { input: Vec<u8>, output: Vec<u8>, session: Option<Session> }
thread_local! { static HOST: RefCell<Transport> = RefCell::new(Transport::default()); }
fn output(host: &mut Transport, result:Result<Value,String>) {
    let value=match result {Ok(value)=>json!({"ok":true,"value":value}),Err(error)=>json!({"ok":false,"error":error})};
    host.output=serde_json::to_vec(&value).expect("finite bounded response");
}
// SAFETY (each export): the unique reactor symbol uses scalar WASM ABI values.
// Rust never dereferences a caller-provided pointer. JS writes only the returned
// initialized input allocation between calls; all lengths are checked here.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_input(len:u32)->u32 {
    if len as usize>MAX_MESSAGE {return 0;}
    HOST.with_borrow_mut(|h|{h.input.resize(len as usize,0);h.input.as_mut_ptr() as u32})
}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_call() {
    HOST.with_borrow_mut(|h|{
        let result=(||{
            let value:Value=serde_json::from_slice(&h.input).map_err(|_|"WEB_JSON_INVALID")?;
            if value["op"]=="open" {
                if h.session.is_some(){return Err("WEB_ALREADY_OPEN".into());}
                let session=Session::open(value["package"].clone())?;let state=session.observe();h.session=Some(session);Ok(state)
            }else{h.session.as_mut().ok_or("WEB_NOT_OPEN")?.command(value)}
        })();h.input.clear();output(h,result);
    });
}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_tick()->i32 {
    HOST.with_borrow_mut(|h|match h.session.as_mut().ok_or("WEB_NOT_OPEN".to_owned()).and_then(Session::advance){
        Ok(changed)=>i32::from(changed),Err(e)=>{output(h,Err(e));-1}
    })
}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_pending()->u32 {
    HOST.with_borrow_mut(|h|{
        if let Some(p)=h.session.as_ref().and_then(Session::pending) {
            h.output=serde_json::to_vec(p).expect("storage DTO");1
        }else{0}
    })
}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_output()->u32 {HOST.with_borrow(|h|h.output.as_ptr() as u32)}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_output_len()->u32 {HOST.with_borrow(|h|h.output.len() as u32)}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_frame()->u32 {HOST.with_borrow(|h|h.session.as_ref().map_or(0,|s|s.frame().as_ptr() as u32))}
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn web_frame_len()->u32 {HOST.with_borrow(|h|h.session.as_ref().map_or(0,|s|s.frame().len() as u32))}
