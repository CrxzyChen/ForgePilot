//! Android Activity/asset/JNI boundary. Raw handles never leave this OS adapter.
use super::{Error, Event, Roots};
use ai_game_platform_api::{input::Ime, mobile::TEXT_BYTES};
use jni::{objects::{JClass, JObject, JString, JValue}, sys::{jint, jlong}, JNIEnv, JavaVM, NativeMethod};
use std::{ffi::CString, io::Read, sync::OnceLock};
use winit::platform::android::activity::AndroidApp;

static APP: OnceLock<AndroidApp> = OnceLock::new();
static STARTUP_BLOCKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub fn startup_blocked() -> bool { STARTUP_BLOCKED.load(std::sync::atomic::Ordering::Acquire) }
pub fn startup_failed(){
    let _=activity_call(|env,activity|{env.call_method(activity,"startupFailed","()V",&[])?;Ok(())});
}
pub fn startup_frame(ready:usize,total:usize,far:usize)->Result<(),String>{
    activity_call(|env,activity|{
        env.call_method(activity,"startupFrame","(III)V",&[JValue::Int(ready as i32),JValue::Int(total as i32),JValue::Int(far as i32)])?;
        Ok(())
    }).map_err(|e|e.to_string())
}
pub fn destination_frame(ready:usize,total:usize,presented:bool)->Result<(),String>{
    activity_call(|env,activity|{
        env.call_method(activity,"destinationFrame","(IIZ)V",&[JValue::Int(ready as i32),JValue::Int(total as i32),JValue::Bool(presented.into())])?;
        Ok(())
    }).map_err(|e|e.to_string())
}
pub fn app() -> Result<&'static AndroidApp, Error> { APP.get().ok_or(Error::Uninitialized) }

fn activity_call<T>(call: impl FnOnce(&mut JNIEnv<'_>, &JObject<'_>)->jni::errors::Result<T>) -> Result<T, Error> {
    let app=self::app()?;
    // SAFETY: AndroidApp owns these JVM/global Activity handles for android_main's
    // lifetime. JObject has no destructor and must not be wrapped in AutoLocal/GlobalRef.
    #[allow(unsafe_code)]
    let (vm,activity)=unsafe {
        (JavaVM::from_raw(app.vm_as_ptr().cast()).map_err(|_|Error::Uninitialized)?,
         JObject::from_raw(app.activity_as_ptr().cast()))
    };
    let mut env=vm.attach_current_thread().map_err(|_|Error::Uninitialized)?;
    let result=call(&mut env,&activity).map_err(|_|Error::Unsupported);
    if env.exception_check().unwrap_or(true) {let _=env.exception_clear();return Err(Error::Unsupported);}
    result
}
extern "system" fn event(mut env: JNIEnv<'_>, _: JClass<'_>, kind: jint, generation: jlong, text: JString<'_>) {
    let result=(||->Result<(),Error>{
        if kind==10 {STARTUP_BLOCKED.store(false,std::sync::atomic::Ordering::Release);return Ok(())}
        let value=match kind {
            1=>Event::Foreground,2=>Event::Background,
            3=>Event::AudioInterrupted(true),4=>Event::AudioInterrupted(false),
            11=>Event::SpeechOutputLevel(u8::try_from(generation).map_err(|_|Error::Unsupported)?),
            12=>{
                let packed=u16::try_from(generation).map_err(|_|Error::Unsupported)?;
                let viseme=ai_game_platform_api::mobile::SpeechViseme::from_code((packed >> 8) as u8)
                    .ok_or(Error::Unsupported)?;
                Event::SpeechOutput {level:packed as u8,viseme}
            },
            7=>Event::Backspace{generation:generation as u64},
            8=>Event::Text{generation:generation as u64,value:Ime::Enabled},
            9=>Event::Text{generation:generation as u64,value:Ime::Disabled},
            5|6=>{
                if generation<0 || text.is_null(){return Err(Error::InvalidText);}
                // Bound the JVM UTF-16 length before allocating a Rust string.
                let length=env.call_method(&text,"length","()I",&[]).and_then(|v|v.i()).map_err(|_|Error::InvalidText)?;
                if length<0 || length as usize>TEXT_BYTES {return Err(Error::InvalidText);}
                let value:String=env.get_string(&text).map_err(|_|Error::InvalidText)?.into();
                if value.len()>TEXT_BYTES {return Err(Error::InvalidText);}
                Event::Text{generation:generation as u64,value:if kind==5 {Ime::Preedit(value,None)} else {Ime::Commit(value)}}
            },
            _=>return Err(Error::Unsupported),
        };
        super::push(value)
    })();
    if let Err(error)=result {
        if let Ok(mut ingress)=super::INGRESS.lock() {ingress.failed.get_or_insert(error);}
    }
    if let Some(app)=APP.get(){app.create_waker().wake();}
}
pub fn initialize(app: AndroidApp) -> Result<(), Error> {
    APP.set(app).map_err(|_|Error::AlreadyInitialized)?;
    let app=self::app()?;
    let private=app.internal_data_path().ok_or(Error::InvalidPath)?;
    if !private.is_absolute(){return Err(Error::InvalidPath);}
    let assets=app.asset_manager();
    STARTUP_BLOCKED.store(assets.open(c"game/startup-region.json").is_some(),std::sync::atomic::Ordering::Release);
    let name=CString::new("content-index.json").map_err(|_|Error::InvalidPath)?;
    let mut index=Vec::new();assets.open(&name).ok_or(Error::InvalidPackage)?
        .take(super::package::MAX_INDEX_BYTES as u64+1).read_to_end(&mut index).map_err(|_|Error::InvalidPackage)?;
    let content=super::package::project(&private.join("content"),&index,|path|{
        let path=CString::new(format!("game/{path}")).map_err(|_|Error::InvalidPath)?;
        Ok(Box::new(assets.open(&path).ok_or(Error::InvalidPackage)?) as Box<dyn Read>)
    })?;
    let data=private.join("storage");std::fs::create_dir_all(&data).map_err(|_|Error::PermissionDenied)?;
    super::install(Roots::checked(&content,&data)?)?;
    activity_call(|env,activity| {
        let class=env.get_object_class(activity)?;
        env.register_native_methods(class,&[NativeMethod{name:"nativeEvent".into(),sig:"(IJLjava/lang/String;)V".into(),fn_ptr:event as *mut std::ffi::c_void}])?;
        env.call_method(activity,"engineReady","()V",&[])?;Ok(())
    })?;
    Ok(())
}
pub fn ime(enabled: bool) -> Result<(), Error> {
    let generation=super::text_focus(enabled)?;
    activity_call(|env,activity| {
        env.call_method(activity,"setTextInput","(ZJ)V",&[JValue::Bool(u8::from(enabled)),JValue::Long(generation as i64)])?;Ok(())
    })
}
pub fn audio(enabled: bool) -> Result<(), Error> {
    let granted=activity_call(|env,activity|env.call_method(activity,"setAudioEnabled","(Z)Z",&[JValue::Bool(u8::from(enabled))])?.z())?;
    if granted {Ok(())} else {Err(Error::PermissionDenied)}
}

