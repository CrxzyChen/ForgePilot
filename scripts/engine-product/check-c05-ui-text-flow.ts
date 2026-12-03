import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareNativeUiLayoutSourceV2 } from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import { NativeUiHostV2 } from '../../studio/runtime-host/native-ui-host-v2.ts';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import { copyNativeUiPublicationV2 } from '../../studio/resource-validation/native-ui-publication-v2.ts';
import type { NativeUiPublicationV2 } from '../../studio/contracts/native-ui-publication-v2.ts';

const out = resolve(process.argv[2] ?? 'artifacts/c05-ui-text-flow-20261105');
mkdirSync(out, { recursive: true });
const checks: string[] = [];
const doc = { version: 'native-ui-document/2', font: { face: 'font:noto-sans-sc', missingFace: 'reject', missingGlyph: 'reject' },
  nodes: ['word', 'grapheme', 'legacy'].map((id, i) => ({ id, parent: null, kind: i === 0 ? 'button' : 'label',
    anchors_min: [0, 0], anchors_max: [1, 0], offsets: [10, 10 + i * 150, -10, 140 + i * 150],
    visible: true, enabled: true, clip_children: false, text: '北岸货站 Timber depot delivering cargo through the northern forest and returning to the harbor with supplies',
    text_style: { size: 24, align: 'left', ...(i < 2 ? { flow: { version: 'native-ui-text-flow/1', wrap: id, overflow: 'ellipsis', max_lines: 3 } } : {}) },
    image: null, fixed_list: null })) };
const text = JSON.stringify(doc), source = prepareNativeUiLayoutSourceV2(text, createHash('sha256').update(text).digest('hex'));
const publications: NativeUiPublicationV2[] = [];
let host: NativeUiHostV2 | undefined;
try {
  host = await NativeUiHostV2.open({ executable: resolve('target/debug/ui-runtime-v2.exe'), projectRoot: out,
    observeWork: true, publish: p => { publications.push(p); } }, source, [320, 480]);
  const receiver = new NativeUiPublicationReceiverV2({ token: host.token, documentSha256: source.sha256,
    nodes: source.nodes, observeWork: true });
  receiver.apply(publications[0]);
  for (const id of ['word', 'grapheme']) {
    const n = receiver.node(id)!;
    assert.equal(n.text, doc.nodes[0]!.text);
    assert.equal(n.text_layout?.version, 'native-ui-text-layout/1');
    assert.equal(n.text_layout?.lines, 3);
    assert(n.text_layout?.text.endsWith('…') && n.text_layout.truncated);
  }
  assert(!Object.hasOwn(receiver.node('legacy')!, 'text_layout'));
  checks.push('actual native selected line breaks and ellipsis preserve source text and exact legacy wire');
  await host.request({ op: 'input', event: { type: 'pointer_down', point: [20, 30] } });
  receiver.apply(publications.at(-1)); assert.equal(publications.at(-1)!.updates.length, 0);
  const reply = await host.request({ op: 'input', event: { type: 'pointer_up', point: [20, 30] } });
  receiver.apply(publications.at(-1)); assert.equal(reply.routed?.activated, 'word');
  checks.push('native text flow retains button input and state-only focus does not emit text updates');
  const initial = receiver.node('word')!.text_layout;
  await host.request({ op: 'resize', viewport: [220, 480] }); receiver.apply(publications.at(-1));
  assert.notEqual(receiver.node('word')!.text_layout?.text, initial?.text);
  await host.request({ op: 'patch', id: 'word', text: 'New shipment\r\n新货物' }); receiver.apply(publications.at(-1));
  assert.equal(receiver.node('word')!.text, 'New shipment\r\n新货物');
  assert.equal(receiver.node('word')!.text_layout?.text, 'New shipment\n新货物');
  checks.push('viewport and addressed text invalidate native display only; source CRLF remains intact');
  const seq = receiver.sequence!, preserved = receiver.node('word');
  const patch = () => ({ ...structuredClone(publications.at(-1)!), reset: false, sequence: seq + 1, baseSequence: seq,
    updates: [structuredClone(preserved!)], removed: [], order: null });
  for (const alter of [
    (p: ReturnType<typeof patch>) => { delete (p.updates[0] as { text_layout?: unknown }).text_layout; },
    (p: ReturnType<typeof patch>) => { Object.assign(p.updates[0]!.text_layout!, { version: 'native-ui-text-layout/2' }); },
    (p: ReturnType<typeof patch>) => { Object.assign(p.updates[0]!.text_style!.flow!, { wrap: 'none' }); },
    (p: ReturnType<typeof patch>) => { Object.assign(p.updates[0]!.text_layout!, { lines: 256 }); },
    (p: ReturnType<typeof patch>) => { Object.assign(p.updates[0]!.text_layout!, { text: 'x'.repeat(196608), lines: 1 }); },
  ]) {
    const bad = patch(); alter(bad); assert.throws(() => receiver.apply(bad));
    assert.equal(receiver.sequence, seq); assert.equal(receiver.node('word'), preserved);
  }
  const unsolicited = patch(); unsolicited.updates = [{ ...structuredClone(receiver.node('legacy')!), text_layout: preserved!.text_layout }];
  assert.throws(() => receiver.apply(unsolicited));
  checks.push('missing/unsolicited/version/descriptor/line and retained derived capacity reject before receiver mutation');
  const batch = patch();
  batch.updates = ['word', 'grapheme'].map(id => ({ ...structuredClone(receiver.node(id)!), text_layout: {
    version: 'native-ui-text-layout/1', text: 'x'.repeat(100000), lines: 1, truncated: true } }));
  assert.throws(() => copyNativeUiPublicationV2(batch));
  checks.push('wire update derived capacity is aggregated separately without increasing source capacity');
  await assert.rejects(host.request({ op: 'patch', id: 'word', text: '\u{10ffff}' }));
  await host.request({ op: 'snapshot' }); receiver.apply(publications.at(-1));
  assert.equal(receiver.node('word')!.text, 'New shipment\r\n新货物');
  checks.push('actual native glyph-layout failure is atomic and session can snapshot unchanged state');
  await assert.rejects(NativeUiHostV2.open({ executable: resolve(out, 'baseline/target/debug/ui-runtime-v2.exe'),
    projectRoot: out, observeWork: false, publish: () => { throw Error('old host must never publish unsupported flow'); } }, source, [320, 480]));
  checks.push('preserved old native executable rejects explicit new source capability without fallback');
  const fontSource = (missingFace: string) => {
    const selected = JSON.stringify({ ...doc, font: { ...doc.font, face: 'font:unavailable', missingFace } });
    return prepareNativeUiLayoutSourceV2(selected, createHash('sha256').update(selected).digest('hex'));
  };
  await assert.rejects(NativeUiHostV2.open({ executable: resolve('target/debug/ui-runtime-v2.exe'),
    projectRoot: out, observeWork: false, publish: () => { throw Error('unselected font must not provide metrics'); } }, fontSource('reject'), [320, 480]));
  const fallback = await NativeUiHostV2.open({ executable: resolve('target/debug/ui-runtime-v2.exe'),
    projectRoot: out, observeWork: false, publish: p => { assert.equal(p.updates[0]!.text_layout?.text, publications[0]!.updates[0]!.text_layout?.text); } }, fontSource('bundled-default'), [320, 480]);
  await fallback.dispose();
  checks.push('layout-only native host rejects unknown requested font; explicit bundled fallback uses identical shared metrics');
  const views = receiver.snapshot();
  receiver.close(); await host.dispose();
  assert.equal(receiver.size, 0); assert(Object.values(host.residency).every(n => n === 0));
  checks.push('native process, retained view and queued payload retire');
  writeFileSync(resolve(out, 'native-flow-checks.json'), JSON.stringify({ status: 'PASS', checks, views, residency: host.residency }, null, 2));
  console.log('PASS', checks.length);
} catch (error) {
  writeFileSync(resolve(out, `native-flow-failure-${Date.now()}.json`), JSON.stringify({ status: 'FAIL', checks, error: String(error) }, null, 2));
  throw error;
} finally { await host?.dispose(); }
