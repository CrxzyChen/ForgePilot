import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/** Small lexical scanner: strings/comments cannot contribute Rust delimiters. */
function tokens(source: string) {
  const result: Array<{ text: string; start: number; end: number }> = [];
  let i = 0;
  while (i < source.length) {
    if (/\s/u.test(source[i]!)) {
      i++;
      continue;
    }
    if (source.startsWith('//', i)) {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith('/*', i)) {
      let depth = 1;
      i += 2;
      while (depth && i < source.length) {
        if (source.startsWith('/*', i)) {
          depth++;
          i += 2;
        } else if (source.startsWith('*/', i)) {
          depth--;
          i += 2;
        } else i++;
      }
      assert.equal(depth, 0);
      continue;
    }
    const start = i;
    const raw = source.slice(i).match(/^(?:b|c)?r(#{0,255})"/u);
    if (raw) {
      const end = source.indexOf('"' + raw[1], i + raw[0].length);
      assert(end >= 0);
      i = end + 1 + raw[1]!.length;
    } else if (source[i] === '"' || /^(?:b|c)"/u.test(source.slice(i, i + 2))) {
      if (source[i] !== '"') i++;
      i++;
      while (i < source.length && source[i] !== '"') {
        i += source[i] === '\\' ? 2 : 1;
      }
      assert(i < source.length);
      i++;
    } else {
      const char = source
        .slice(i)
        .match(
          /^(?:b)?'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|.)|[^'\\])'/u,
        );
      const word = source.slice(i).match(/^[A-Za-z_][A-Za-z_0-9]*/u);
      i += char?.[0].length ?? word?.[0].length ?? 1;
    }
    result.push({ text: source.slice(start, i), start, end: i });
  }
  return result;
}
function tests(source: string) {
  const lex = tokens(source);
  const result = new Map<string, string[]>();
  const occurrence = new Map<string, number>();
  const names = [
    ...source.matchAll(
      /#\[test\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z_0-9]*)/gu,
    ),
  ];
  for (const test of names) {
    const name = test[1]!;
    const nth = (occurrence.get(name) ?? 0) + 1;
    occurrence.set(name, nth);
    let first = lex.findIndex(
      (t) => t.start >= test.index! + test[0].length && t.text === '{',
    );
    assert(first >= 0, name);
    let end = first + 1,
      depth = 1;
    while (depth && end < lex.length) {
      if (lex[end]!.text === '{') depth++;
      if (lex[end]!.text === '}') depth--;
      end++;
    }
    assert.equal(depth, 0, name);
    const assertions: string[] = [];
    for (; first < end; first++) {
      if (
        !/^(?:debug_)?assert(?:_[a-zA-Z_0-9]+)?$/u.test(lex[first]!.text) ||
        lex[first + 1]?.text !== '!'
      )
        continue;
      const open = lex[first + 2]!.text;
      const close = { '(': ')', '[': ']', '{': '}' }[open];
      assert(close, name);
      let last = first + 3,
        nested = 1;
      while (nested && last < end) {
        if (lex[last]!.text === open) nested++;
        if (lex[last]!.text === close) nested--;
        last++;
      }
      assert.equal(nested, 0, name);
      assertions.push(
        lex
          .slice(first, last)
          .map((t) => t.text)
          .join(' '),
      );
      first = last - 1;
    }
    result.set(`${name}::${nth}`, assertions);
  }
  return result;
}
export function retainedRustAssertions() {
  const frozen = JSON.parse(
    readFileSync('docs/design/R10-RUST-ASSERTION-PRESERVATION.json', 'utf8'),
  ) as { cases: Array<{ originId: string; currentId: string }> };
  const cache = new Map<string, ReturnType<typeof tests>>();
  const load = (path: string) => {
    if (!cache.has(path))
      cache.set(
        path,
        tests(readFileSync(path, 'utf8').replaceAll('\r\n', '\n')),
      );
    return cache.get(path)!;
  };
  const proof = frozen.cases.map((item) => {
    const [origin, ...oldName] = item.originId.split('::');
    const [current, ...newName] = item.currentId.split('::');
    const old = load(
      `artifacts/r10-architecture/test-source-before/${origin}`,
    ).get(oldName.join('::'));
    const actual = load(current!).get(newName.join('::'));
    assert(old && actual, item.originId);
    assert.deepEqual(
      actual,
      old,
      `Original Rust assertion changed: ${item.originId}`,
    );
    return {
      ...item,
      assertions: actual.length,
      hash: createHash('sha256').update(JSON.stringify(actual)).digest('hex'),
      execution: 'SOURCE_PRESERVATION_ONLY',
    };
  });
  assert.equal(proof.length, 677);
  return {
    originalTests: proof.length,
    retainedMacroAssertions: proof.reduce((n, p) => n + p.assertions, 0),
    proof,
    files: [...cache.keys()],
    scope:
      'Lexical Rust assert macro arguments and order; not executed/device coverage',
  };
}
