use super::{
    NativeSystem,
    state::{self, NativeEvent, TickState},
};
use crate::native_components::{ComponentValidator, ResidentComponents};
use ai_game_script_quickjs::rquickjs::{Ctx, Function, Object, Value};
use ai_game_script_quickjs::world_bindings::binding::throw;
use std::{cell::RefCell, rc::Rc};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum CallbackPhase {
    Events,
    FixedUpdate,
}

pub(super) struct SystemCall<'a, V: ComponentValidator> {
    pub world: &'a Rc<RefCell<ResidentComponents<V>>>,
    pub physics: Option<&'a Rc<RefCell<super::physics::PhysicsSystem>>>,
    pub navigation: Option<&'a Rc<RefCell<super::navigation::NavigationSystem>>>,
    pub animation: Option<&'a Rc<RefCell<super::animation::AnimationSystem>>>,
    pub audio: Option<&'a Rc<RefCell<super::audio::AudioSystem>>>,
    pub state: &'a Rc<RefCell<TickState>>,
    pub system: &'a NativeSystem,
    pub object: Option<&'a str>,
    pub instance: Option<&'a super::BehaviorBinding>,
    pub lifetime: Option<super::lifecycle::Lifetime>,
    pub events: &'a [NativeEvent],
    pub phase: CallbackPhase,
    pub tick: u64,
    pub calls: &'a mut usize,
}
impl<V: ComponentValidator + 'static> SystemCall<'_, V> {
    fn enabled(&self) -> bool {
        if !self.state.borrow().allows_system(&self.system.id){return false;}
        if self.lifetime.as_ref().is_some_and(|l|self.object.is_some_and(|id|self.world.borrow().object_lifetime(id).is_none_or(|current|current.generation!=l.generation))){return false;}
        if self.instance.is_some_and(|b|!super::lifecycle::ready(&self.world.borrow(),&self.state.borrow(),b)){return false;}
        self.object.is_none_or(|id| self.world.borrow().read_object(id).is_ok_and(|o|o.effective.enabled))
    }
    fn sdk<'js>(&self, ctx: &Ctx<'js>, state_view: &ai_game_script_quickjs::rquickjs::Persistent<Function<'static>>) -> ai_game_script_quickjs::rquickjs::Result<Object<'js>> {
        let sdk = state::sdk(ctx, self.world, self.state, &self.system.id, self.tick, state_view)?;
        let control=self.state.borrow().control_system(&self.system.id);
        let media= !control || self.state.borrow().game_pause.as_ref().is_some_and(|p|p.source.version==crate::native_execution::game_pause::Version::V2);
        let gameplay_tick=self.state.borrow().gameplay_tick(self.tick);
        if !control {crate::scene::bind(ctx, &sdk, self.world)?;}
        if let Some(id) = self.object {
            let binding = Object::new(ctx.clone())?;
            binding.prop("version", if self.lifetime.as_ref().is_some_and(|l|l.origin.is_some()){"native-object-behavior/3"}else if self.instance.is_some(){"native-object-behavior/2"}else{"native-object-behavior/1"})?;
            if let (Some(instance),Some(lifetime))=(self.instance,&self.lifetime){
                if let Some(origin)=&lifetime.origin{binding.prop("origin",ai_game_script_quickjs::world_bindings::binding::to_js(ctx,serde_json::to_value(origin).unwrap())?)?;}
                binding.prop("generation",lifetime.generation as f64)?;
                binding.prop("parent",lifetime.parent.as_deref())?;
                binding.prop("stateComponent",instance.state.as_deref())?;
                binding.prop("scene",ai_game_script_quickjs::world_bindings::binding::to_js(ctx,serde_json::to_value(&lifetime.scene).unwrap())?)?;
            }
            binding.prop("object", id)?;
            sdk.prop("behavior", binding)?;
        }
        if let Some(audio) = self.audio.filter(|_|media) {
            super::audio::bind(
                ctx,
                &sdk,
                self.world,
                audio,
                &self.system.writable,
                self.tick,
                gameplay_tick,
            )?;
        }
        if let Some(animation) = self.animation.filter(|_|media) {
            super::animation::bind(
                ctx,
                &sdk,
                self.world,
                animation,
                &self.system.writable,
                self.tick,
                gameplay_tick,
            )?;
        }
        if let Some(physics) = self.physics.filter(|_|!control) {
            super::physics_query::bind(ctx, &sdk, self.world, physics)?;
            super::physics_motion::bind(
                ctx,
                &sdk,
                self.world,
                physics,
                &self.system.writable,
                self.system.object_namespace.as_deref(),
            )?;
            crate::systems::physics_joints::bind(ctx,&sdk,self.world,physics,&self.system.writable,self.system.object_namespace.as_deref())?;
            crate::systems::physics_assemblies::bind(ctx,&sdk,self.world,physics,&self.system.writable,self.system.object_namespace.as_deref())?;
            super::physics_character::bind(
                ctx,
                &sdk,
                self.world,
                physics,
                &self.system.writable,
                self.system.object_namespace.as_deref(),
            )?;
            super::physics_lifecycle::bind(ctx, &sdk, self.world, physics)?;
            super::physics_prefab::bind(ctx, &sdk, self.world, physics)?;
        }
        if let (Some(navigation), Some(physics)) = (self.navigation.filter(|_|!control), self.physics.filter(|_|!control)) {
            super::navigation_binding::bind(
                ctx,
                &sdk,
                self.world,
                navigation,
                physics,
                &self.system.writable,
                self.system.object_namespace.as_deref(),
                &self.system.id,
            )?;
        }
        Ok(sdk)
    }
    pub(super) fn invoke_named<'js>(&mut self,ctx:&Ctx<'js>,definition:&Object<'js>,state_view:&ai_game_script_quickjs::rquickjs::Persistent<Function<'static>>,name:&str,retired:Option<&serde_json::Value>)->ai_game_script_quickjs::rquickjs::Result<()> {
        let handler:Option<Function>=definition.get(name)?;
        if let Some(handler)=handler {
            let sdk=if let Some(value)=retired {
                let sdk=Object::new(ctx.clone())?;let bound=Object::new(ctx.clone())?;
                state::bind(ctx,&bound,self.world,self.state,&self.system.id,state_view)?;
                sdk.prop("emit",bound.get::<_,Function>("emit")?)?;sdk.prop("tick",self.tick as f64)?;
                let b=self.instance.expect("retired instance");let l=self.lifetime.as_ref().expect("retired generation");
                let mut metadata=serde_json::json!({"version":if l.origin.is_some(){"native-object-behavior/3"}else{"native-object-behavior/2"},"object":b.object,"generation":l.generation,"parent":l.parent,"scene":l.scene,"stateComponent":b.state,"retired":true,"state":value});
                if let Some(origin)=&l.origin {metadata["origin"]=serde_json::to_value(origin).unwrap();}
                sdk.prop("behavior",ai_game_script_quickjs::world_bindings::binding::to_js(ctx,metadata)?)?;sdk
            } else {self.sdk(ctx, state_view)?};
            *self.calls+=1;let output=handler.call::<_,Value>((sdk,))?;require_sync(ctx,&output)?;
        }Ok(())
    }
    pub fn invoke<'js>(
        &mut self,
        ctx: &Ctx<'js>,
        definition: &Object<'js>,
        state_view: &ai_game_script_quickjs::rquickjs::Persistent<Function<'static>>,
        observed: &mut dyn FnMut(&'static str),
    ) -> ai_game_script_quickjs::rquickjs::Result<()> {
        let handler: Option<Function> = definition.get(if self.phase == CallbackPhase::Events {
            "onEvent"
        } else {
            "onFixedUpdate"
        })?;
        if let Some(handler) = handler {
            if self.phase == CallbackPhase::Events {
                for (index, event) in self.events.iter().enumerate() {
                    if !self.state.borrow().allows_event(&self.system.id,event){continue;}
                    if index > 0 {
                        observed("+controlEventScope");
                        let scoped = (|| {
                        self.world
                            .borrow_mut()
                            .end_system()
                            .map_err(|e| throw(ctx, e))?;
                        self.world
                            .borrow_mut()
                            .begin_system_access(
                                Rc::clone(&self.system.writable),
                                self.system.object_namespace.clone(),
                            )
                            .map_err(|e| throw(ctx, e))
                        })();
                        observed("-controlEventScope");
                        scoped?;
                    }
                    if !self.enabled() { continue; }
                    observed("+controlSdkBind");
                    let bound = (|| Ok::<_, ai_game_script_quickjs::rquickjs::Error>((self.sdk(ctx, state_view)?, state::event_value(ctx, event)?)))();
                    observed("-controlSdkBind");
                    let (sdk, event) = bound?;
                    *self.calls += 1;
                    observed("+controlEventCallback");
                    let called = handler.call::<_, Value>((event, sdk)).and_then(|output| require_sync(ctx, &output));
                    observed("-controlEventCallback");
                    called?;
                }
            } else {
                if !self.enabled() { return Ok(()); }
                observed("+controlSdkBind");
                let sdk = self.sdk(ctx, state_view);
                observed("-controlSdkBind");
                let sdk = sdk?;
                *self.calls += 1;
                observed("+controlUpdateCallback");
                let called = handler.call::<_, Value>((sdk,)).and_then(|output| require_sync(ctx, &output));
                observed("-controlUpdateCallback");
                called?;
            }
        }
        Ok(())
    }
}
fn require_sync(ctx: &Ctx<'_>, value: &Value<'_>) -> ai_game_script_quickjs::rquickjs::Result<()> {
    if value.is_undefined() {
        Ok(())
    } else {
        Err(ai_game_script_quickjs::rquickjs::Exception::throw_type(
            ctx,
            "SDK_SYSTEM_MUST_BE_SYNCHRONOUS",
        ))
    }
}
