import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

/** Additional cases; the original eight resource assertions remain untouched. */
export async function probeMediaFormats({ specs, js, wait, win, out }) {
  const cases = [];
  for (const spec of specs) {
    try {
      const selector = `.changeset-card[data-change-id="${spec.id}"] button[title="打开 ${spec.path} 的 ChangeSet Diff"]`;
      await wait(`document.querySelector(${JSON.stringify(selector)})`);
      await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await wait(`document.querySelector('.changeset-resource-review header strong')?.textContent===${JSON.stringify(spec.path)}`);
      await wait("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready' || document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='error'");
      const state = await js("document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state");
      assert.equal(state, 'ready', await js("document.querySelector('.changeset-resource-side[data-side=after]')?.textContent"));
      const evidence = await js(`(async()=>{
        const side=document.querySelector('.changeset-resource-side[data-side=after]'), media=side.querySelector('img,audio'), bytes=await window.__resourceUrls.get(media.src).blob.arrayBuffer();
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
        if(media.tagName==='IMG') {
          const canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;
          const context=canvas.getContext('2d');context.drawImage(media,0,0);
          return {hash,size:bytes.byteLength,width:media.naturalWidth,height:media.naturalHeight,pixels:[[10,10],[100,10],[100,80]].map(([x,y])=>Array.from(context.getImageData(x,y,1,1).data))};
        }
        const size=bytes.byteLength, context=new OfflineAudioContext(1,1,16000), decoded=await context.decodeAudioData(bytes), samples=decoded.getChannelData(0);
        const start=Math.floor(decoded.sampleRate*0.2),end=Math.floor(decoded.sampleRate*0.8);
        let squares=0,crossings=0;for(let i=start;i<end;i++){squares+=samples[i]*samples[i];if(i>start&&samples[i-1]<=0&&samples[i]>0)crossings++;}
        return {hash,size,duration:media.duration,decodedDuration:decoded.duration,sampleRate:decoded.sampleRate,channels:decoded.numberOfChannels,middleRms:Math.sqrt(squares/(end-start)),middleSignalHz:crossings*decoded.sampleRate/(end-start),nativeDescription:side.textContent};
      })()`);
      assert.equal(evidence.hash, spec.hash);
      assert.equal(evidence.size, spec.size);
      if (spec.kind === 'image') {
        assert.equal(evidence.width, 128); assert.equal(evidence.height, 96);
        const expected = [[30, 160, 210, 255], [220, 90, 60, 255], [80, 180, 100, 255]];
        evidence.pixels.forEach((pixel, i) => pixel.forEach((value, channel) => assert(Math.abs(value - expected[i][channel]) <= 3, JSON.stringify(evidence.pixels))));
      } else {
        for (const duration of [evidence.duration, evidence.decodedDuration]) assert(duration >= 0.9 && duration <= 1.15, String(duration));
        assert.equal(evidence.channels, 1);
        assert(evidence.middleRms >= 0.19 && evidence.middleRms <= 0.24, String(evidence.middleRms));
        assert(evidence.middleSignalHz >= 435 && evidence.middleSignalHz <= 445, String(evidence.middleSignalHz));
        assert(evidence.nativeDescription.includes(spec.name.endsWith('.mp3') ? 'mp3' : 'vorbis'));
        await js("(()=>{const side=document.querySelector('.changeset-resource-side[data-side=after]');side.querySelector('audio').muted=true;side.querySelector('button[data-action=play]').click();})()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] audio')?.currentTime>0.05");
        assert.equal(await js("document.querySelector('.changeset-resource-side[data-side=after] audio').paused"), false);
        await js("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=play]').click()");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] audio')?.paused");
        await wait("document.querySelector('.changeset-resource-side[data-side=after] button[data-action=play]')?.textContent==='试听'");
        evidence.explicitPlayAndPause = true;
      }
      await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      writeFileSync(out + '/' + spec.name + '.png', (await win.webContents.capturePage()).toPNG());
      const old = await js("(()=>{const media=document.querySelector('.changeset-resource-side[data-side=after] img,audio');window.__formatMedia=media;return media.src;})()");
      await js("document.querySelector('.document-tab.active .document-tab-close').click()");
      await wait(`window.__resourceUrls.get(${JSON.stringify(old)})?.revoked`);
      assert.equal(await js("!window.__formatMedia.getAttribute('src') && (window.__formatMedia.tagName==='IMG' || window.__formatMedia.paused)"), true);
      await js('window.__formatMedia=null');
      evidence.closeReleasesMedia = true;
      cases.push({ id: spec.name, status: 'PASS', details: evidence });
    } catch (error) {
      cases.push({ id: spec.name, status: 'FAIL', error: String(error.stack ?? error) });
    }
  }
  return cases;
}
