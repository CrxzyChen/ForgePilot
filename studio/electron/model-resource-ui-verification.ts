import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

export async function verifyModelResourceUi(
  window: BrowserWindow,
  evidence: string,
) {
  const js = (code: string) => window.webContents.executeJavaScript(code);
  const wait = async (expression: string) => {
    const deadline = Date.now() + 15000;
    while (!(await js(expression))) {
      assert(Date.now() < deadline, expression);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  await js(`document.querySelector('[aria-label="模型资源发布"]').click()`);
  await wait(`!!document.querySelector('.model-resource-dialog[open]')`);
  await js(`document.querySelector('[aria-label="检查模型资源"]').click()`);
  await wait(
    `document.querySelector('[data-model-resource-status]')?.dataset.modelResourceStatus==='unpublished'`,
  );
  await js(`document.querySelector('[aria-label="预览模型发布"]').click()`);
  await wait(`!!document.querySelector('[aria-label="确认发布模型资源"]')`);
  const geometry = await js(`(() => {
    const d=document.querySelector('.model-resource-dialog'), b=d.getBoundingClientRect();
    const button=d.querySelector('[aria-label="确认发布模型资源"]'); const s=getComputedStyle(button);
    return {font:parseFloat(s.fontSize),appearance:s.appearance,buttonHeight:button.getBoundingClientRect().height,overflow:d.scrollWidth>d.clientWidth+1,visible:b.top>=0&&b.bottom<=innerHeight,files:d.querySelectorAll('[data-resource-file]').length};
  })()`);
  assert.equal(geometry.font, 10);
  assert.equal(geometry.appearance, 'none');
  assert(geometry.buttonHeight >= 28);
  assert.equal(geometry.overflow, false);
  assert.equal(geometry.visible, true);
  assert(geometry.files >= 4);
  writeFileSync(
    join(evidence, 'model-resource-preview.png'),
    (await window.webContents.capturePage()).toPNG(),
  );
  await js(`document.querySelector('[aria-label="确认发布模型资源"]').click()`);
  await wait(
    `document.querySelector('[data-model-resource-status]')?.dataset.modelResourceStatus==='ready'`,
  );
  await js(`document.querySelector('[aria-label="撤销本次模型发布"]').click()`);
  await wait(
    `document.querySelector('[data-model-resource-status]')?.dataset.modelResourceStatus==='unpublished'`,
  );
  await js(`document.querySelector('[aria-label="关闭模型资源发布"]').click()`);
  await wait(`!document.querySelector('.model-resource-dialog')`);
  return { geometry, previewBeforeApply: true, appliedAndRolledBack: true };
}
