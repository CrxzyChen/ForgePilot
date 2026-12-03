use super::*;
#[test]
fn mobile_interruption_retires_stream_preserves_clock_and_never_reopens_closed_output() {
    let f=Fixture::new();let mut port=f.port();f.apply(&mut port);
    let device=inventory(&port);
    let ready=receive(request(&port,json!({"op":"select","device":device})));
    assert_eq!(ready["status"],"ready");port.clock(1,true).unwrap();
    let state=port.state.as_ref().unwrap().clone();
    let identity=state.as_ref() as *const State;
    let suspended=receive(port.control().interrupt(true).unwrap());
    assert!(suspended["error"].is_null(),"{suspended}");
    assert_eq!(suspended["selected"],device);assert_eq!(suspended["generation"],ready["generation"]);
    assert_eq!(f.metrics.lock().unwrap().active,0);
    let again=receive(port.control().interrupt(true).unwrap());assert!(again["error"].is_null());
    assert_eq!(receive(request(&port,json!({"op":"recover","device":device})))["error"]["code"],"NATIVE_AUDIO_DEVICE_SUSPENDED");
    let resumed=receive(port.control().interrupt(false).unwrap());
    assert!(resumed["error"].is_null(),"{resumed}");assert_eq!(resumed["selected"],device);
    assert_eq!(resumed["generation"].as_u64(),Some(ready["generation"].as_u64().unwrap()+1));
    assert_eq!(f.metrics.lock().unwrap().active,1);
    assert_eq!(port.state.as_ref().unwrap().as_ref() as *const State,identity);
    assert!(state.clock.paused.load(Ordering::Acquire));assert_eq!(state.clock.tick.load(Ordering::Acquire),1);
    close(&mut port);assert!(port.control().interrupt(false).is_err());assert_eq!(f.metrics.lock().unwrap().active,0);
}
