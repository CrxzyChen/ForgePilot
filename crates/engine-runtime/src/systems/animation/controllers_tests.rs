//! Differential oracle frozen from the pre-borrow codec; never used by production.
use super::*;
fn driver(count: usize, prefix: &str) -> ControllerSystem {
    let definition = json!({"version":"native-locomotion-controller/1","id":"controller:test","entryState":"state:idle",
        "parameters":(0..count).map(|i|json!({"id":format!("parameter:p{i}"),"default":0,"min":-1,"max":1})).collect::<Vec<_>>(),
        "states":[{"id":"state:idle","clipId":"clip:idle"},{"id":"state:walk","clipId":"clip:walk"}],
        "transitions":if count==0 {vec![]} else {vec![json!({"id":"transition:walk","from":"state:idle","to":"state:walk",
            "parameter":"parameter:p0","operator":"gt","value":0.5,"durationTicks":15})]}});
    let bytes = serde_json::to_vec(&definition).unwrap();
    let hash = format!("{:x}",Sha256::digest(&bytes));
    let program = ControllerProgram::parse(&bytes,&hash,&["clip:idle".into(),"clip:walk".into()].into_iter().collect()).unwrap();
    let aliases: BTreeMap<String,String>=(0..count).map(|i|(format!("parameter:p{i}"),format!("{prefix}_{i}"))).collect();
    // Use the existing source admission too, including alias budgets and grammar.
    locomotion_component::ControllerComponentCodec::new(&program,aliases.clone()).unwrap();
    let parameter_fields: BTreeMap<_,_>=aliases.into_iter().map(|(id,a)|(id,format!("p_{a}"))).collect();
    let mut state_fields: BTreeSet<_>=FIELDS.iter().map(|s|s.to_string()).collect();
    state_fields.extend(parameter_fields.values().cloned());
    ControllerSystem {program,parameter_fields,state_fields,bindings:BTreeMap::new()}
}
fn same<T: serde::Serialize>(a: Result<T,ExecutionError>,b: Result<T,ExecutionError>) {
    let normalize=|r:Result<T,ExecutionError>|r.map(|v|serde_json::to_value(v).unwrap())
        .map_err(|e|(e.code,e.detail,e.system,e.source));
    assert_eq!(normalize(a),normalize(b));
}
#[test]
fn live_scalar_codec_matches_original_values_errors_transitions_and_rebound_aliases() {
    for count in [0,1,8] {
        for prefix in ["speed","renamed"] {
            let d=driver(count,prefix);
            let initial=MotionState::initial(&d.program,"animation-instance:actor").unwrap();
            let mut states=vec![d.encode(&initial).unwrap()];
            if count>0 {
                let mut parameters=initial.parameters.clone();
                parameters.insert("parameter:p0".into(),1.0);
                states.push(d.encode(&initial.prepare(&d.program,&parameters,&[],1).unwrap()).unwrap());
            }
            for state in states {
                same(d.decode(&state),d.old_decode(&state));
                assert_eq!(d.encode(&d.decode(&state).unwrap()).unwrap(),d.old_encode(&d.old_decode(&state).unwrap()).unwrap());
                for key in state.as_object().unwrap().keys() {
                    let mut missing=state.clone();missing.as_object_mut().unwrap().remove(key);
                    same(d.decode(&missing),d.old_decode(&missing));
                    for replacement in [Value::Null,json!(true),json!("foreign"),json!(-1),json!(-0.0),json!(9_007_199_254_740_992_u64),json!([]),json!({})] {
                        let mut bad=state.clone();bad[key]=replacement;
                        same(d.decode(&bad),d.old_decode(&bad));
                    }
                }
                let mut extra=state.clone();extra["unknown"]=json!(0);
                same(d.decode(&extra),d.old_decode(&extra));
                let parameters=Value::Object(d.parameter_fields.values().map(|f|(f.clone(),state[f].clone())).collect());
                same(d.parameters(&parameters),d.old_parameters(&parameters));
                for key in d.parameter_fields.values() {
                    for value in [Value::Null,json!("wrong"),json!(2),json!(-2),json!(-0.0)] {
                        let mut changed=parameters.clone();changed[key]=value;
                        same(d.parameters(&changed),d.old_parameters(&changed));
                        if changed[key].as_f64()==Some(-0.0) {
                            for n in d.parameters(&changed).unwrap().values().zip(d.old_parameters(&changed).unwrap().values()) {
                                assert_eq!(n.0.to_bits(),n.1.to_bits());
                            }
                        }
                    }
                    let mut missing=parameters.clone();missing.as_object_mut().unwrap().remove(key);
                    same(d.parameters(&missing),d.old_parameters(&missing));
                }
                for value in [Value::Null,json!([]),json!({"unknown":1})] {
                    same(d.parameters(&value),d.old_parameters(&value));
                }
            }
        }
    }
}
impl ControllerSystem {
    fn old_aliases(&self) -> BTreeMap<String,String> {
        self.parameter_fields.iter().map(|(id,field)|(id.clone(),field.strip_prefix("p_").unwrap().to_string())).collect()
    }
    fn old_parameters(&self, value: &Value) -> Result<BTreeMap<String, f64>, ExecutionError> {
        let fields = value
            .as_object()
            .ok_or_else(|| invalid("Parameter input must be scalar object"))?;
        if fields.len() != self.old_aliases().len()
            || self
                .old_aliases()
                .values()
                .any(|alias| !fields.contains_key(&format!("p_{alias}")))
        {
            return Err(invalid("Parameter input unknown/missing fields"));
        }
        let parameters = self
            .old_aliases()
            .iter()
            .map(|(id, alias)| {
                fields[&format!("p_{alias}")]
                    .as_f64()
                    .filter(|v| v.is_finite())
                    .map(|v| (id.clone(), v))
                    .ok_or_else(|| invalid("Parameter input must be finite numeric"))
            })
            .collect::<Result<BTreeMap<_, _>, _>>()?;
        self.program
            .validate_parameters(&parameters)
            .map_err(invalid)?;
        Ok(parameters)
    }
    fn old_decode(&self, value: &Value) -> Result<MotionState, ExecutionError> {
        let fields = value
            .as_object()
            .ok_or_else(|| invalid("Controller state must be scalar object"))?;
        if fields.len() != self.state_fields.len()
            || self.state_fields.iter().any(|name| !fields.contains_key(name))
        {
            return Err(invalid("Controller state unknown/missing fields"));
        }
        let string = |name: &str| {
            fields[name]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| invalid(format!("Invalid controller string {name}")))
        };
        let number = |name: &str| {
            fields[name]
                .as_f64()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .ok_or_else(|| invalid(format!("Invalid controller number {name}")))
        };
        let integer = |name: &str| {
            fields[name]
                .as_u64()
                .filter(|v| *v <= 9_007_199_254_740_991)
                .ok_or_else(|| invalid(format!("Invalid controller integer {name}")))
        };
        let id = string("transitionId")?;
        let from = string("transitionFrom")?;
        let to = string("transitionTo")?;
        let start = number("transitionStartPosition")?;
        let duration = integer("transitionDurationTicks")?;
        let origin = number("transitionFromClipAnchorPosition")?;
        let transition = if id.is_empty() {
            if !from.is_empty() || !to.is_empty() || start != 0.0 || duration != 0 || origin != 0.0
            {
                return Err(invalid("Noncanonical empty controller transition"));
            }
            None
        } else {
            Some(MotionTransition {
                id,
                from,
                to,
                start_position: start,
                duration_ticks: duration,
                from_clip_anchor_position: origin,
            })
        };
        let params = Value::Object(
            self.old_aliases()
                .values()
                .map(|a| {
                    let f = format!("p_{a}");
                    (f.clone(), fields[&f].clone())
                })
                .collect(),
        );
        let state = MotionState {
            version: string("version")?,
            definition_hash: string("definitionHash")?,
            state_id: string("stateId")?,
            parameters: self.old_parameters(&params)?,
            time: ControllerTime {
                version: "native-animation-controller-time/1".into(),
                instance_id: string("instanceId")?,
                tick: integer("tick")?,
                anchor_tick: integer("timeAnchorTick")?,
                anchor_position_tick: number("timeAnchorPosition")?,
                position_tick: number("timePosition")?,
                speed_numerator: integer("speedNumerator")?,
                speed_denominator: integer("speedDenominator")?,
                playing: fields["playing"]
                    .as_bool()
                    .ok_or_else(|| invalid("Controller playing must be bool"))?,
            },
            clip_anchor_position: number("clipAnchorPosition")?,
            transition,
        };
        state.validate(&self.program).map_err(invalid)?;
        Ok(state)
    }
    fn old_encode(&self, state: &MotionState) -> Result<Value, ExecutionError> {
        state.validate(&self.program).map_err(invalid)?;
        let time = &state.time;
        let mut value = json!({"version":state.version,"definitionHash":state.definition_hash,"instanceId":time.instance_id,"stateId":state.state_id,"tick":time.tick,
            "timeAnchorTick":time.anchor_tick,"timeAnchorPosition":time.anchor_position_tick,"timePosition":time.position_tick,"speedNumerator":time.speed_numerator,"speedDenominator":time.speed_denominator,
            "playing":time.playing,"clipAnchorPosition":state.clip_anchor_position,"transitionId":"","transitionFrom":"","transitionTo":"","transitionStartPosition":0,"transitionDurationTicks":0,"transitionFromClipAnchorPosition":0});
        if let Some(t) = &state.transition {
            value["transitionId"] = json!(t.id);
            value["transitionFrom"] = json!(t.from);
            value["transitionTo"] = json!(t.to);
            value["transitionStartPosition"] = json!(t.start_position);
            value["transitionDurationTicks"] = json!(t.duration_ticks);
            value["transitionFromClipAnchorPosition"] = json!(t.from_clip_anchor_position);
        }
        for (id, alias) in &self.old_aliases() {
            value[format!("p_{alias}")] = json!(state.parameters[id]);
        }
        Ok(value)
    }
}
