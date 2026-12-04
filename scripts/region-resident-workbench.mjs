import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';
import { projectChanges, sha, watchSlots, write } from './region-resident-journey.mjs';

const root = process.env.AIGAME_STUDIO_UI2_GATE_PROJECT, out = process.env.REGION_OUT;
const phase = process.env.REGION_PHASE;

async function work(window) {
  const evaluate = script => window.webContents.executeJavaScript(script);
  async function until(fn, label) {
    const deadline = Date.now() + 60000;
    for (;;) {
      const value = await fn();
      if (value) return value;
      if (Date.now() > deadline) throw Error(label + ' ' + await evaluate('document.body.innerText.slice(-2500)'));
      await delay(100);
    }
  }
  async function click(selector) {
    const query = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await until(() => evaluate(query + ' && !' + query + '.disabled'), selector);
    await evaluate(query + '.click()');
  }
  async function invoke(path, args) {
    const result = await evaluate('window.aiGameStudio.' + path + '(...' + JSON.stringify(args) + ')');
    assert(result.ok, JSON.stringify(result)); return result.value;
  }
  await until(() => evaluate('!!document.querySelector(".main-menu")'), 'open workbench');
  const project = await invoke('projects.current', []);
  assert.equal(project.root, root);
  if (phase === 'author') {
    const sources = projectChanges(root,process.env.REGION_PORTABLE === 'true');
    const proposal = await invoke('workspace.changeSets.propose', [{
      summary:'Keep west and east camp residents in their home cells',
      operations:Object.entries(sources).map(([path, content]) => ({ command:'project.file.write',input:{path,content,baseHash:sha(join(root,path))} })),
    }, 'region-residency']);
    write(join(out, 'proposal.json'), proposal);
    await evaluate('window.__regionApproval=null;void window.aiGameStudio.workspace.changeSets.requestApproval('
      + JSON.stringify(proposal.id) + ').then(value=>window.__regionApproval=value)');
    const confirm = '.complete-change-review [data-review-action="confirm"]';
    await click(confirm);
    for (const file of proposal.files) {
      await evaluate('Array.from(document.querySelectorAll(".complete-change-review nav button")).find(b=>b.title===' + JSON.stringify(file.path) + ').click()');
      await click(confirm);
    }
    await click('.complete-change-review [data-review-action="approve"]');
    const approved = await until(() => evaluate('window.__regionApproval'), 'approve authored sources');
    assert(approved.ok, JSON.stringify(approved));
    const result = await invoke('workspace.changeSets.apply', [proposal.id, proposal.proposalHash]);
    assert.equal(result.status, 'applied');
    for (const [path, content] of Object.entries(sources)) assert.equal(fs.readFileSync(join(root,path),'utf8'),content);
    write(join(out,'applied.json'),result);
    return { pid:process.pid, status:'applied', changed:Object.keys(sources) };
  }
  const applied = JSON.parse(fs.readFileSync(join(dirname(root), 'author/applied.json')));
  for (const file of applied.files) assert.equal(sha(join(root,file.path)), file.afterHash);
  const slotRoot = join(root, '.aigame/local/native-preview-saves');
  const watcher = watchSlots(phase, slotRoot);
  const status = async () => {
    const response = await evaluate('window.aiGameStudio.workspace.nativePreview(' + JSON.stringify(root) + ',"player.preview.status")');
    if (!response.ok && response.error.code === 'NATIVE_PREVIEW_BRIDGE_BUSY') return null;
    assert(response.ok, JSON.stringify(response));
    return response.value;
  };
  await click('.titlebar-run button[title="运行游戏"]');
  const started = await until(async () => {
    const state = await status(); assert(state?.status !== 'failed', JSON.stringify(state));
    return state?.status === 'running' && state;
  }, 'start ordinary preview');
  assert.equal(started.projectRevision, process.env.REGION_REVISION);
  const query = [
    'import json,psutil,sys',
    'root=psutil.Process(int(sys.argv[1]))',
    'matches=[]',
    'for child in root.children():',
    ' try:',
    '  args=child.cmdline()',
    "  if '--native-host-stdio' in args and sys.argv[2] in args: matches.append(dict(pid=child.pid,created=child.create_time(),executable=child.exe()))",
    ' except psutil.NoSuchProcess: pass',
    'print(json.dumps(matches))',
  ].join('\n');
  const native = JSON.parse(execFileSync('python',['-c',query,String(process.pid),started.owner],{windowsHide:true,encoding:'utf8'}));
  assert.equal(native.length,1,'one native process for this preview owner');
  native[0].sha256 = sha(native[0].executable);
  write(join(out,'started.json'), started);
  // The Workbench already polls this ordered IPC channel. Observe the native PID and
  // actual game-owned save files while running without racing the UI's status requests.
  await watcher(out, async () => { process.kill(native[0].pid,0); });
  await delay(450);
  await click('.titlebar-run button[title="停止"]');
  const ended = await until(async () => {
    const state = await status(); return state?.processRetired && state;
  }, 'stop ordinary preview');
  assert(!ended.forced && ended.status === 'stopped', JSON.stringify(ended));
  return { pid:process.pid, native:native[0], renderer:window.webContents.getOSProcessId(), started, ended };
}

let launched = false;
app.on('browser-window-created', (_,window) => window.webContents.once('did-finish-load', () => {
  if (launched) return;
  launched = true;
  work(window).then(result => {
    write(join(out,'workbench.json'), { status:'PASS', phase, result });
    app.quit();
  }).catch(error => {
    write(join(out,'workbench.json'), { status:'FAIL',phase,error:String(error.stack ?? error) });
    app.exit(1);
  });
}));
await import(pathToFileURL(process.env.REGION_MAIN).href);
