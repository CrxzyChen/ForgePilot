// Appended only by the isolated P85 resource-measurement build plugin.
// __CLASS__ and __KIND__ are replaced by the addressable builder. No product
// module or public protocol gains a diagnostic field.
{
  const key = '__r16UiResourceObserver';
  const observer = (globalThis[key] ??= (() => {
    const identities = new WeakMap();
    let serial = 0;
    let events = [];
    let overflow = 0;
    let errors = [];
    const installations = {};
    const identity = (owner) => {
      let id = identities.get(owner);
      if (id === undefined) identities.set(owner, (id = ++serial));
      return id;
    };
    const record = (owner, kind, operation, detail) => {
      try {
        if (events.length >= 8192) {
          overflow++;
          return;
        }
        events.push({
          id: identity(owner),
          kind,
          operation,
          at: performance.now(),
          work: owner.work,
          ...detail,
        });
      } catch (error) {
        if (errors.length < 16) errors.push(String(error));
        else overflow++;
      }
    };
    return {
      installations,
      record,
      drain() {
        const value = {
          events,
          overflow,
          errors,
          installations: { ...installations },
        };
        events = [];
        overflow = 0;
        errors = [];
        return value;
      },
    };
  })());
  const kind = __KIND__;
  observer.installations[kind] = (observer.installations[kind] ?? 0) + 1;
  const originalDispose = __CLASS__.prototype.dispose;
  __CLASS__.prototype.dispose = function (...args) {
    observer.record(this, kind, 'before-dispose');
    const result = Reflect.apply(originalDispose, this, args);
    observer.record(this, kind, 'after-dispose');
    return result;
  };
  if (kind === 'surface') {
    const originalApply = __CLASS__.prototype.apply;
    __CLASS__.prototype.apply = function (...args) {
      const publication = args[0];
      observer.record(this, kind, 'before-apply', {
        sequence: publication.sequence,
        reset: publication.reset,
        updates: publication.updates.length,
        removed: publication.removed.length,
        order: publication.order?.length ?? null,
        dpi: args[2],
      });
      const result = Reflect.apply(originalApply, this, args);
      observer.record(this, kind, 'after-apply', {
        sequence: publication.sequence,
      });
      return result;
    };
  } else {
    const originalLoad = __CLASS__.prototype.load;
    __CLASS__.prototype.load = function (...args) {
      const result = Reflect.apply(originalLoad, this, args);
      // Keep the original promise identity and completion boundary. Recording
      // errors are contained; the observer never changes a domain result.
      result.then(
        () => observer.record(this, kind, 'loaded'),
        () => observer.record(this, kind, 'load-rejected'),
      );
      return result;
    };
  }
}
