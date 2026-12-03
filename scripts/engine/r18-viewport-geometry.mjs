import assert from 'node:assert/strict';

export const viewportGeometryExpression = `(()=>{
 const viewport=document.querySelector('.game-runtime-editor .engine-viewport');
 const canvas=viewport?.querySelector('.engine-viewport-webgl');
 if(!canvas)return null;
 const rect=canvas.getBoundingClientRect(), gl=canvas.getContext('webgl2');
 // Rounded viewport corners intentionally expose the surrounding surface.
 // Sample edge midpoints; rectangle containment separately rejects clipping.
 const points=[[rect.x+rect.width/2,rect.y+1],[rect.x+rect.width/2,rect.bottom-1],[rect.x+1,rect.y+rect.height/2],[rect.right-1,rect.y+rect.height/2],[rect.x+rect.width/2,rect.y+rect.height/2]];
 return {width:canvas.width,height:canvas.height,rect:rect.toJSON(),dpr:devicePixelRatio,
  drawingBuffer:gl?{width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,lost:gl.isContextLost()}:null,
  client:{width:innerWidth,height:innerHeight},visible:viewport.dataset.viewportVisible==='true',
  tick:Number(canvas.dataset.renderTick),pointsVisible:points.every(([x,y])=>viewport.contains(document.elementFromPoint(x,y))),
  resourceError:document.querySelector('.engine-model-resource-status')?.textContent??null};
})()`;

export function validateViewportGeometry(row, target={width:1280,height:720,devicePixelRatio:1}) {
 assert(row&&row.visible&&row.pointsVisible,'VIEWPORT_NOT_FULLY_VISIBLE');
 assert.equal(row.dpr,target.devicePixelRatio,'ACTUAL_DPR_MISMATCH');
 assert.equal(row.width,target.width,'CANVAS_WIDTH');assert.equal(row.height,target.height,'CANVAS_HEIGHT');
 assert(row.drawingBuffer&&!row.drawingBuffer.lost,'DRAWING_BUFFER_UNAVAILABLE');
 assert.equal(row.drawingBuffer.width,target.width,'DRAWING_BUFFER_WIDTH');
 assert.equal(row.drawingBuffer.height,target.height,'DRAWING_BUFFER_HEIGHT');
 assert.equal(row.rect.width*row.dpr,target.width,'CSS_WIDTH');assert.equal(row.rect.height*row.dpr,target.height,'CSS_HEIGHT');
 assert(row.rect.x>=0&&row.rect.y>=0&&row.rect.right<=row.client.width&&row.rect.bottom<=row.client.height,'VIEWPORT_CLIPPED');
 assert(Number.isSafeInteger(row.tick)&&row.tick>0,'MISSING_COMMITTED_RENDER_TICK');
 assert.equal(row.resourceError,null,'RESOURCE_NOT_READY');
 return {width:row.width,height:row.height,tick:row.tick};
}
