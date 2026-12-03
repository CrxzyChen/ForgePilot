use super::*;
#[derive(Clone)] struct C;
impl Control for C {
    fn paused(&self)->bool{false} fn overloaded(&self)->bool{false}
    fn pause(&self){} fn resume(&self)->Result<(),&'static str>{Ok(())}
    fn step(&self)->Result<(),&'static str>{Ok(())}
}
#[test]
fn independent_mobile_blockers_never_steal_manual_pause_or_resume_early() {
    for manual in [false,true] {
        for reversed in [false,true] {
            let mut p=Lifecycle{pause_in_background:true,..Default::default()};
            let mut s=Schedule::<C>::default();let now=Instant::now();let mut f=now;
            if manual {p.user_pause(&mut s,now);}
            p.apply(Event::Background,&mut s,now,&mut f).unwrap();
            p.apply(Event::Suspend,&mut s,now,&mut f).unwrap();
            p.apply(Event::AudioInterrupt,&mut s,now,&mut f).unwrap();
            let order=if reversed {[Event::AudioResume,Event::Foreground,Event::Resume]} else {[Event::Resume,Event::Foreground,Event::AudioResume]};
            for e in &order[..2] {p.apply(*e,&mut s,now,&mut f).unwrap();assert!(s.paused());}
            p.apply(order[2],&mut s,now,&mut f).unwrap();assert_eq!(s.paused(),manual);
            p.apply(Event::Close,&mut s,now,&mut f).unwrap();
            assert!(!p.apply(Event::AudioResume,&mut s,now,&mut f).unwrap());assert!(s.paused());
        }
    }
}
