use super::*;
use std::{cell::RefCell,rc::Rc};
type Session = GameSession<std::convert::Infallible>;
struct Worker(Rc<RefCell<Vec<&'static str>>>);
impl CancelWorker for Worker {
    fn request_cancel(&mut self) { self.0.borrow_mut().push("cancel"); }
    fn in_flight(&self) -> bool { true }
}
#[test]
fn cancellation_is_idempotent_and_retirement_joins_after_prior_domain_failure() {
    let events = Rc::new(RefCell::new(Vec::new()));
    let mut worker=Worker(events.clone());
    let mut session=Session::default();
    assert!(session.cancel(Some(&mut worker),||events.borrow_mut().push("audio-stop"),
        ||events.borrow_mut().push("requested"),7,2,3).unwrap());
    assert_eq!(*events.borrow(),vec!["cancel","audio-stop","requested"]);
    assert!(session.schedule.paused());
    let receipt=session.cancel_receipt.clone();
    assert_eq!(receipt.as_ref().unwrap()["tick"],7);
    assert_eq!(receipt.as_ref().unwrap()["pendingInputs"],2);
    assert_eq!(receipt.as_ref().unwrap()["submittedInputCount"],3);
    assert!(!session.cancel(Some(&mut worker),||panic!("duplicate device stop"),
        ||panic!("duplicate request"),8,0,0).unwrap());
    assert_eq!(session.cancel_receipt,receipt);
    session.request_close(Instant::now(),7,true);
    session.replacement.retire();
    let result=session.finish_retirement(Err("RENDER_JOIN".into()),Err("UI_LEASE".into()),
        Err("AUDIO_JOIN".into()),||{events.borrow_mut().push("worker-join");Err("WORKER_JOIN".into())});
    assert_eq!(result.unwrap_err(),"RENDER_JOIN");
    assert!(session.is_closed());
    assert_eq!(events.borrow().last(),Some(&"worker-join"));
    assert!(session.close_requested_at().is_some());
    assert!(!session.cancel(None::<&mut Worker>,||panic!("late audio"),||panic!("late request"),7,0,0).unwrap());
}
#[test]
fn missing_worker_and_failed_join_do_not_reopen_terminal_application() {
    let mut session=Session::default();
    assert_eq!(session.cancel(None::<&mut Worker>,||panic!("missing owner"),||panic!("missing owner"),0,0,0).unwrap_err(),"NATIVE_WORKER_MISSING");
    assert!(session.cancel_requested_at().is_none());
    assert_eq!(session.finish_retirement(Ok(()),Ok(()),Ok(()),||Err("NATIVE_WORKER_PANIC".into())).unwrap_err(),"NATIVE_WORKER_PANIC");
    assert!(session.is_closed());
    assert_eq!(session.cancel(None::<&mut Worker>,||panic!("terminal"),||panic!("terminal"),0,0,0).unwrap_err(),"NATIVE_WORKER_CLOSED");
}
