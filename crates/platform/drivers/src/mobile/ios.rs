//! UIKit/AVAudioSession adapter. Unsafe operations are confined to the fixed C ABI.
use super::{Error, Event, Roots};
use ai_game_platform_api::{input::Ime, mobile::TEXT_BYTES};
use std::{fs, io::Read, path::PathBuf};

#[repr(C)]
struct NativeEvent { kind: i32, length: u32, generation: u64, text: [u8; TEXT_BYTES] }
#[allow(unsafe_code)]
unsafe extern "C" {
    fn aigame_mobile_install();
    fn aigame_mobile_poll(event: *mut NativeEvent) -> i32;
    fn aigame_mobile_ime(enabled: i32, generation: u64);
    fn aigame_mobile_audio(enabled: i32) -> i32;
    fn aigame_mobile_retire();
}
pub fn initialize() -> Result<(), Error> {
    let executable=std::env::current_exe().map_err(|_|Error::InvalidPath)?;
    let bundle=executable.parent().ok_or(Error::InvalidPath)?;
    let content=bundle.join("game");
    let mut index=Vec::new();
    fs::File::open(bundle.join("content-index.json")).map_err(|_|Error::InvalidPackage)?
        .take(super::package::MAX_INDEX_BYTES as u64+1).read_to_end(&mut index).map_err(|_|Error::InvalidPackage)?;
    super::package::verify(&content,&super::package::index(&index)?)?;
    let home=PathBuf::from(std::env::var_os("HOME").ok_or(Error::InvalidPath)?);
    if !home.is_absolute(){return Err(Error::InvalidPath);}
    let data=home.join("Library/Application Support/AI-Game");
    fs::create_dir_all(&data).map_err(|_|Error::PermissionDenied)?;
    super::install(Roots::checked(&content,&data)?)?;
    // SAFETY: called once on UIKit's main thread, before the winit event loop.
    #[allow(unsafe_code)]
    unsafe { aigame_mobile_install(); }
    Ok(())
}
pub fn pump() -> Result<(), Error> {
    for _ in 0..ai_game_platform_api::mobile::EVENTS_PER_POLL {
        let mut event=NativeEvent{kind:0,length:0,generation:0,text:[0;TEXT_BYTES]};
        // SAFETY: C writes exactly this repr(C) struct, synchronously on the main thread.
        #[allow(unsafe_code)]
        let result=unsafe { aigame_mobile_poll(&mut event) };
        if result==0 {break;}
        if result<0 || event.length as usize>TEXT_BYTES {return Err(Error::EventCapacity);}
        let text=std::str::from_utf8(&event.text[..event.length as usize]).map_err(|_|Error::InvalidText)?;
        let value=match event.kind {
            1=>Event::Foreground,2=>Event::Background,
            3=>Event::AudioInterrupted(true),4=>Event::AudioInterrupted(false),
            5=>Event::Text{generation:event.generation,value:Ime::Preedit(text.into(),None)},
            6=>Event::Text{generation:event.generation,value:Ime::Commit(text.into())},
            7=>Event::Backspace{generation:event.generation},
            8=>Event::Text{generation:event.generation,value:Ime::Enabled},
            9=>Event::Text{generation:event.generation,value:Ime::Disabled},
            _=>return Err(Error::InvalidText),
        };
        super::push(value)?;
    }
    Ok(())
}
pub fn ime(enabled: bool) -> Result<(), Error> {
    let generation=super::text_focus(enabled)?;
    // SAFETY: UIKit command is synchronously issued on the window owner thread.
    #[allow(unsafe_code)]
    unsafe { aigame_mobile_ime(i32::from(enabled),generation); }
    Ok(())
}
pub fn audio(enabled: bool) -> Result<(), Error> {
    // SAFETY: AVAudioSession serializes native calls; no Rust data crosses this ABI.
    #[allow(unsafe_code)]
    let accepted=unsafe { aigame_mobile_audio(i32::from(enabled)) };
    if accepted==1 {Ok(())} else {Err(Error::PermissionDenied)}
}
pub fn retire() {
    // SAFETY: the window owner retires UIKit callbacks on its main thread.
    #[allow(unsafe_code)]
    unsafe {aigame_mobile_retire();}
}
