(() => {
  'use strict';
  const functionRoots = [(async function(){}).__proto__,
    (function*(){}).__proto__, (async function*(){}).__proto__];
  const roots = [globalThis, Promise, ...functionRoots,
    Object.getPrototypeOf([][Symbol.iterator]()),
    Object.getPrototypeOf(new Map().entries()),
    Object.getPrototypeOf(new Set().values()),
    Object.getPrototypeOf(''[Symbol.iterator]()),
    Object.getPrototypeOf(''.matchAll(/x/g))];
  // Captured compiled factories stay host-owned. Scripts cannot get a new
  // evaluator through a function's constructor, including async/generator ones.
  for (const prototype of [Function.prototype, ...functionRoots]) {
    Object.defineProperty(prototype, 'constructor', {value: undefined});
  }
  for (const name of ['Date', 'eval', 'Function', 'Promise', 'WeakRef',
    'FinalizationRegistry', 'SharedArrayBuffer', 'Atomics', 'Intl', 'Temporal', 'performance']) {
    Object.defineProperty(globalThis, name, {value: undefined});
  }
  Object.defineProperty(Math, 'random', {value() {throw Error('SDK_RANDOM_UNAVAILABLE');}});
  // Deprecated RegExp statics expose hidden last-match state on some engines.
  for (const key of Reflect.ownKeys(RegExp)) {
    if (['length', 'name', 'prototype', Symbol.species].includes(key)) continue;
    const d = Object.getOwnPropertyDescriptor(RegExp, key);
    if (d.configurable) delete RegExp[key];
  }
  const seen = new Set();
  function harden(value) {
    if ((typeof value !== 'object' || value === null) && typeof value !== 'function') return;
    if (seen.has(value)) return;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const d = Object.getOwnPropertyDescriptor(value, key);
      if ('value' in d) harden(d.value);
      else { harden(d.get); harden(d.set); }
    }
    harden(Object.getPrototypeOf(value));
    Object.freeze(value);
  }
  roots.forEach(harden);
})();
