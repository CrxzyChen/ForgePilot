import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { readRgbaCapture } from '../../scripts/fixtures/read-rgba-capture.ts';
export async function verifyAlphaUi(
  window: BrowserWindow,
  evidence: string,
  js: BrowserWindow['webContents']['executeJavaScript'],
  wait: (expression: string) => Promise<void>,
) {
  await wait(
    `!!document.querySelector('.tree-row[title="models/mask.model.json"]')`,
  );
  await js(
    `document.querySelector('.tree-row[title="models/mask.model.json"]').click()`,
  );
  await wait(
    "document.querySelector('.model-editor')?.dataset.modelStatus==='ready'",
  );
  await js(`document.querySelector('[aria-label="沿 Z 轴观察"]').click()`);
  await js(
    'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
  );
  const rect = await js(
    "(()=>{const r=document.querySelector('.model-preview-stage canvas').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()",
  );
  const file = join(evidence, 'alpha-editor.png');
  writeFileSync(file, (await window.webContents.capturePage(rect)).toPNG());
  const capture = readRgbaCapture(file);
  let red = 0,
    blue = 0;
  for (let i = 0; i < capture.pixels.length; i += 4) {
    const [r, g, b] = capture.pixels.subarray(i, i + 3);
    if (r > 60 && r > g * 2 && r > b * 2) red++;
    if (b > 60 && b > g * 2 && b > r * 2) blue++;
  }
  assert(red > 500 && blue > 500, JSON.stringify({ red, blue }));
  assert(red / blue > 0.7 && red / blue < 1.4, JSON.stringify({ red, blue }));
  return {
    texturedAlphaViewport: true,
    rearGeometryVisible: true,
    redPixels: red,
    bluePixels: blue,
    visualAcceptance: false,
  };
}
