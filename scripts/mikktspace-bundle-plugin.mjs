import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Keep the upstream algorithm intact; adapt only its Node loader to embedded WASM.
 * Version and loader assertions intentionally fail on upstream changes.
 */
export function mikktspaceBundlePlugin() {
  const require = createRequire(import.meta.url),
    entry = require.resolve('mikktspace');
  const packageJson = JSON.parse(
    readFileSync(join(dirname(entry), '../../package.json'), 'utf8'),
  );
  assert.equal(packageJson.version, '1.1.1');
  const id = '\0forgepilot-mikktspace';
  return {
    name: 'forgepilot-mikktspace',
    enforce: 'pre',
    resolveId(source) {
      if (source === 'mikktspace') return id;
    },
    load(source) {
      if (source !== id) return;
      let code = readFileSync(entry, 'utf8');
      const decoder = 'const { TextDecoder } = require(String.raw`util`);';
      const loader =
        "const path = require('path').join(__dirname, 'mikktspace_main_bg.wasm');\nconst bytes = require('fs').readFileSync(path);";
      code = code.replaceAll('\r\n', '\n');
      for (const fragment of [decoder, loader])
        assert.equal(
          code.split(fragment).length,
          2,
          'Upstream WASM loader changed; review compatibility.',
        );
      const bytes = readFileSync(
        join(dirname(entry), 'mikktspace_main_bg.wasm'),
      );
      assert(WebAssembly.validate(bytes));
      code = code
        .replace(decoder, '')
        .replace(
          loader,
          `const bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0));`,
        )
        .replaceAll('module.exports', 'api');
      assert(
        !code.includes('require(') && !code.includes('__dirname'),
        'Unexpected runtime filesystem dependency',
      );
      return `/*! mikktspace 1.1.1 — MIT, Copyright (c) 2021 Don McCurdy; see THIRD-PARTY-NOTICES.md. Loader adapted by ForgePilot. */\nconst api={};\n${code}\nexport const generateTangents=api.generateTangents;`;
    },
  };
}
