import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
export async function verifyAnimationElbow(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (code: string) => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error(code + ': ' + (await js('document.body.innerText')));
  };
  window.setBounds({ x: 80, y: 80, width: 1440, height: 1000 });
  const path = 'animations/timeline-authored.animation.json';
  const read = () =>
    js(
      `window.aiGameStudio.workspace.readText(${JSON.stringify(path)}).then(r=>{if(!r.ok)throw Error(r.error.message);return r.value.source;})`,
    );
  const before = await read();
  assert.equal(JSON.parse(before).animationId, 'animation:r8-elbow');
  const open = async () => {
    await wait(`!!document.querySelector('.tree-row[title^="${path}"]')`);
    await js(`document.querySelector('.tree-row[title^="${path}"]').click()`);
    await wait(
      `document.querySelector('.animation-timeline-mesh [data-engine-viewport]')?.getAttribute('data-animation-resources-ready')==='1'`,
    );
  };
  const capture = async (name: string) => {
    const rect = await js(
      `(()=>{const c=document.querySelector('.animation-timeline-mesh canvas');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return{x:Math.round(r.x)+4,y:Math.round(r.y)+4,width:Math.floor(r.width)-8,height:Math.floor(r.height)-8};})()`,
    );
    await js(
      'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    const image = await window.webContents.capturePage(rect);
    writeFileSync(join(evidence, name + '.png'), image.toPNG());
    return image.toBitmap();
  };
  const bend = async () => {
    await js(
      `Array.from(document.querySelectorAll('.animation-track button')).find(b=>b.getAttribute('aria-label')==='关键帧 T=0.5 秒').click()`,
    );
    await wait(
      `document.querySelector('.animation-timeline-pose [data-source-tick]')?.getAttribute('data-source-tick')==='30'`,
    );
  };
  await open();
  const straight = await capture('elbow-straight');
  await bend();
  const bent = await capture('elbow-bent');
  assert(!straight.equals(bent), 'Continuous mesh must visibly bend');
  assert.equal(await read(), before);
  const bone = JSON.parse(before).skins[0].bindings[0].boneId;
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重观察骨骼"]');e.value=${JSON.stringify(bone)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  assert(!(await capture('elbow-bent-weights')).equals(bent));
  await js(
    `(()=>{const e=document.querySelector('[aria-label="权重观察骨骼"]');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  assert((await capture('elbow-material-restored')).equals(bent));
  await js(
    `(async()=>{const a=window.aiGameStudio,u=r=>{if(!r.ok)throw Error(r.error.message);return r.value;};const p=u(await a.projects.current());u(await a.projects.close());u(await a.projects.open(p.root));})()`,
  );
  window.webContents.reload();
  await wait(`!!document.querySelector('.ide-workspace')`);
  await open();
  await bend();
  assert((await capture('elbow-reopened')).equals(bent));
  assert.equal(await read(), before);
  writeFileSync(
    join(evidence, 'elbow-observation.json'),
    JSON.stringify(
      {
        status: 'PASS',
        source: JSON.parse(before),
        continuousMesh: true,
        bentWeights: true,
        reopenedPixelsExact: true,
      },
      null,
      2,
    ),
  );
  console.log('[p51-elbow-editor] ' + evidence);
}
