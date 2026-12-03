//! QuickJS lifetime, compilation, sandbox and per-call module instances. No backend or Tick ownership.
use crate::module_loader::TickModules;
use ai_game_core::execution::{ExecutionError, NativeModule, execution_failure as failure};
use rquickjs::{Context, Ctx, Function, Persistent, Promise, Runtime};
use rquickjs::promise::PromiseHookType;
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

#[derive(Default)]
struct AsyncOrigin {
    current: (Option<String>, Option<String>),
    pending: Option<(Persistent<Promise<'static>>, Option<String>, Option<String>)>,
}

// Drop persistent values before context and VM, preserving the original ownership order.
pub struct GuestVm {
    state_view: Persistent<Function<'static>>,
    async_origin: Rc<RefCell<AsyncOrigin>>,
    factories: Rc<BTreeMap<String, Persistent<Function<'static>>>>,
    sources: Rc<BTreeMap<String, String>>,
    by_source: Rc<BTreeMap<String, String>>,
    context: Context,
    runtime: Runtime,
}
impl std::fmt::Debug for GuestVm {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GuestVm").finish_non_exhaustive()
    }
}
impl GuestVm {
    pub fn open(modules: &[NativeModule]) -> Result<Self, ExecutionError> {
        let runtime = Runtime::new().map_err(|e| failure("SDK_VM_ERROR", e))?;
        runtime.set_memory_limit(256 * 1024 * 1024);
        runtime.set_max_stack_size(1024 * 1024);
        let context = Context::full(&runtime).map_err(|e| failure("SDK_VM_ERROR", e))?;
        let (factories, state_view) = context.with(|ctx| {
            let constructor: Function = ctx
                .globals()
                .get("Function")
                .map_err(|e| failure("SDK_VM_ERROR", e))?;
            let mut factories = BTreeMap::new();
            for module in modules {
                // Function constructor parses the body as one argument, so source
                // cannot break out of a string-built wrapper and execute at load.
                let body = format!("\"use strict\";\n{}", module.code);
                let factory: Function = constructor
                    .call(("module", "exports", "require", "__aigameSourceDebugPoint", body))
                    .map_err(|e| {
                        let caught = ctx.catch();
                        let detail = caught
                            .as_object()
                            .and_then(|o| o.get::<_, String>("message").ok())
                            .unwrap_or_else(|| e.to_string());
                        let mut error = failure("SDK_COMPILE_ERROR", detail);
                        error.source = Some(module.source.clone());
                        error
                    })?;
                factories.insert(module.id.clone(), Persistent::save(&ctx, factory));
            }
            ctx.eval::<(), _>(include_str!("native_execution_lockdown.js"))
                .map_err(|e| failure("SDK_VM_ERROR", e))?;
            let factory: Function = ctx.eval(include_str!("detached_state.js"))
                .map_err(|e| failure("SDK_VM_ERROR", e))?;
            Ok::<_, ExecutionError>((factories, Persistent::save(&ctx, factory)))
        })?;
        let by_source = Rc::new(
            modules
                .iter()
                .map(|module| (module.source.clone(), module.id.clone()))
                .collect(),
        );
        let sources = modules
            .into_iter()
            .map(|module| (module.id.clone(), module.source.clone()))
            .collect();
        // Track one unresolved promise, not a growing list of guest handles.
        // A resolved async function must not blame a later system's pending job.
        let async_origin = Rc::new(RefCell::new(AsyncOrigin::default()));
        let tracker = Rc::clone(&async_origin);
        runtime.set_promise_hook(Some(Box::new(move |ctx, kind, value, _parent| {
            let Some(promise) = value.into_promise() else { return; };
            let persistent = Persistent::save(&ctx, promise);
            let mut tracking = tracker.borrow_mut();
            if kind == PromiseHookType::Resolve {
                if tracking.pending.as_ref().is_some_and(|(p, _, _)| *p == persistent) {
                    tracking.pending = None;
                }
            } else if kind == PromiseHookType::Init && tracking.pending.is_none() {
                let (system, source) = tracking.current.clone();
                tracking.pending = Some((persistent, system, source));
            }
        })));
        Ok(Self {
            state_view,
            async_origin,
            factories: Rc::new(factories),
            sources: Rc::new(sources),
            by_source,
            context,
            runtime,
        })
    }
    pub fn state_view(&self) -> &Persistent<Function<'static>> { &self.state_view }
    pub fn source(&self, module: &str) -> Option<&String> {
        self.sources.get(module)
    }
    pub fn install_interrupt(&self, callback: impl FnMut() -> bool + Send + 'static) {
        self.runtime.set_interrupt_handler(Some(Box::new(callback)));
    }
    pub fn clear_interrupt(&self) {
        self.runtime.set_interrupt_handler(None);
    }
    pub fn is_job_pending(&self) -> bool {
        self.runtime.is_job_pending()
    }
    pub fn set_call_origin(&self, system: Option<String>, source: Option<String>) {
        self.async_origin.borrow_mut().current = (system, source);
    }
    pub fn take_async_origin(&self) -> (Option<String>, Option<String>) {
        let mut tracker = self.async_origin.borrow_mut();
        tracker.current = (None, None);
        tracker.pending.take().map_or((None, None), |(_, system, source)| (system, source))
    }
    pub fn with_tick<R>(
        &self,
        callback: impl for<'js> FnOnce(Ctx<'js>, Rc<TickModules<'js>>) -> Result<R, ExecutionError>,
    ) -> Result<R, ExecutionError> {
        self.context.with(|ctx| {
            let loader = TickModules::new(
                &ctx,
                Rc::clone(&self.factories),
                Rc::clone(&self.sources),
                Rc::clone(&self.by_source),
            )
            .map_err(|e| failure("SDK_VM_ERROR", e))?;
            callback(ctx, loader)
        })
    }
}
impl Drop for GuestVm {
    fn drop(&mut self) {
        self.runtime.set_promise_hook(None);
        self.async_origin.borrow_mut().pending = None;
    }
}
