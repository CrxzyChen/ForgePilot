import {StudioGlValidationLedger} from './studio-gl-validation-ledger.ts';
type UniformKind = 'uniform1i'|'uniform1f'|'uniform2fv'|'uniform3fv'|'uniform4fv';
/** One main pass owns every tracked write. No cache or GPU object survives it. */
export class StudioMainDrawState {
  private readonly gl:WebGL2RenderingContext;
  private readonly program:WebGLProgram;
  readonly enabled:boolean;
  private readonly uniforms=new Map<WebGLUniformLocation,{kind:UniformKind;values:number[]}>();
  private readonly textures=new Map<number,WebGLTexture>();
  private active:number|undefined;
  private bytes=0;
  private requestedUniforms=0;
  private physicalUniforms=0;
  private reusedUniforms=0;
  private scalarValueReuses=0;
  private requestedTextures=0;
  private physicalTextureBinds=0;
  private physicalActiveTextures=0;
  private reusedTextures=0;
  private errorChecks=0;
  private readonly maximumUnits:number;
  private readonly ledger:StudioGlValidationLedger|undefined;
  constructor(gl:WebGL2RenderingContext,program:WebGLProgram,enabled=true){
    this.gl=gl;this.program=program;this.enabled=enabled;
    this.ledger=enabled?StudioGlValidationLedger.forContext(gl):undefined;
    this.maximumUnits=enabled?gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS):Infinity;
    if(enabled){
      if(gl.getParameter(gl.CURRENT_PROGRAM)!==program||!this.ledger!.programAvailable(program))throw Error('STUDIO_DRAW_STATE_PROGRAM');
      this.checkGl();
    }
  }
  private checkGl(){this.errorChecks++;const error=this.gl.getError();
    if(error!==this.gl.NO_ERROR||this.gl.isContextLost()){
      this.invalidate();throw Error(`STUDIO_DRAW_STATE_GL_ERROR:${error}`);
    }
  }
  invalidate(){this.uniforms.clear();this.bytes=0;this.invalidateTextures();}
  /** Cold upload helpers can change the currently active unit without drawing. */
  invalidateTextures(){this.textures.clear();this.active=undefined;}
  private uniform(kind:UniformKind,location:WebGLUniformLocation|null,input:readonly number[]|number,scalar=false){
    this.requestedUniforms++;
    const previous=this.enabled&&location?this.uniforms.get(location):undefined;
    let scalarAdmission:boolean|undefined;
    // Exact private stored values already passed numeric/type validation. The
    // ledger must still admit the location after any program lifecycle change.
    if(scalar&&previous?.kind===kind&&previous.values.length===1&&Object.is(previous.values[0],input)){
      try{scalarAdmission=this.ledger!.admittedUniform(location!,this.program,kind,1);}
      catch(error){this.invalidate();throw error;}
      if(scalarAdmission){this.reusedUniforms++;this.scalarValueReuses++;return;}
    }
    const values=scalar?[input as number]:input as readonly number[];
    if(!this.enabled){this.submit(kind,location,values);return;}
    const lanes=kind==='uniform2fv'?2:kind==='uniform3fv'?3:kind==='uniform4fv'?4:1;
    if(!values.length||values.length>64||values.length%lanes!==0
      ||(lanes===1&&values.length!==1)||values.some(value=>!Number.isFinite(value))
      ||kind==='uniform1i'&&values.some(value=>!Number.isInteger(value)||value<-2147483648||value>2147483647))
      {this.invalidate();throw Error('STUDIO_DRAW_STATE_UNIFORM_VALUE');}
    let admitted=false;
    try{admitted=scalarAdmission??Boolean(location&&this.ledger!.admittedUniform(location,this.program,kind,values.length));}
    catch(error){this.invalidate();throw error;}
    const row=admitted?previous:undefined;
    if(row?.kind===kind&&row.values.length===values.length
      &&values.every((value,index)=>Object.is(value,row.values[index]))){this.reusedUniforms++;return;}
    try{
      if(!admitted&&location&&this.gl.getParameter(this.gl.CURRENT_PROGRAM)!==this.program)
        throw Error('STUDIO_DRAW_STATE_PROGRAM');
      this.submit(kind,location,values);
      if(!admitted&&location){this.checkGl();this.ledger!.admitUniform(location,this.program,kind,values.length);}
      const previousBytes=previous?(previous.values.length*8+160):0;
      const bytes=values.length*8+160,next=this.bytes-previousBytes+bytes;
      if(location&&(previous||this.uniforms.size<64)&&next+this.textures.size*128<=16*1024){
        this.uniforms.set(location,{kind,values:[...values]});this.bytes=next;
      }else if(location&&previous){this.uniforms.delete(location);this.bytes-=previousBytes;}
    }catch(error){this.invalidate();throw error;}
  }
  private submit(kind:UniformKind,location:WebGLUniformLocation|null,values:readonly number[]){
    const gl=this.gl;
    if(kind==='uniform1i')gl.uniform1i(location,values[0]);
    else if(kind==='uniform1f')gl.uniform1f(location,values[0]);
    else if(kind==='uniform2fv')gl.uniform2fv(location,values);
    else if(kind==='uniform3fv')gl.uniform3fv(location,values);
    else gl.uniform4fv(location,values);
    this.physicalUniforms++;
  }
  i(location:WebGLUniformLocation|null,value:number){this.uniform('uniform1i',location,value,true);}
  f(location:WebGLUniformLocation|null,value:number){this.uniform('uniform1f',location,value,true);}
  v2(location:WebGLUniformLocation|null,value:readonly number[]|Float32Array){this.uniform('uniform2fv',location,Array.isArray(value)?value:Array.from(value));}
  v3(location:WebGLUniformLocation|null,value:readonly number[]|Float32Array){this.uniform('uniform3fv',location,Array.isArray(value)?value:Array.from(value));}
  v4(location:WebGLUniformLocation|null,value:readonly number[]|Float32Array){this.uniform('uniform4fv',location,Array.isArray(value)?value:Array.from(value));}
  texture(unit:number,texture:WebGLTexture){
    this.requestedTextures++;
    const gl=this.gl;
    if(!this.enabled){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);
      this.physicalActiveTextures++;this.physicalTextureBinds++;return;}
    if(!Number.isInteger(unit)||unit<0||unit>=this.maximumUnits||!texture||!this.ledger!.validTexture(texture))
      {this.invalidate();throw Error('STUDIO_DRAW_STATE_TEXTURE');}
    if(this.enabled&&this.textures.get(unit)===texture){this.reusedTextures++;return;}
    try{
      if(!this.enabled||this.active!==unit){gl.activeTexture(gl.TEXTURE0+unit);this.physicalActiveTextures++;}
      gl.bindTexture(gl.TEXTURE_2D,texture);this.physicalTextureBinds++;this.active=unit;
      const previous=this.textures.has(unit);
      if((previous||this.textures.size<8)&&this.bytes+(this.textures.size+(previous?0:1))*128<=16*1024)
        this.textures.set(unit,texture);
      else this.textures.delete(unit);
    }catch(error){this.invalidate();throw error;}
  }
  finish(){
    if(!this.enabled)return;
    if(this.gl.getParameter(this.gl.CURRENT_PROGRAM)!==this.program||!this.ledger!.programAvailable(this.program)){this.invalidate();throw Error('STUDIO_DRAW_STATE_PROGRAM');}
    if(this.active!==0){this.gl.activeTexture(this.gl.TEXTURE0);this.physicalActiveTextures++;this.active=0;}
    this.checkGl();
  }
  report(){const validation=this.ledger?.report();return{requestedUniforms:this.requestedUniforms,physicalUniforms:this.physicalUniforms,
    scalarValueReuses:this.scalarValueReuses,
    reusedUniforms:this.reusedUniforms,requestedTextures:this.requestedTextures,
    physicalTextureBinds:this.physicalTextureBinds,physicalActiveTextures:this.physicalActiveTextures,
    reusedTextures:this.reusedTextures,errorChecks:this.errorChecks,uniformRows:this.uniforms.size,
    textureUnits:this.textures.size,retainedNumericBytesEstimate:this.bytes+this.textures.size*128,
    validationTextureChecks:validation?.textureChecks??0,validationTextureReuses:validation?.textureReuses??0,
    validationSignatureAdmissions:validation?.signatureAdmissions??0,validationSignatureReuses:validation?.signatureReuses??0,
    validationDeletionNotifications:validation?.deletionNotifications??0,validationLinkNotifications:validation?.linkNotifications??0};}
}
