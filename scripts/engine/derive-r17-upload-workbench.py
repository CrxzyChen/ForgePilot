"""Preserve old frame-target journey; derive a separate upload/source journey."""
from pathlib import Path
p=Path('scripts/engine/check-r17-player-frame-target-workbench.mjs')
s=p.read_text(encoding='utf8')
prefix=s[:s.index("  await click('[data-action=\"start\"]');")]
tail=s[s.index("  row.afterDiagnostic=await snapshot('after-diagnostic');"):]
prefix=prefix.replace('copyFileSync,existsSync','copyFileSync,readFileSync,existsSync')
prefix=prefix.replace('r17-player-frame-target-workbench','r17-upload-source-workbench').replace("'player-frame-target-workbench'","'upload-source-workbench'")
prefix=prefix.replace('artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json','artifacts/engine-functional/r17-sprite-upload-events/lifecycle-fixture-VHJIlA/fixture.json')
prefix=prefix.replace('docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v8.json','docs/design/R17-UPLOAD-SOURCE-NAVIGATION-v1.json')
prefix=prefix.replace('fixture.cases.map(f=>','fixture.packages.map((f,index)=>')
prefix=prefix.replace("join(out,f.id,'project')", "join(out,`sprite-${index}`,'project')").replace('return{id:f.id,root,hashes}', 'return{id:`sprite-${index}`,root,hashes}')
body='''  await click('[data-action="start"]');await idle();row.started=await status();assert.equal(row.started.state,'RUNNING');assert.equal(row.started.version,'native-player-diagnostic-session/9');
  async function readTint(){for(let i=0;i<8;i++){await click('[data-action="uploads"]');await idle();assert(await evaluate(`!!document.querySelector('[data-player-uploads]')`));if(await evaluate(`!!document.querySelector('[data-upload-field="tint"]')`)){await evaluate(`[...document.querySelectorAll('[data-upload-event] details')].forEach(e=>e.open=true)`);return;}}throw Error('No actual tint-dependent upload after8 explicit reads');}
  await readTint();row.uploadText=await evaluate(`document.querySelector('[data-player-uploads]').textContent`);assert(row.uploadText.includes('不代表 GPU 传输完成')&&row.uploadText.includes('源快照 Tick'));
  await evaluate(`document.querySelector('[data-player-uploads]').scrollIntoView({block:'start'})`);await screenshot('actual-upload-events');
  const resource='scenes/main.game.json';row.rawSourceHash=hashFile(join(job.root,resource));
  const tintTarget=await evaluate(`(()=>{const button=document.querySelector('[data-upload-field="tint"]');return{field:button.dataset.uploadField,component:button.closest('[data-upload-event]').querySelector('[data-action="locate-upload-component"]').textContent};})()`);row.tintTarget=tintTarget;
  await click('[data-upload-field="tint"]');await wait(`document.querySelector('.document-tab-select[aria-selected="true"]')?.getAttribute('title')===${JSON.stringify(resource)}`);
  await wait(`document.activeElement?.closest('[data-component-field]')?.getAttribute('data-component-field')==='tint'`);
  row.location=await evaluate(`({path:document.querySelector('.document-tab-select[aria-selected="true"]').getAttribute('title'),object:document.querySelector('.selection-summary input')?.value,component:document.activeElement.closest('[data-inspector-component]')?.getAttribute('data-inspector-component'),field:document.activeElement.closest('[data-component-field]')?.getAttribute('data-component-field'),value:document.activeElement.value})`);
  assert.equal(row.location.component,'instance:sprite2d');assert.equal(row.location.field,'tint');assert.equal(row.location.value,'#ffffffff');assert(tintTarget.component.includes('fixture:sprite-0'));assert.equal(row.location.object,'Sprite0');await screenshot('source-inspector-field');
  await click('.document-tab-select[title="studio://game"]');await wait(`!!document.querySelector('[data-player-diagnostic]')`);await idle();assert.equal((await status()).sessionId,row.started.sessionId);await readTint();
  const sourceFile=join(job.root,resource),before=readFileSync(sourceFile);try{writeFileSync(sourceFile,Buffer.concat([before,Buffer.from(' \\n')]));await click('[data-upload-field="tint"]');await idle();row.staleText=await evaluate(`document.querySelector('[role="alert"]')?.textContent`);assert(row.staleText.includes('PLAYER_UPLOAD_SOURCE_STALE'));assert.equal(await evaluate(`document.querySelector('.document-tab-select[aria-selected="true"]').getAttribute('title')`),'studio://game');await screenshot('stale-source-rejected');}finally{writeFileSync(sourceFile,before);}
  await click('[data-action="renderer"]');await idle();assert(await evaluate(`!!document.querySelector('[data-frame-target-resources]')`));
  await click('[data-action="gpu"]');await idle();assert(await evaluate(`!!document.querySelector('[data-gpu-observation]')`));
  await click('[data-action="close"]');await idle();row.stopped=await status();assert(row.stopped.graceful&&!row.stopped.forced&&row.stopped.exitCode===0&&row.stopped.closeWitness.teardownComplete);assert(await evaluate(`document.querySelector('[data-player-uploads]').textContent.includes('已退出会话的记录')`));
'''
Path('scripts/engine/check-r17-upload-source-workbench.mjs').write_text(prefix+body+tail,encoding='utf8',newline='\n')
