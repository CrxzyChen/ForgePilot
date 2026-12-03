import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationSkeletonEditor(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const capture = async (name: string) => {
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    writeFileSync(
      join(evidence, name + '.png'),
      (await window.webContents.capturePage()).toPNG(),
    );
  };
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    await capture('skeleton-failure');
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  const path = await js(
    `(async()=>{const a=window.aiGameStudio.workspace,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=JSON.parse(u(await a.readText('project.aigame.json')).source),s=JSON.parse(u(await a.readText(p.entry.scene)).source);return s.objects.flatMap(o=>o.components).find(c=>c.data.animation).data.animation.sourcePath;})()`,
  );
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source;})`,
    );
  const click = async (label: string) => {
    const target = `Array.from(document.querySelectorAll('.animation-skeleton-editor button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`;
    await wait(`!!(${target})`);
    await js(`${target}.scrollIntoView({block:'center'});${target}.click()`);
  };
  const open = async () => {
    await wait(`!!document.querySelector('.tree-row[title^="${path}"]')`);
    await js(`document.querySelector('.tree-row[title^="${path}"]').click()`);
    await wait(`!!document.querySelector('.animation-skeleton-details')`);
    await js(`document.querySelector('.animation-skeleton-details').open=true`);
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const before = await read(),
    original = JSON.parse(before);
  await open();
  await click('检查骨骼引用');
  await wait(
    `document.querySelector('.animation-skeleton-editor').textContent.includes('扫描完成')`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="骨骼 translation 0"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await js(
    `(()=>{const e=document.querySelector('[aria-label="重绑 ${original.skins[0].id}"]');e.closest('details').open=true;e.click();})()`,
  );
  await click('添加骨骼');
  await click('预览骨架编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-skeleton-editor button')).find(b=>b.textContent==='确认骨架编辑')`,
  );
  assert.equal(await read(), before);
  await capture('skeleton-preview');
  await click('确认骨架编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-skeleton-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const saved = await read(),
    edited = JSON.parse(saved);
  assert.equal(
    edited.skeletons[0].bones.length,
    original.skeletons[0].bones.length + 1,
  );
  assert.equal(edited.skeletons[0].bones[0].pose.translation[0], 0.2);
  assert.notDeepEqual(edited.skins[0].bindings, original.skins[0].bindings);
  assert.deepEqual(edited.skins[0].vertices, original.skins[0].vertices);
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), saved);
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-skeleton-editor .animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  await click('复制骨架');
  const targetSkeletonId = await js(
    `document.querySelector('[aria-label="编辑骨架"]').value`,
  );
  const targetBones = await js(
    `Array.from(document.querySelector('[aria-label="编辑骨骼"]').options).map(o=>o.value)`,
  );
  const select = async (label: string, value: string) =>
    js(`(()=>{
    const e=Array.from(document.querySelectorAll('.animation-skeleton-editor select')).find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)});
    e.closest('details').open=true;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});
    e.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await select('绑定目标 ' + original.skins[0].id, targetSkeletonId);
  assert(
    await js(
      `Array.from(document.querySelectorAll('.animation-skeleton-editor button')).find(b=>b.textContent==='预览骨架编辑').disabled`,
    ),
  );
  for (const binding of original.skins[0].bindings) {
    const index = original.skeletons[0].bones.findIndex(
      (b: { id: string }) => b.id === binding.boneId,
    );
    await select(
      `骨骼映射 ${original.skins[0].id} ${binding.boneId}`,
      targetBones[index],
    );
  }
  const mappingSelects = await js(
    `Array.from(document.querySelectorAll('.animation-skeleton-mapping select')).filter(s=>s.getAttribute('aria-label').startsWith('骨骼映射')).map(s=>({value:s.value,disabled:Array.from(s.options).filter(o=>o.disabled).length}))`,
  );
  assert(
    mappingSelects.every(
      (s: { disabled: number }) =>
        s.disabled === original.skins[0].bindings.length - 1,
    ),
  );
  await click('预览骨架编辑');
  await click('确认骨架编辑');
  await wait(
    `!!Array.from(document.querySelectorAll('.animation-skeleton-editor button')).find(b=>b.textContent==='预览撤销'&&!b.disabled)`,
  );
  const mappedText = await read(),
    mapped = JSON.parse(mappedText);
  assert.equal(mapped.skins[0].skeletonId, targetSkeletonId);
  assert.deepEqual(mapped.clips, original.clips);
  const mapping = new Map(
    original.skeletons[0].bones.map((b: { id: string }, i: number) => [
      b.id,
      targetBones[i],
    ]),
  );
  assert.deepEqual(
    mapped.skins[0].vertices,
    original.skins[0].vertices.map(
      (v: { influences: { boneId: string; weight: number }[] }) => ({
        ...v,
        influences: v.influences.map((i) => ({
          ...i,
          boneId: mapping.get(i.boneId),
        })),
      }),
    ),
  );
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  assert.equal(await read(), mappedText);
  await js(
    `document.querySelector('.animation-skeleton-mapping').open=true;document.querySelector('.animation-skeleton-mapping').scrollIntoView({block:'center'})`,
  );
  await capture('skeleton-mapping-reopened');
  await click('预览撤销');
  await click('确认历史变更');
  await wait(
    `document.querySelector('.animation-skeleton-editor .animation-history')?.getAttribute('aria-busy')==='false'`,
  );
  assert.equal(await read(), before);
  window.setBounds({ x: 80, y: 80, width: 960, height: 640 });
  window.webContents.setZoomFactor(1.5);
  await js(
    `document.querySelector('.animation-skeleton-editor').scrollIntoView({block:'start'})`,
  );
  await capture('skeleton-reopened-150');
  const geometry = await js(
    `(()=>{const e=document.querySelector('.animation-skeleton-editor');return {width:e.clientWidth,scrollWidth:e.scrollWidth,font:getComputedStyle(e.querySelector('button')).fontSize};})()`,
  );
  assert(geometry.width > 100);
  assert(geometry.scrollWidth <= geometry.width + 2);
  assert(parseFloat(geometry.font) <= 12);
  writeFileSync(
    join(evidence, 'skeleton-editor.json'),
    JSON.stringify(
      {
        status: 'PASS',
        edited,
        mapped,
        mappingSelects,
        savedReopen: true,
        undoExact: true,
        geometry,
      },
      null,
      2,
    ),
  );
  console.log('[p51-skeleton-editor] ' + evidence);
}
