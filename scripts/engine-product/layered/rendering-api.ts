import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { walk } from '../../r10/architecture-inventory.ts';

export const renderingApiPolicy = 'docs/development/contracts/N11-RENDERING-PUBLIC-API.json';
export function surfacePaths() {
  return walk('crates/servers/rendering/src').filter(p => p.endsWith('.rs') &&
    (!p.includes('/gpu_wgpu/') || p.includes('/gpu_wgpu/diagnostics/') ||
      /\/gpu_wgpu\/(?:renderer|service|offscreen_scene|offscreen_query|offscreen_selection|native_controller_residency|native_controller_gpu|native_environment|static_mesh_gpu|ui_raster_v2)\.rs$/u.test(p)) &&
    !p.endsWith('/inspection.rs') && !p.includes('/tests/') && !/test[^/]*\.rs$/u.test(p)).sort();
}
// These are source-level supplements. The release compile probes separately
// resolve aliases/types with rustc and prove inspection is absent.
export function declarations(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, ' ').replace(/\/\/[^\n]*/gu, ' ');
  const entries = [...code.matchAll(/\bpub\s+(?:use\s+[^;]+;|mod\s+\w+\s*[;{]|(?:type|struct|enum|union|trait|static(?:\s+mut)?|const|(?:unsafe\s+)?(?:async\s+)?fn)\s+[^;{]+[;{]|\w+\s*:[^\n]+)/gu)]
    .map(m => m[0]);
  // Trait methods are implicitly public; include their complete declared port.
  // This is a conservative source supplement, not Rust name resolution.
  for (const match of code.matchAll(/\bpub\s+trait\s+[^{}]+\{/gu)) {
    let depth = 1, end = match.index! + match[0].length;
    for (; end < code.length && depth; end++) {
      if (code[end] === '{') depth++;
      if (code[end] === '}') depth--;
    }
    assert.equal(depth, 0, 'Unclosed public trait declaration');
    entries.push(code.slice(match.index, end));
  }
  return entries.map(s => s.replace(/\s+/gu, ' ').trim()).sort();
}
// Deliberately require the reviewed, direct inspection cfg. This conservative
// source check does not try to evaluate arbitrary Rust cfg/cfg_attr expressions;
// rustc probes below remain the authority for ordinary-build visibility.
const inspectionCondition = '#[cfg(feature="inspection")]';
export function inspectionDeclarations(source: string) {
  const blank = (comment: string) => comment.replace(/[^\r\n]/gu, character => ' '.repeat(character.length));
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, blank).replace(/\/\/[^\n]*/gu, blank);
  return [...code.matchAll(/((?:#\s*\[[^\]]*\]\s*)*)\bpub\s+(fn|mod)\s+(inspect_\w+|inspection)\b/gu)]
    .map(m => {
      const attributes = [...m[1]!.matchAll(/#\s*\[[^\]]*\]/gu)]
        .filter(a => /^#\s*\[\s*cfg(?:_attr)?\b/u.test(a[0]));
      return { kind: m[2]!, name: m[3]!, conditions: attributes.map(a => a[0].replace(/\s+/gu, '')),
        conditionRanges: attributes.map(a => ({ start: m.index! + a.index!, end: m.index! + a.index! + a[0].length })) };
    });
}
export function validateInspectionGuards(policy: any, read: (path: string) => string) {
  const expected = policy.inspectionEntries;
  assert(Array.isArray(expected) && expected.length > 0, 'Missing reviewed inspection entries');
  const key = (item: any) => [item.path, item.kind, item.name].join(':');
  assert.equal(new Set(expected.map(key)).size, expected.length, 'Duplicate inspection entry');
  // Ordinary image-inspection operations also use the inspect_ prefix. Restrict
  // this test-only contract to its explicitly reviewed declaration locations.
  const paths = [...new Set<string>(expected.map((item: any) => item.path))];
  assert(paths.every(path => Object.hasOwn(policy.surfaces, path)), 'Inspection location is outside the reviewed public surface');
  const actual = paths.flatMap(path => inspectionDeclarations(read(path)).map(item => ({ path, ...item })));
  assert.deepEqual(actual.map(key).sort(), expected.map(key).sort(), 'Unreviewed inspection entry');
  for (const item of actual) assert.deepEqual(item.conditions, [inspectionCondition],
    'Inspection condition changed: ' + key(item));
  return actual.length;
}
export function validateRenderingApi(policy: any, read = (p: string) => readFileSync(p, 'utf8')) {
  assert.deepEqual(Object.keys(policy.surfaces).sort(), surfacePaths(), 'Unreviewed Rendering surface source');
  for (const path of [...Object.keys(policy.reviewedDeclarationExtensions ?? {}), ...Object.keys(policy.reviewedSurfaceChanges ?? {})]) {
    assert(Object.hasOwn(policy.surfaces, path), 'Unknown Rendering extension source: ' + path);
  }
  for (const [path, baseline] of Object.entries<string[]>(policy.surfaces)) {
    const extension = policy.reviewedDeclarationExtensions?.[path];
    let expected = baseline;
    if (extension) {
      assert.equal(baseline.filter(line => line === extension.before).length, 1, 'Unknown prior declaration: ' + path);
      expected = baseline.map(line => line === extension.before ? extension.after : line).sort();
    }
    const changes = policy.reviewedSurfaceChanges?.[path];
    if (changes) {
      expected = [...expected];
      for (const prior of changes.removed) {
        const index = expected.indexOf(prior);
        assert(index >= 0, 'Unknown prior Rendering declaration: ' + path);
        expected.splice(index, 1);
      }
      expected.push(...changes.added);
      expected.sort();
    }
    assert.deepEqual(declarations(read(path)), expected, 'Unreviewed Rendering public surface: ' + path);
  }
  const lib = read('crates/servers/rendering/src/lib.rs');
  for (const name of policy.privateModules) {
    assert(new RegExp('pub\\(crate\\) mod ' + name + ';').test(lib), 'Rendering backend alias must be crate-private: ' + name);
    assert(!new RegExp('\\bpub mod ' + name + ';').test(lib), 'Rendering backend public alias: ' + name);
  }
  const visual = read('crates/servers/rendering/src/visual/mod.rs');
  for (const name of ['render', 'resources']) assert(visual.includes('pub(crate) mod ' + name + ';'), 'Rendering internal visual owner exposed: ' + name);
  const renderer = read('crates/servers/rendering/src/gpu_wgpu/renderer.rs');
  for (const name of ['create', 'create_with_surface'])
    assert(renderer.includes('pub(crate) async fn ' + name + '('), 'Raw device constructor exposed: ' + name);
  const inspectionEntries = validateInspectionGuards(policy, read);
  return { privateModules: policy.privateModules.length, surfaces: Object.keys(policy.surfaces).length, inspectionEntries,
    hashes: Object.fromEntries([renderingApiPolicy, 'scripts/engine-product/layered/rendering-api.ts',
      ...surfacePaths()].map(p => [p, createHash('sha256').update(readFileSync(p)).digest('hex')])),
    releaseCompileGate: 'scripts/engine-product/layered/rendering-api-privacy.py' };
}
export function renderingApiControls(policy: any) {
  const cases: Record<string, string> = {};
  const lib = 'crates/servers/rendering/src/lib.rs';
  const data = 'crates/servers/rendering/src/data.rs';
  for (const [name, path, append] of [
    ['public-path-alias', lib, '#[path="gpu_wgpu/animation_gpu_batch.rs"] pub mod renamed_backend;'],
    ['public-type-alias', data, 'pub type HiddenGpuOwner = crate::animation_gpu_batch::Batch;'],
    ['public-item-reexport', lib, 'pub use animation_gpu_batch::Batch as HiddenGpuOwner;'],
    ['grouped-wildcard-reexport', data, 'pub use crate::{animation_gpu_batch::*};'],
    ['nested-inline-export', data, 'pub mod accidental { pub use crate::render_resources::RenderResources; }'],
    ['public-static-owner', data, 'pub static GPU: std::sync::LazyLock<crate::render_resources::RenderResources> = todo!();'],
    ['public-trait-owner', data, 'pub trait BackendAccess { fn gpu(&self) -> &crate::render_resources::RenderResources; }'],
  ]) {
    assert.throws(() => validateRenderingApi(policy, p => readFileSync(p, 'utf8') + (p === path ? '\n' + append : '')), /Unreviewed Rendering public surface/u);
    cases[name!] = 'PASS';
  }
  for (const entry of policy.inspectionEntries) {
    const original = readFileSync(entry.path, 'utf8');
    const declarationsForEntry = inspectionDeclarations(original).filter(item => item.kind === entry.kind && item.name === entry.name);
    assert.equal(declarationsForEntry.length, 1, 'Inspection mutation must hit exactly one declaration');
    assert.equal(declarationsForEntry[0]!.conditionRanges.length, 1, 'Inspection mutation must hit exactly one condition');
    const range = declarationsForEntry[0]!.conditionRanges[0]!;
    const replaceCondition = (replacement: string) => original.slice(0, range.start) + replacement + original.slice(range.end);
    for (const [name, replacement] of [
      ['removed', ''],
      ['broadened', '#[cfg(any(feature = "inspection", not(test)))]'],
      ['ineffective-cfg-attr', '#[cfg_attr(any(), cfg(feature = "inspection"))]'],
      ['comment-only', '/* #[cfg(feature = "inspection")] */'],
      ['detached', '#[cfg(feature = "inspection")] const DETACHED_INSPECTION_GUARD: () = ();'],
    ]) {
      const source = replaceCondition(replacement!);
      assert.notEqual(source, original);
      assert.deepEqual(declarations(source), declarations(original), 'A guard mutation must not change an original public declaration');
      assert.throws(() => validateRenderingApi(policy, p => p === entry.path ? source : readFileSync(p, 'utf8')),
        /Inspection condition changed/u);
      cases['inspection-' + entry.name + '-' + name] = 'PASS';
    }
    // Formatting, comments and unrelated attributes do not detach the cfg.
    const formatted = replaceCondition('#[allow(dead_code)]\n#[cfg(\n feature = "inspection"\n)]\n/* attached */\n#[allow(unused)]');
    validateRenderingApi(policy, p => p === entry.path ? formatted : readFileSync(p, 'utf8'));
  }
  return cases;
}
