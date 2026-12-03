import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {capabilitiesForProject} from '../studio/capabilities/capability-registry.ts';
import {NativeRuntimeOwnerHost} from '../studio/workspace/runtime-owner-host.ts';
import {fontFixture} from './engine-product/fonts/fixture.mjs';
import {uiResourcesSource} from './n14-ui-resources-source.ts';

test('Workbench runtime HUD uses project fonts, bound actions and committed state', async t => {
  const root = mkdtempSync(join(tmpdir(), 'game-project-font-hud-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const read = path => JSON.parse(readFileSync(join(root,path),'utf8'));
  const {font} = fontFixture(root);
  const manifest = read('scripts/runtime.json');
  for (const [path, bytes] of Object.entries(uiResourcesSource(manifest, read(manifest.scene), font)))
    writeFileSync(join(root,path), bytes);
  const state = capabilitiesForProject(root, ['ui']).flatMap(c => c.components).find(c => c.type === 'ui:state');
  assert.equal(state.runtimeSupport.state, 'available');
  const executable = resolve('target/debug', process.platform === 'win32' ? 'game-runtime.exe' : 'game-runtime');
  const runtime = new NativeRuntimeOwnerHost(root, executable, () => {});
  const call = (command, args = {}) => runtime.execute(command, args);
  const viewport = [960,640];
  const snapshot = async token => (await call('runtime.ui.snapshot', {token})).publication;
  const activate = async token => {
    const button = (await snapshot(token)).updates.find(n => n.id === 'collect').bounds;
    const point = [button.x + button.width / 2, button.y + button.height / 2];
    for (const type of ['pointer_down','pointer_up'])
      await call('runtime.ui.input', {token,event:{type,point}});
  };
  try {
    await call('runtime.start', {ticks:1, continuous:false});
    const catalog = await call('runtime.ui.documents');
    assert.equal(catalog.version, 'native-ui-catalog/6');
    const open = () => call('runtime.ui.open_document', {id:catalog.entry, viewport});
    const bound = await open();
    assert.equal(bound.presentation, 'native-ui-project-paint/1');
    assert.equal(bound.font, null);
    assert.deepEqual(bound.projectFont, {id:font.id, faces:font.fonts.map(({id,bytes,sha256}) => ({id,bytes,sha256}))});
    const frame = await snapshot(bound.token);
    assert(frame.paint.raster.glyphs.length > 0);
    assert.equal(frame.updates.find(n => n.id === 'bidi').text_layout.version, 'native-ui-text-layout/2');
    await assert.rejects(call('runtime.ui.patch', {token:bound.token,node:'hud',fields:{text:'override'}}),
      {code:'NATIVE_UI_STATE_AUTHORITATIVE'});
    await activate(bound.token);
    await call('runtime.step_tick');
    assert.equal((await snapshot(bound.token)).updates.find(n => n.id === 'hud').text, 'Collected 1');
    const preview = await call('runtime.ui.open', {source:'ui/main.json',viewport});
    await assert.rejects(snapshot(bound.token), {code:'NATIVE_UI_SESSION_STALE'});
    await activate(preview.token);
    await call('runtime.step_tick');
    assert.equal((await snapshot(preview.token)).updates.find(n => n.id === 'hud').text, 'Collected 1');
    await call('runtime.ui.close', {token:preview.token});
    assert.equal(await call('runtime.ui.current'), null);

    const path = join(root, font.fonts[0].path);
    const bytes = readFileSync(path);
    const changed = Buffer.from(bytes);
    changed[changed.length - 1] ^= 1;
    writeFileSync(path, changed);
    await assert.rejects(open(), {code:'TEXT_FONT_CHANGED'});
    assert.equal(await call('runtime.ui.current'), null);
    writeFileSync(path, bytes);
    const last = await open();
    await runtime.stop();
    assert.equal(await call('runtime.ui.current'), null);
    await assert.rejects(snapshot(last.token), {code:'NATIVE_UI_SESSION_STALE'});
  } finally {
    await runtime.dispose();
  }
});
