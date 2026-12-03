type Kind='uniform1i'|'uniform1f'|'uniform2fv'|'uniform3fv'|'uniform4fv';
type Signature={program:WebGLProgram;epoch:number;kind:Kind;lengths:Set<number>};
type Program={epoch:number;available:boolean};
const ledgers=new WeakMap<WebGL2RenderingContext,StudioGlValidationLedger>();
/** Validated resource definitions only. Actual per-pass GL state is not stored here. */
export class StudioGlValidationLedger {
  private readonly gl:WebGL2RenderingContext;
  private readonly textures=new WeakMap<WebGLTexture,{live:boolean}>();
  private readonly programs=new WeakMap<WebGLProgram,Program>();
  private readonly signatures=new WeakMap<WebGLUniformLocation,Signature>();
  private textureChecks=0;
  private textureReuses=0;
  private signatureAdmissions=0;
  private signatureReuses=0;
  private deletionNotifications=0;
  private linkNotifications=0;
  private constructor(gl:WebGL2RenderingContext){
    this.gl=gl;
    const deleteTexture=gl.deleteTexture.bind(gl),deleteProgram=gl.deleteProgram.bind(gl),linkProgram=gl.linkProgram.bind(gl);
    gl.deleteTexture=texture=>{
      if(texture){const record=this.textures.get(texture);if(record)record.live=false;this.deletionNotifications++;}
      deleteTexture(texture);
    };
    gl.deleteProgram=program=>{
      if(program){const record=this.programs.get(program)??{epoch:0,available:true};
        record.available=false;record.epoch++;this.programs.set(program,record);this.deletionNotifications++;}
      deleteProgram(program);
    };
    gl.linkProgram=program=>{
      const record=this.programs.get(program)??{epoch:0,available:true};
      record.available=false;record.epoch++;this.programs.set(program,record);this.linkNotifications++;
      linkProgram(program);
      record.available=Boolean(gl.getProgramParameter(program,gl.LINK_STATUS));
    };
  }
  static forContext(gl:WebGL2RenderingContext){
    let ledger=ledgers.get(gl);if(!ledger){ledger=new StudioGlValidationLedger(gl);ledgers.set(gl,ledger);}return ledger;
  }
  programAvailable(program:WebGLProgram){return this.programs.get(program)?.available!==false;}
  validTexture(texture:WebGLTexture){
    const record=this.textures.get(texture);
    if(record){this.textureReuses++;return record.live;}
    this.textureChecks++;
    if(!this.gl.isTexture(texture))return false;
    this.textures.set(texture,{live:true});return true;
  }
  admittedUniform(location:WebGLUniformLocation,program:WebGLProgram,kind:Kind,length:number){
    if(!this.programAvailable(program))throw Error('STUDIO_DRAW_STATE_PROGRAM');
    const record=this.signatures.get(location),epoch=this.programs.get(program)?.epoch??0;
    if(!record||record.program!==program||record.epoch!==epoch)return false;
    if(record.kind!==kind)throw Error('STUDIO_DRAW_STATE_UNIFORM_TYPE');
    if(!record.lengths.has(length))return false;
    this.signatureReuses++;return true;
  }
  /** Caller admits only after real current-program and successful GPU error checks. */
  admitUniform(location:WebGLUniformLocation,program:WebGLProgram,kind:Kind,length:number){
    const epoch=this.programs.get(program)?.epoch??0,record=this.signatures.get(location);
    if(record&&record.program===program&&record.epoch===epoch&&record.kind===kind)record.lengths.add(length);
    else this.signatures.set(location,{program,epoch,kind,lengths:new Set([length])});
    this.signatureAdmissions++;
  }
  report(){return{textureChecks:this.textureChecks,textureReuses:this.textureReuses,
    signatureAdmissions:this.signatureAdmissions,signatureReuses:this.signatureReuses,
    deletionNotifications:this.deletionNotifications,linkNotifications:this.linkNotifications};}
}
