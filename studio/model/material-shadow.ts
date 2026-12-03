/** Shared receiver math; depth texture uses [0,1], independent of view camera. */
export const SHADOW_GLSL = `
uniform bool shadowEnabled;
uniform sampler2D shadowDepth;
uniform mat4 shadowMatrix;
uniform float shadowBias;
float shadowVisibility(vec3 world){
 if(!shadowEnabled)return 1.0;
 vec4 clip=shadowMatrix*vec4(world,1.0);
 vec3 p=clip.xyz/clip.w;p.xy=p.xy*0.5+0.5;
 vec3 dx=dFdx(p),dy=dFdy(p);float determinant=dx.x*dy.y-dx.y*dy.x;
 vec2 gradient=abs(determinant)>0.000000000001?vec2(dx.z*dy.y-dy.z*dx.y,dy.z*dx.x-dx.z*dy.x)/determinant:vec2(0.0);
 if(any(lessThan(p,vec3(0.0)))||any(greaterThan(p,vec3(1.0))))return 1.0;
 vec2 stepSize=1.0/vec2(textureSize(shadowDepth,0));float lit=0.0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  vec2 sampleUv=p.xy+vec2(float(x),float(y))*stepSize;
  if(any(lessThan(sampleUv,vec2(0.0)))||any(greaterThan(sampleUv,vec2(1.0))))lit+=1.0;
  else {
   vec2 texelCenter=(floor(sampleUv/stepSize)+0.5)*stepSize;
   float receiverDepth=p.z+dot(gradient,texelCenter-p.xy);
   lit+=receiverDepth-shadowBias<=texture(shadowDepth,sampleUv).r?1.0:0.0;
  }
 }
 return lit/9.0;
}`;
