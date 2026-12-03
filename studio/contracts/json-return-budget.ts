/** Exact compact JSON admission for plain detached DTOs. The caller owns its
 * error codes and byte budget; no platform, editor, or runtime dependency. */
export function assertJsonReturnBudget(
  value: unknown,
  maxBytes: number,
  errors: { exceeded: () => Error; invalid: () => Error },
): void {
  let bytes = 0;
  const charge = (count: number) => {
    bytes += count;
    if (bytes > maxBytes) throw errors.exceeded();
  };
  const string = (text: string) => {
    charge(2);
    // UTF-16 length is a lower bound, including escaped lone surrogates.
    if (text.length > maxBytes - bytes) charge(text.length);
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (code === 34 || code === 92) charge(2);
      else if (code <= 31) charge([8, 9, 10, 12, 13].includes(code) ? 2 : 6);
      else if (code <= 127) charge(1);
      else if (code <= 2047) charge(2);
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          charge(4);
          index++;
        } else charge(6);
      } else charge(code >= 0xdc00 && code <= 0xdfff ? 6 : 3);
    }
  };
  function* fields(object: Record<string, unknown>) {
    for (const key in object) {
      if (!Object.hasOwn(object, key)) continue;
      const item = object[key];
      if (
        item !== undefined &&
        typeof item !== 'function' &&
        typeof item !== 'symbol'
      )
        yield [key, item] as const;
    }
  }
  type Frame =
    | { kind: 'value'; value: unknown }
    | { kind: 'array'; value: unknown[]; index: number }
    | {
        kind: 'object';
        value: Record<string, unknown>;
        entries: ReturnType<typeof fields>;
        first: boolean;
      };
  const ancestors = new Set<object>();
  const stack: Frame[] = [{ kind: 'value', value }];
  while (stack.length) {
    const frame = stack.pop()!;
    if (frame.kind === 'array') {
      if (frame.index === frame.value.length) {
        ancestors.delete(frame.value);
        continue;
      }
      if (frame.index) charge(1);
      stack.push(
        { ...frame, index: frame.index + 1 },
        { kind: 'value', value: frame.value[frame.index] },
      );
      continue;
    }
    if (frame.kind === 'object') {
      const next = frame.entries.next();
      if (next.done) {
        ancestors.delete(frame.value);
        continue;
      }
      if (!frame.first) charge(1);
      string(next.value[0]);
      charge(1);
      stack.push(
        { ...frame, first: false },
        { kind: 'value', value: next.value[1] },
      );
      continue;
    }
    const item = frame.value;
    if (item === null || item === undefined) charge(4);
    else if (typeof item === 'string') string(item);
    else if (typeof item === 'boolean') charge(item ? 4 : 5);
    else if (typeof item === 'number')
      charge(Number.isFinite(item) ? String(item).length : 4);
    else if (typeof item === 'function' || typeof item === 'symbol') charge(4);
    else if (typeof item === 'object') {
      if (ancestors.has(item)) throw errors.invalid();
      ancestors.add(item);
      charge(2);
      if (Array.isArray(item))
        stack.push({ kind: 'array', value: item, index: 0 });
      else {
        const prototype = Object.getPrototypeOf(item);
        if (prototype !== Object.prototype && prototype !== null)
          throw errors.invalid();
        const object = item as Record<string, unknown>;
        stack.push({
          kind: 'object',
          value: object,
          entries: fields(object),
          first: true,
        });
      }
    } else throw errors.invalid();
  }
}
