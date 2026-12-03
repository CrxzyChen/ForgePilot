import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
mkdirSync('artifacts/engine-functional/r16-language-position-work', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-language-position-work/run-'),
);
const root = join(out, 'project');
for (const p of ['scenes', 'scripts', 'capabilities'])
  mkdirSync(join(root, p), { recursive: true });
const scene = JSON.stringify(
  {
    id: 'scene:neutral',
    name: '中文😀',
    objects: Array.from({ length: 200 }, (_, i) => ({
      id: `object:${String(i).padStart(3, '0')}`,
      name: `菜单${i}`,
      components: [
        {
          id: `component:${i}`,
          type: 'core:script',
          data: { path: 'scripts/main.ts' },
        },
      ],
    })),
  },
  null,
  2,
).replaceAll('\n', '\r\n');
const text =
  Array.from({ length: 200 }, (_, i) => `  中文😀 target${i} target \t`).join(
    '\r\n',
  ) + '\n';
const sources: Record<string, string> = {
  'scenes/main.game.json': scene,
  'scripts/main.ts': '// 中文😀\r\nexport {};\n',
  'capabilities/components.json': JSON.stringify(
    { components: [{ type: 'core:script', label: 'Script' }] },
    null,
    2,
  ),
  'search.txt': text,
};
for (const [p, content] of Object.entries(sources))
  writeFileSync(join(root, p), content);
const service = new StudioLanguageService(root),
  artifacts: string[] = [];
const write = (name: string, value: unknown) => {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
};
const location = (source: string, offset: number) => {
  const lines = source.slice(0, offset).split('\n');
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
};
function observe<T>(fn: () => T) {
  const split = Object.getOwnPropertyDescriptor(String.prototype, 'split')!
    .value as typeof String.prototype.split;
  let chars = 0,
    calls = 0;
  String.prototype.split = function (
    this: string,
    separator: string | RegExp,
    limit?: number,
  ) {
    if (separator === '\n') {
      chars += this.length;
      calls++;
    }
    return Reflect.apply(split, this, [separator, limit]) as string[];
  } as typeof String.prototype.split;
  try {
    return { value: fn(), chars, calls };
  } finally {
    String.prototype.split = split;
  }
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  baseline ? 'language-position-work-baseline' : 'language-position-work',
  baseline
    ? 'BASELINE'
    : 'REFERENCE_SEARCH_COORDINATES_AND_LINE_ALLOCATION_NOT_RSS',
  [
    {
      id: 'neutral200-UTF16-CRLF-symbols-filters-and-search-previews',
      run() {
        const index = service.references();
        assert.equal(
          index.symbols.filter((s) => s.kind === 'object').length,
          200,
        );
        for (const s of index.symbols)
          assert.deepEqual(
            { line: s.line, column: s.column },
            location(
              sources[s.path]!,
              Math.max(0, sources[s.path]!.indexOf(JSON.stringify(s.id))),
            ),
          );
        assert(
          service
            .references({ id: 'object:099' })
            .symbols.some((s) => s.id === 'object:099'),
        );
        assert(
          service.references({ path: 'scenes/main.game.json' }).references
            .length > 200,
        );
        const found = service.search('target', ['search.txt']);
        assert.equal(found.length, 400);
        let offset = 0;
        for (const match of found) {
          const at = text.indexOf('target', offset),
            expected = location(text, at);
          assert.deepEqual(
            { line: match.line, column: match.column },
            expected,
          );
          assert.equal(
            match.preview,
            text.split('\n')[expected.line - 1]!.trim().slice(0, 240),
          );
          offset = at + 6;
        }
        write('semantics', { index, found });
        return {
          symbols: index.symbols.length,
          references: index.references.length,
          matches: found.length,
        };
      },
    },
    {
      id: 'same-size-and-mtime-external-edit-is-visible',
      run() {
        const p = join(root, 'scenes/main.game.json'),
          before = statSync(p);
        try {
          const changed = scene.replace('object:099', 'object:999');
          assert.equal(Buffer.byteLength(changed), Buffer.byteLength(scene));
          writeFileSync(p, changed);
          utimesSync(p, before.atime, before.mtime);
          const index = service.references();
          assert(index.symbols.some((s) => s.id === 'object:999'));
          assert(!index.symbols.some((s) => s.id === 'object:099'));
          return { currentBytesObserved: true };
        } finally {
          writeFileSync(p, scene);
          utimesSync(p, before.atime, before.mtime);
        }
      },
    },
    {
      id: 'reference-line-allocation-bounded-by-source-size',
      run() {
        const measured = observe(() => service.references());
        const inputChars = Object.values(sources).reduce(
          (n, source) => n + source.length,
          0,
        );
        write('reference-work', {
          chars: measured.chars,
          calls: measured.calls,
          inputChars,
          budget: inputChars * 8,
        });
        assert.equal(
          measured.value.symbols.filter((s) => s.kind === 'object').length,
          200,
        );
        assert(
          measured.chars <= inputChars * 8,
          'Repeated source-prefix newline arrays exceeded linear allocation budget',
        );
        return { chars: measured.chars, calls: measured.calls, inputChars };
      },
    },
    {
      id: 'search-line-allocation-bounded-by-source-size',
      run() {
        const measured = observe(() =>
          service.search('target', ['search.txt']),
        );
        write('search-work', {
          chars: measured.chars,
          calls: measured.calls,
          inputChars: text.length,
          budget: text.length * 8,
        });
        assert.equal(measured.value.length, 400);
        assert(
          measured.chars <= text.length * 8,
          'Repeated whole-source search newline arrays exceeded linear allocation budget',
        );
        assert.equal(service.search('').length, 0);
        return {
          chars: measured.chars,
          calls: measured.calls,
          inputChars: text.length,
        };
      },
    },
  ],
  [
    process.argv[1]!,
    'studio/workspace/studio-language-service.ts',
    'docs/testing/R16-LANGUAGE-POSITION-WORK.json',
    ...Object.keys(sources).map((p) => join(root, p)),
  ],
  () => artifacts,
);
