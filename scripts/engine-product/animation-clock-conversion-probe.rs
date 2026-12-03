use super::*;
use serde_json::json;
use std::{hint::black_box, time::Instant};

fn typed(state: &Instance) -> InstanceTime<'_> {
    InstanceTime {
        schema_version: &state.schema_version,
        instance_id: &state.instance_id,
        animation_id: &state.animation_id,
        clip_id: &state.clip_id,
        simulation_ticks_per_second: state.simulation_ticks_per_second,
        anchor_tick: state.anchor_tick,
        position_tick: state.position_tick,
        speed_numerator: state.speed.numerator,
        speed_denominator: state.speed.denominator,
        playing: state.playing,
    }
}

// Exact redundant conversion currently performed after Runtime's Clock decode.
fn original(state: &Instance, clip: &Clip, tick: u64) -> Result<f64, &'static str> {
    let instance: Instance = serde_json::from_value(json!({
        "schemaVersion":state.schema_version,"instanceId":state.instance_id,
        "animationId":state.animation_id,"clipId":state.clip_id,
        "simulationTicksPerSecond":state.simulation_ticks_per_second,
        "anchorTick":state.anchor_tick,"positionTick":state.position_tick,
        "speed":{"numerator":state.speed.numerator,"denominator":state.speed.denominator},
        "playing":state.playing,"loop":state.looping,
    })).map_err(|_| "SDK_ANIMATION_STATE_INVALID")?;
    instance_position("animation:neutral",60,&instance,clip,tick)
        .map_err(|_| "SDK_ANIMATION_STATE_INVALID")
}
fn candidate(state: &Instance, clip: &Clip, tick: u64) -> Result<f64, &'static str> {
    instance_position_from_time("animation:neutral",60,typed(state),clip,tick)
        .map_err(|_| "SDK_ANIMATION_STATE_INVALID")
}
fn state() -> Instance {
    serde_json::from_value(json!({"schemaVersion":"1.0.0",
        "instanceId":"animation-instance:neutral-actor","animationId":"animation:neutral","clipId":"clip:walk",
        "simulationTicksPerSecond":60,"anchorTick":600,"positionTick":0.0,
        "speed":{"numerator":1,"denominator":1},"playing":true,"loop":true})).unwrap()
}
fn clip() -> Clip { Clip{id:"clip:walk".into(),duration_ticks:120.,tracks:vec![]} }
fn compare(state:&Instance,clip:&Clip,tick:u64) {
    assert_eq!(original(state,clip,tick).map(f64::to_bits),candidate(state,clip,tick).map(f64::to_bits));
}
#[test]
fn conversion_boundaries_preserve_errors_and_bits() {
    let mut checks=0;
    for position in [-0.0,0.,0.125,1.,9007199254740991.,-1.,f64::NAN,f64::INFINITY] {
        let mut s=state();s.position_tick=position;
        for tick in [599,600,601,9007199254740991,9007199254740992] {compare(&s,&clip(),tick);checks+=1;}
    }
    for numerator in [0,1,16,17,16000,16001,u64::MAX] {
        for denominator in [0,1,1000,1001] {
            let mut s=state();s.speed=Speed{numerator,denominator};compare(&s,&clip(),601);checks+=1;
        }
    }
    for rate in [0,1,48000,48001,u64::MAX] {let mut s=state();s.simulation_ticks_per_second=rate;compare(&s,&clip(),601);checks+=1;}
    for duration in [-1.,0.,f64::NAN,f64::INFINITY,9007199254740992.] {let mut c=clip();c.duration_ticks=duration;compare(&state(),&c,601);checks+=1;}
    for field in 0..4 {let mut s=state();match field{0=>s.schema_version="wrong".into(),1=>s.instance_id="wrong".into(),2=>s.animation_id="wrong".into(),_=>s.clip_id="wrong".into()};compare(&s,&clip(),601);checks+=1;}
    for playing in [false,true] {let mut s=state();s.playing=playing;compare(&s,&clip(),601);checks+=1;}
    assert_eq!(checks,84);
}
#[test]
fn conversion_alternating_microprobe() {
    let c=clip();let mut samples=Vec::new();let mut comparisons=0;
    for batch in 0..120u64 {
        let states:Vec<_>=(0..128).map(|i|{let mut s=state();s.instance_id=format!("animation-instance:neutral-{i}");
            s.position_tick=(i as f64)/7.;s.speed.numerator=i%4;s.playing=i%3!=0;s}).collect();
        let mut elapsed=[0.;2];let mut values=[Vec::new(),Vec::new()];
        for arm in if batch%2==0{[0,1]}else{[1,0]} {
            let start=Instant::now();
            for s in &states {values[arm].push(black_box(if arm==0{original(black_box(s),&c,600+batch)}else{candidate(black_box(s),&c,600+batch)}).unwrap().to_bits());}
            elapsed[arm]=start.elapsed().as_secs_f64()*1000.;
        }
        assert_eq!(values[0],values[1]);comparisons+=states.len();
        samples.push(elapsed);
    }
    assert_eq!(comparisons,15360);
    println!("N08_CLOCK_CONVERSION:{}",json!({"samples":samples,"batches":120,"evaluationsPerBatch":128,"comparisons":comparisons,
        "originalIntermediateJsonObjects":120*128,"candidateIntermediateJsonObjects":0}));
}
