// Device port: Rendering already admitted the numeric draw packet.
export class CanvasPort {
  #canvas; #context; #closed=false; #frames=0;
  constructor(canvas,width,height) {
    this.#canvas=canvas;canvas.width=width;canvas.height=height;
    this.#context=canvas.getContext('2d',{alpha:false});if(!this.#context)throw Error('WEB_CANVAS_UNAVAILABLE');
  }
  present(packet) {
    if(this.#closed)throw Error('WEB_CANVAS_CLOSED');
    if(!(packet instanceof Float64Array)||packet.length<4||(packet.length-4)%12||packet.length>4+128*12||!packet.every(Number.isFinite))throw Error('WEB_DRAW_PACKET_INVALID');
    const c=this.#context;c.setTransform(1,0,0,1,0,0);c.fillStyle=`rgba(${packet[0]*255},${packet[1]*255},${packet[2]*255},${packet[3]})`;c.fillRect(0,0,this.#canvas.width,this.#canvas.height);
    for(let i=4;i<packet.length;i+=12){c.setTransform(...packet.subarray(i,i+6));c.fillStyle=`rgba(${packet[i+8]*255},${packet[i+9]*255},${packet[i+10]*255},${packet[i+11]})`;c.fillRect(-packet[i+6]/2,-packet[i+7]/2,packet[i+6],packet[i+7]);}
    this.#frames++;
  }
  observe(){return {backend:'canvas2d',frames:this.#frames,closed:this.#closed,webgpu:'not-selected',webgl:'not-selected'}}
  close(){if(this.#closed)return;this.#closed=true;this.#canvas.width=0;this.#canvas.height=0;this.#context=null;this.#canvas=null;}
}
