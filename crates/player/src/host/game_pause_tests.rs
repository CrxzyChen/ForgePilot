use super::*;
use ai_game_application::{lifecycle::{Lifecycle,Event},schedule::Schedule};
fn next(host:&mut SimulationDispatch)->ai_game_presentation::frame::CommittedFrame {
    let until=Instant::now()+Duration::from_secs(8);
    loop {if let Some(result)=host.poll(){let Delivery::Frame(frame)=result.unwrap()else{panic!("ordered frame")};return frame;}assert!(Instant::now()<until);std::thread::sleep(Duration::from_millis(1));}
}
#[test]
fn game_pause_ordinary_dispatch_routes_inputs_and_keeps_debug_os_pause_independent(){
    let (mut program,scene)=crate::application_execution_tests::tests::fixture();
    let p=&mut program["program"];
    p["input_actions"]["input:menu"]=json!("number");
    p["modules"].as_array_mut().unwrap().push(json!({"id":"game:menu","source":"scripts/menu.ts","code":"exports.menu={onFixedUpdate(ctx){const v=ctx.readInput('input:menu');if(v===1)ctx.setGamePaused(true);if(v===2)ctx.setGamePaused(false);}};"}));
    p["systems"].as_array_mut().unwrap().push(json!({"id":"game:menu","module":"game:menu","export":"menu","writable":[]}));
    p["game_pause"]=json!({"version":"native-game-pause/1","owner":"game:menu","systems":{"fixture:movement":"gameplay","game:menu":"control"},"actions":{"input:move":"gameplay","input:menu":"control"},"events":{}});
    let mut worker=SimulationRunner::open(program,scene).unwrap();assert_eq!(worker.initial_game_pause().unwrap().gameplay_tick,0);
    worker.take_initial();worker.take_initial_audio();worker.take_initial_ui();worker.take_initial_controller();
    let audit=NativeInputAudit::default();let mut host=SimulationDispatch::start(worker,0,audit.clone()).unwrap();let c=host.control();
    c.input("input:move",1.,"test").unwrap();c.input("input:menu",1.,"test").unwrap();c.step().unwrap();let frame=next(&mut host);
    assert!(frame.reliable.game_pause.unwrap().paused);assert_eq!(frame.reliable.game_pause.unwrap().gameplay_tick,1);assert!(frame.reliable.input_rejections.is_empty());
    let mut schedule=Schedule::default();schedule.bind(c.clone());let mut lifecycle=Lifecycle::default();let now=Instant::now();let mut frontier=now;
    lifecycle.apply(Event::Suspend,&mut schedule,now,&mut frontier).unwrap();assert_eq!(lifecycle.user_resume(&mut schedule,now,&mut frontier).unwrap_err(),"APPLICATION_SUSPENDED");
    lifecycle.user_pause(&mut schedule,now);lifecycle.apply(Event::Resume,&mut schedule,now,&mut frontier).unwrap();assert!(c.paused());
    for tick in 2..5 {c.step().unwrap();let f=next(&mut host);assert_eq!(f.identity.tick,tick);assert_eq!(f.reliable.game_pause.unwrap().gameplay_tick,1);assert!(f.reliable.game_pause.unwrap().paused);}
    c.input("input:menu",2.,"test").unwrap();c.step().unwrap();let f=next(&mut host);assert!(!f.reliable.game_pause.unwrap().paused);assert!(c.paused());
    c.input("input:move",1.,"test").unwrap();c.step().unwrap();let f=next(&mut host);assert_eq!(f.reliable.input_rejections[0].code,"NATIVE_GAME_INPUT_NEUTRAL_REQUIRED");assert_eq!(f.reliable.game_pause.unwrap().gameplay_tick,2);
    c.input("input:move",0.,"test").unwrap();c.input("input:move",1.,"test").unwrap();c.step().unwrap();assert!(next(&mut host).reliable.input_rejections.is_empty());
    // Route metadata must be charged before accepting a long UI batch. A
    // rejected extension leaves the already accepted batch within its budget.
    let action=ai_game_runtime::input::DeviceAction{action:"input:menu".into(),value:1.,ui:Some(ai_game_runtime::input::UiTarget{session:"s".repeat(256),document:"d".repeat(256),node:"n".repeat(256),view:1})};
    let mut rejected=false;
    for _ in 0..256 {
        if let Err(error)=c.input_batch(std::slice::from_ref(&action),"test") {
            assert_eq!(error,"NATIVE_INPUT_QUEUE_LIMIT");rejected=true;break;
        }
        assert!(budget::input_bytes(&c.0.state.lock().unwrap().inputs).is_ok());
    }
    assert!(rejected);
    host.close().unwrap();assert!(host.is_finished());
}
