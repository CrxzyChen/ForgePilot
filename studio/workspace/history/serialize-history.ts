/** Preserve pretty JSON bytes without forming a string for the entire history. */
export function* serializeHistoryJson(history: { entries: unknown[] }): Generator<string> {
  yield '{';
  let separator = '';
  for (const key of Object.keys(history)) {
    if (key === 'entries') {
      const entries = history.entries, length = entries.length;
      yield `${separator}\n  "entries": [`;
      for (let index = 0; index < length; index++) {
        yield index ? ',\n    ' : '\n    ';
        // An object wrapper preserves the array element's toJSON key. Omitted
        // object values become null here, as they do in a JSON array.
        const name = String(index);
        const wrapped = JSON.stringify({ [name]: entries[index] }, null, 2);
        if (wrapped === '{}') { yield 'null'; continue; }
        const prefix = `{\n  ${JSON.stringify(name)}: `;
        let start = prefix.length;
        const end = wrapped.length - 2;
        while (start < end) {
          const newline = wrapped.indexOf('\n', start);
          if (newline < 0 || newline >= end) { yield wrapped.slice(start, end); break; }
          yield wrapped.slice(start, newline);
          yield '\n  ';
          start = newline + 1;
        }
      }
      yield length ? '\n  ]' : ']';
    } else {
      const wrapped = JSON.stringify({ [key]: Reflect.get(history, key) }, null, 2);
      if (wrapped === '{}') continue;
      yield `${separator}\n`;
      yield wrapped.slice(2, -2);
    }
    separator = ',';
  }
  yield '\n}\n';
}
