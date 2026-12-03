import type {ViewportPresentationClock} from './viewport-presentation-scheduler.ts';

/** Internal channel receipt. The channel binds this to an admitted snapshot;
 * no GPU or array-index handle is part of the game/runtime protocol. */
export type ViewportPictureReceipt = {
  serial:number; width:number; height:number; bitmap?:ImageBitmap; reusedPixels:boolean;
};

/** One bitmap and its corresponding overlay are published in one host RAF.
 * A pending receipt owns its bitmap until consumption or cancellation. */
export function createViewportPictureConsumer<T extends ViewportPictureReceipt>(options:{
  canvas:HTMLCanvasElement; clock:Pick<ViewportPresentationClock,'frame'|'cancelFrame'>;
  overlay(receipt:T):void; acknowledge(serial:number):void; failed(error:unknown):void;
}) {
  const context=options.canvas.getContext('bitmaprenderer');
  if(!context)throw Error('VIEWPORT_BITMAP_RENDERER_UNAVAILABLE');
  let pending:T|undefined,frame:number|undefined,serial=0,closed=false,hasPicture=false;
  const dispose=()=>{
    if(closed)return;closed=true;
    if(frame!==undefined)options.clock.cancelFrame(frame);
    frame=undefined;pending?.bitmap?.close();pending=undefined;
  };
  const fail=(error:unknown)=>{if(closed)return;dispose();options.failed(error);};
  return {
    accept(receipt:T){
      try{
        if(closed||pending||!Number.isSafeInteger(receipt.serial)||receipt.serial!==serial+1||
            !Number.isSafeInteger(receipt.width)||!Number.isSafeInteger(receipt.height)||
            receipt.width<1||receipt.height<1||typeof receipt.reusedPixels!=='boolean')throw Error('VIEWPORT_PICTURE_ORDER');
        if(receipt.reusedPixels){
          if(receipt.bitmap||!hasPicture||receipt.width!==options.canvas.width||receipt.height!==options.canvas.height)
            throw Error('VIEWPORT_PICTURE_REUSE');
        }else if(!receipt.bitmap||receipt.bitmap.width!==receipt.width||receipt.bitmap.height!==receipt.height)
          throw Error('VIEWPORT_PICTURE_BITMAP');
        pending=receipt;
        frame=options.clock.frame(()=>{
          frame=undefined;
          if(closed||!pending)return;
          const ready=pending;pending=undefined;
          try{
            // Both operations complete before the browser can compose this RAF.
            options.overlay(ready);
            if(closed){ready.bitmap?.close();return;}
            if(ready.bitmap){
              if(options.canvas.width!==ready.width)options.canvas.width=ready.width;
              if(options.canvas.height!==ready.height)options.canvas.height=ready.height;
              context.transferFromImageBitmap(ready.bitmap);
            }
            serial=ready.serial;hasPicture=true;options.acknowledge(serial);
          }catch(error){if(ready.bitmap?.width)ready.bitmap.close();fail(error);}
        });
      }catch(error){if(receipt.bitmap!==pending?.bitmap)receipt.bitmap?.close();fail(error);throw error;}
    },
    get work(){return{closed,serial,pending:!!pending,queued:frame!==undefined};},
    dispose,
  };
}
