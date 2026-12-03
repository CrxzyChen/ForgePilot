// Test-only observation. Preserve native call arguments/options and return values.
(()=>{
  const glyphs=new WeakMap(), paints=new WeakMap(), live=new Map();
  let serial=0,rasters=0,retired=0,bytes=0,peakEntries=0,peakBytes=0,clears=0;
  const fill=Object.getOwnPropertyDescriptor(OffscreenCanvasRenderingContext2D.prototype,'fillText').value;
  OffscreenCanvasRenderingContext2D.prototype.fillText=function(...args){
    const value=fill.apply(this,args);
    if(this.font.includes('NativeUiPinned_')){
      let id=glyphs.get(this.canvas);
      if(!id){id=++serial;glyphs.set(this.canvas,id);}
      if(!live.has(id)){const size=this.canvas.width*this.canvas.height*4;live.set(id,size);bytes+=size;}
      rasters++;peakEntries=Math.max(peakEntries,live.size);peakBytes=Math.max(peakBytes,bytes);
    }
    return value;
  };
  for(const name of ['width','height']){
    const d=Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype,name);
    Object.defineProperty(OffscreenCanvas.prototype,name,{...d,set(value){
      d.set.call(this,value);const id=glyphs.get(this);
      if(id&&live.has(id)&&(this.width===0||this.height===0)){bytes-=live.get(id);live.delete(id);retired++;}
    }});
  }
  // A transfer moves the observed raster's identity to its independent bitmap.
  // Clearing the scratch canvas must not retire that bitmap or lose its bytes.
  const transfer=Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype,'transferToImageBitmap').value;
  OffscreenCanvas.prototype.transferToImageBitmap=function(...args){
    const bitmap=transfer.apply(this,args),id=glyphs.get(this);
    if(id){glyphs.set(bitmap,id);glyphs.delete(this);}
    return bitmap;
  };
  const close=Object.getOwnPropertyDescriptor(ImageBitmap.prototype,'close').value;
  ImageBitmap.prototype.close=function(...args){
    const value=close.apply(this,args),id=glyphs.get(this);
    if(id&&live.has(id)){bytes-=live.get(id);live.delete(id);retired++;}
    return value;
  };
  const clear=Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'clearRect').value,draw=Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'drawImage').value;
  CanvasRenderingContext2D.prototype.clearRect=function(...args){
    const value=clear.apply(this,args);
    if(this.canvas.classList.contains('native-ui2-pixels')){paints.set(this.canvas,[]);clears++;}
    return value;
  };
  CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
    const value=draw.call(this,source,...args),id=glyphs.get(source);
    if(id&&this.canvas.classList.contains('native-ui2-pixels'))paints.get(this.canvas)?.push(id);
    return value;
  };
  window.glyphObservation=()=>{
    const sources=[...document.querySelectorAll('.native-ui2-pixels')].flatMap(c=>paints.get(c)??[]);
    return{entries:live.size,bytes,rasters,retired,peakEntries,peakBytes,clears,visibleSources:sources.length,retiredVisibleSources:sources.filter(id=>!live.has(id)).length};
  };
})();
