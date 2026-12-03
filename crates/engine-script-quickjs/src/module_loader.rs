//! Project-only `CommonJS` resolution over registered, already compiled modules.
use rquickjs::{Ctx, Exception, Function, Object, Persistent, Value, function::Func};
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
};

pub fn canonical_source(source: &str) -> bool {
    !source.is_empty()
        && source.len() <= 4096
        && !source
            .chars()
            .any(|c| c.is_control() || "\\:?#".contains(c))
        && source
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

pub struct TickModules<'js> {
    factories: Rc<BTreeMap<String, Persistent<Function<'static>>>>,
    sources: Rc<BTreeMap<String, String>>,
    by_source: Rc<BTreeMap<String, String>>,
    exports: RefCell<BTreeMap<String, Value<'js>>>,
    loading: RefCell<BTreeSet<String>>,
    sdk: Object<'js>,
    debug_hook: RefCell<Option<Function<'js>>>,
    pub instantiated: Cell<usize>,
}

impl<'js> TickModules<'js> {
    pub fn new(
        ctx: &Ctx<'js>,
        factories: Rc<BTreeMap<String, Persistent<Function<'static>>>>,
        sources: Rc<BTreeMap<String, String>>,
        by_source: Rc<BTreeMap<String, String>>,
    ) -> rquickjs::Result<Rc<Self>> {
        let sdk = Object::new_proto(ctx.clone(), None)?;
        sdk.prop("defineSystem", Func::from(|value: Object<'js>| value))?;
        sdk.prop("defineBehavior", Func::from(|value: Object<'js>| value))?;
        Ok(Rc::new(Self {
            factories,
            sources,
            by_source,
            exports: RefCell::new(BTreeMap::new()),
            loading: RefCell::new(BTreeSet::new()),
            sdk,
            debug_hook: RefCell::new(None),
            instantiated: Cell::new(0),
        }))
    }

    /// Trusted Runtime selection. No hook exists on the Game SDK object.
    pub fn install_debug_hook(&self, hook: Function<'js>) { *self.debug_hook.borrow_mut() = Some(hook); }

    fn resolve(&self, source: &str, name: &str) -> Option<String> {
        if name.len() > 4096
            || !(name.starts_with("./") || name.starts_with("../"))
            || name.chars().any(|c| c.is_control() || "\\:?#".contains(c))
        {
            return None;
        }
        let mut parts: Vec<_> = source.split('/').collect();
        parts.pop();
        for part in name.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop()?;
                }
                value => parts.push(value),
            }
        }
        let path = parts.join("/");
        [
            path.clone(),
            format!("{path}.ts"),
            format!("{path}/index.ts"),
        ]
        .iter()
        .find_map(|candidate| self.by_source.get(candidate).cloned())
    }

    pub fn load(self: &Rc<Self>, ctx: &Ctx<'js>, id: &str) -> rquickjs::Result<Value<'js>> {
        if let Some(exports) = self.exports.borrow().get(id).cloned() {
            return Ok(exports);
        }
        if !self.loading.borrow_mut().insert(id.to_owned()) {
            return Err(Exception::throw_type(
                ctx,
                &format!("SDK_IMPORT_CYCLE: {}", self.sources[id]),
            ));
        }
        let result = (|| {
            let module = Object::new_proto(ctx.clone(), None)?;
            let exports = Object::new_proto(ctx.clone(), None)?;
            module.set("exports", exports.clone())?;
            // Weak ownership is essential: exports can retain require. A strong
            // Rc here would cycle through exports and leak an entire cache/Tick.
            let weak = Rc::downgrade(self);
            let source = self.sources[id].clone();
            let require = Func::from(move |ctx: Ctx<'js>, name: String| {
                let loader = weak
                    .upgrade()
                    .ok_or_else(|| Exception::throw_type(&ctx, "SDK_MODULE_EXPIRED"))?;
                if name == "@aigame/sdk" {
                    return Ok(loader.sdk.clone().into_value());
                }
                let target = loader.resolve(&source, &name).ok_or_else(|| {
                    Exception::throw_type(
                        &ctx,
                        &format!("SDK_IMPORT_UNAVAILABLE: {name} in {source}"),
                    )
                })?;
                loader.load(&ctx, &target)
            });
            let factory = self.factories[id].clone().restore(ctx)?;
            self.instantiated.set(self.instantiated.get() + 1);
            if let Some(hook) = self.debug_hook.borrow().as_ref() {
                factory.call::<_, ()>((module.clone(), exports, require, hook.clone()))?;
            } else { factory.call::<_, ()>((module.clone(), exports, require))?; }
            let value: Value = module.get("exports")?;
            self.exports
                .borrow_mut()
                .insert(id.to_owned(), value.clone());
            Ok(value)
        })();
        self.loading.borrow_mut().remove(id);
        result
    }
}

impl std::fmt::Debug for TickModules<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TickModules").finish_non_exhaustive()
    }
}
