// Inserted before the original input probe's close phase; all original checks remain.
phase = 'bottom-panel';
report.panelJourney = [];
await toolbar('暂停');
await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");
await frame();
for (const label of ['控制台', '问题', '测试', '调试', '任务输出', '性能', '事件时间线', '控制台']) {
  const point = await js(`(()=>{const e=[...document.querySelectorAll('nav[aria-label="底部工具"] button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)}));if(!e)throw Error('Missing bottom panel');const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(point.x * dpi), y: Math.round(point.y * dpi), button: 'left', clickCount: 1 });
  await wait(`(()=>{const e=document.querySelector('nav[aria-label="底部工具"] button[aria-pressed="true"]');return e?.textContent.trim().startsWith(${JSON.stringify(label)})})()`);
  await frame();
  const view = await js(`(()=>{const e=document.querySelector('.bottom-dock'),r=e.getBoundingClientRect();return{label:${JSON.stringify(label)},text:document.querySelector('.bottom-output').innerText,footer:document.querySelector('.status-bar').innerText,tick:window.inputRuntimeTick,clip:{x:Math.round(r.x*devicePixelRatio),y:Math.round(r.y*devicePixelRatio),width:Math.round(r.width*devicePixelRatio),height:Math.round(r.height*devicePixelRatio)}}})()`);
  assert(view.footer.includes('paused · Tick ' + view.tick));
  if (label === '性能') {
    assert(view.text.includes('Tick ' + view.tick));
    view.capture = (await screenshot(view.clip, 'bottom-profiler')).sample;
  }
  if (label === '调试') assert(view.text.includes('Call Stack') && view.text.includes('Scopes') && view.text.includes('Watches'));
  view.runtimeDiagnostics = await js('window.panelDiagnostics??[]');
  view.problemBadge = Number(await js(`(()=>{const e=[...document.querySelectorAll('nav[aria-label="底部工具"] button')].find(b=>b.textContent.trim().startsWith('问题'));return e.querySelector('span').textContent})()`));
  if (label === '问题') {
    view.problemRows = await js(`[...document.querySelectorAll('.problems-list button')].map(b=>b.textContent.trim().replace(/\\s+/g,' '))`);
    for (const diagnostic of view.runtimeDiagnostics) {
      const expected = ('T'+diagnostic.tick+' · '+diagnostic.phase+' · '+diagnostic.file+':'+diagnostic.line+':'+diagnostic.column+' — '+diagnostic.message).replace(/\s+/g,' ');
      assert(view.problemRows.includes(expected), 'Current runtime diagnostic detail missing');
    }
  }
  report.panelJourney.push(view);
}
report.panelJourney.at(-1).capture = (await screenshot(report.panelJourney.at(-1).clip, 'bottom-console')).sample;

const problemView = report.panelJourney.find(v=>v.label==='问题');
const otherProblems = problemView.problemRows.length-problemView.runtimeDiagnostics.length;
assert(otherProblems>=0);
for (const view of report.panelJourney) assert.equal(view.problemBadge,otherProblems+view.runtimeDiagnostics.length);
report.diagnosticCountBinding = { otherProblems, runtimeCounts:report.panelJourney.map(v=>v.runtimeDiagnostics.length), badges:report.panelJourney.map(v=>v.problemBadge) };
