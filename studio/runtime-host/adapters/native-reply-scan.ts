// Internal syntax-only success check. The caller enforces the wire byte limit.
// False delegates errors to the existing JSON.parse/error handling path.
export function isSuccessfulNativeReplyFrame(text: string): boolean {
  let i = 0;
  const n = text.length,
    stack: number[] = [];
  const invalid = (): never => {
    throw SyntaxError('Invalid JSON frame');
  };
  const white = () => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) i++;
      else break;
    }
  };
  const string = () => {
    if (text.charCodeAt(i++) !== 34) invalid();
    while (i < n) {
      const c = text.charCodeAt(i++);
      if (c === 34) return;
      if (c < 32) invalid();
      if (c === 92) {
        const e = text.charCodeAt(i++);
        if (e === 117) {
          for (let k = 0; k < 4; k++) {
            const h = text.charCodeAt(i++);
            if (!(
              (h >= 48 && h <= 57) ||
              (h >= 65 && h <= 70) ||
              (h >= 97 && h <= 102)
            ))
              invalid();
          }
        } else if (
          e !== 34 &&
          e !== 92 &&
          e !== 47 &&
          e !== 98 &&
          e !== 102 &&
          e !== 110 &&
          e !== 114 &&
          e !== 116
        )
          invalid();
      }
    }
    invalid();
  };
  const atom = () => {
    white();
    const c = text.charCodeAt(i);
    if (c === 34) {
      string();
      return;
    }
    if (c === 123) {
      i++;
      stack.push(3);
      return;
    }
    if (c === 91) {
      i++;
      stack.push(0);
      return;
    }
    if (c === 116 && text.startsWith('true', i)) {
      i += 4;
      return;
    }
    if (c === 102 && text.startsWith('false', i)) {
      i += 5;
      return;
    }
    if (c === 110 && text.startsWith('null', i)) {
      i += 4;
      return;
    }
    if (c === 45) i++;
    let digit = text.charCodeAt(i);
    if (digit === 48) i++;
    else if (digit >= 49 && digit <= 57) {
      do {
        i++;
        digit = text.charCodeAt(i);
      } while (digit >= 48 && digit <= 57);
    } else invalid();
    if (text.charCodeAt(i) === 46) {
      i++;
      digit = text.charCodeAt(i);
      if (!(digit >= 48 && digit <= 57)) invalid();
      do {
        i++;
        digit = text.charCodeAt(i);
      } while (digit >= 48 && digit <= 57);
    }
    digit = text.charCodeAt(i);
    if (digit === 69 || digit === 101) {
      i++;
      digit = text.charCodeAt(i);
      if (digit === 43 || digit === 45) i++;
      digit = text.charCodeAt(i);
      if (!(digit >= 48 && digit <= 57)) invalid();
      do {
        i++;
        digit = text.charCodeAt(i);
      } while (digit >= 48 && digit <= 57);
    }
  };
  // States: array first/after-value/required-value = 0/1/2;
  // object first-key/after-value/required-key = 3/4/5. No per-node objects.
  const value = () => {
    atom();
    while (stack.length) {
      // Bound scanner stack storage; preserve existing deep-input semantics via JSON.parse.
      if (stack.length > 256) throw RangeError('Deep JSON fallback');
      white();
      const at = stack.length - 1,
        state = stack[at],
        c = text.charCodeAt(i);
      if (state === 0 || state === 2) {
        if (c === 93 && state === 0) {
          i++;
          stack.pop();
        } else {
          stack[at] = 1;
          atom();
        }
      } else if (state === 1) {
        if (c === 93) {
          i++;
          stack.pop();
        } else if (c === 44) {
          i++;
          stack[at] = 2;
        } else invalid();
      } else if (state === 3 || state === 5) {
        if (c === 125 && state === 3) {
          i++;
          stack.pop();
        } else {
          string();
          white();
          if (text.charCodeAt(i++) !== 58) invalid();
          stack[at] = 4;
          atom();
        }
      } else {
        if (c === 125) {
          i++;
          stack.pop();
        } else if (c === 44) {
          i++;
          stack[at] = 5;
        } else invalid();
      }
    }
  };
  let ok: boolean | undefined,
    hasResult = false;
  try {
    white();
    if (text.charCodeAt(i++) !== 123) invalid();
    white();
    if (text.charCodeAt(i) !== 125)
      while (true) {
        white();
        const start = i;
        string();
        const end = i;
        // Even fully escaped "result" fits in 38 UTF-16 code units.
        const name =
          end - start <= 38 ? JSON.parse(text.slice(start, end)) : undefined;
        white();
        if (text.charCodeAt(i++) !== 58) invalid();
        white();
        const begin = i;
        value();
        if (name === 'ok')
          ok =
            text.slice(begin, i) === 'true'
              ? true
              : text.slice(begin, i) === 'false'
                ? false
                : undefined;
        if (name === 'result') hasResult = true;
        white();
        if (text.charCodeAt(i) === 125) break;
        if (text.charCodeAt(i++) !== 44) invalid();
      }
    i++;
    white();
    if (i !== n) invalid();
    return ok === true && hasResult;
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    const v = JSON.parse(text);
    return !!v && v.ok === true && Object.hasOwn(v, 'result');
  }
}
