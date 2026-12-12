import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Linear studio radiance. Six broad luminous panels and dark flags form reflection lines.
function cyclorama(){
  const w=512,h=256,data=new Uint16Array(w*h*4)
  const panels=[
    [-.48,.81,.56, .86,.36, 5.7,1,.96,.87],
    [.82,.57,-.25, .31,1.12, 4.3,.95,.97,1],
    [-.71,.32,-.69, .67,.17, 9.4,.92,.95,1],
    [.12,.33,.91, .16,.55, 2.7,1,.96,.9],
    [.06,.87,-.32,1.7,.12,5.3,1,1,1],
    [-.97,-.16,.05,.11,.65,3.2,.99,.97,.95],
    [.91,-.16,.4,.22,.16,2.8,.86,.91,1]
  ].map(([x,y,z,w,h,p,r,g,b])=>{
    const n=new T.Vector3(x,y,z).normalize(), u=new T.Vector3().crossVectors(n,new T.Vector3(0,1,0)).normalize()
    return {n,u,v:new T.Vector3().crossVectors(u,n),w,h,p,r,g,b}
  })
  const d=new T.Vector3()
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const a=(i/w-.5)*2*Math.PI,l=(j/h-.5)*Math.PI
    d.set(Math.cos(l)*Math.cos(a),Math.sin(l),Math.cos(l)*Math.sin(a))
    const base=.06+.28*Math.max(0,d.y)+.05*Math.max(0,-d.y)
    let r=base,g=base,b=base*1.06
    for(const f of panels){
      const k=f.n.dot(d)
      if(k<.1)continue
      const dist=Math.max(Math.abs(f.u.dot(d)/k)/f.w,Math.abs(f.v.dot(d)/k)/f.h)
      const e=f.p*(1-T.MathUtils.smoothstep(dist,.89,1.055))
      r+=e*f.r;g+=e*f.g;b+=e*f.b
    }
    const ptr=(j*w+i)*4
    data[ptr]=T.DataUtils.toHalfFloat(r);data[ptr+1]=T.DataUtils.toHalfFloat(g)
    data[ptr+2]=T.DataUtils.toHalfFloat(b);data[ptr+3]=T.DataUtils.toHalfFloat(1)
  }
  const texture=new T.DataTexture(data,w,h,T.RGBAFormat,T.HalfFloatType)
  texture.mapping=T.EquirectangularReflectionMapping
  texture.magFilter=texture.minFilter=T.LinearFilter;texture.needsUpdate=true
  return texture
}

export function microfinish(material:T.MeshStandardMaterial){
  if(!['cast','iron','machined','aluminum','brushed','steel','black','plastic'].includes(material.name))return
  const lathe=['machined','brushed','steel'].includes(material.name)
  const strength=material.name==='cast'||material.name==='iron'?.24:material.name==='aluminum'?.16:.09
  material.customProgramCacheKey=()=>lathe?'lathe':'cast'
  material.onBeforeCompile=shader=>{
    shader.uniforms.speckle={value:strength}
    shader.vertexShader='varying vec3 mach;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmach=position;')
    shader.fragmentShader='varying vec3 mach; uniform float speckle;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec3 p3=fract(floor(mach*2.84)*vec3(.1031,.1030,.0973));
      p3+=dot(p3,p3.yzx+33.33);
      float grain=(fract((p3.x+p3.y)*p3.z)-.5)*speckle;
      ${lathe?'grain+=sin(mach.y*17.0+length(mach.xz)*15.0)*.015;':''}
      diffuseColor.rgb*=1.+grain;
      roughnessFactor=clamp(roughnessFactor+.46*grain,.10,1.);
    `)
  }
}

export function lightStudio(scene:T.Scene){
  const environment=cyclorama()
  scene.environment=environment
  scene.environmentIntensity=.63
  const main=new T.DirectionalLight(0xfff6e9,2.25)
  main.position.set(-350,920,570)
  main.castShadow=true
  main.shadow.mapSize.set(2048,2048)
  Object.assign(main.shadow.camera,{top:690,bottom:-525,left:-680,right:680,near:30,far:2200})
  main.shadow.bias=-.00018;main.shadow.normalBias=.85;main.shadow.radius=2.4
  const edge=new T.DirectionalLight(0xf1f6ff,2.85)
  edge.position.set(550,470,-750)
  const fill=new T.DirectionalLight(0xeff4ff,.53)
  fill.position.set(220,30,470)
  scene.add(main,edge,fill,new T.HemisphereLight(0xf1f5ff,0xbdb0a5,.35))
  return {environment,main}
}

// Screen-space ambient occlusion using random-rotated paired horizon samples.
// The same depth buffer supplies the optional small photographic defocus kernel.
export class Film {
  private target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:new T.DepthTexture(1,1),samples:4})
  private uniforms={
    colour:{value:this.target.texture},depth:{value:this.target.depthTexture},view:{value:new T.Vector2(1,1)},
    nf:{value:new T.Vector2(1,1)},focus:{value:0},lens:{value:0},exposure:{value:1},occlusion:{value:1}
  }
  private shader=new T.ShaderMaterial({uniforms:this.uniforms,depthWrite:false,depthTest:false,
    vertexShader:`varying vec2 p;void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
    uniform sampler2D colour,depth;
    uniform vec2 view,nf;
    uniform float focus,lens,exposure,occlusion;
    varying vec2 p;
    float z(vec2 uv){return nf.x*nf.y/(nf.y-(nf.y-nf.x)*texture2D(depth,uv).x);}
    float atten(float diff,float r){
      return smoothstep(.8,2.4+r*.44,diff)*(1.-smoothstep(15.+r,72.+r,diff));
    }
    void main(){
      vec4 c=texture2D(colour,p);
      if(c.a<.0001){gl_FragColor=vec4(0.);return;}
      float here=z(p);
      if(here<nf.y*.99 && occlusion>0.){
        float noise=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
        vec2 dir=vec2(cos(noise*6.283),sin(noise*6.283));
        float light=0.;
        for(int i=0;i<10;i++){
          float q=(float(i)+noise)/10.;
          float r=1.+q*q*34.;
          vec2 d=dir*r*lens/max(180.,here)/view;
          vec2 pair=here-vec2(z(p+d),z(p-d));
          float a=atten(pair.x,r),b=atten(pair.y,r);
          float fac=smoothstep(-.4,2.+r*.5,pair.x+pair.y);
          light+=max(a,b)*mix(.2,1.,fac)+min(a,b)*.4;
          dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
        }
        c.rgb*=exp(-.132*light);
      }
      if(focus>0.){
        float r=clamp(abs(here-focus)/max(here,1.)-.05,0.,.5)*8.;
        vec2 d=vec2(r,0.);
        vec4 haze=vec4(0.);
        for(int k=0;k<8;k++){haze+=texture2D(colour,p+d/view);d=mat2(.707,.707,-.707,.707)*d;}
        c=mix(c,haze*.125,smoothstep(.15,2.8,r)*.75);
      }
      vec3 v=max(vec3(0.),exposure*c.rgb/max(.001,c.a));
      vec3 film=clamp(v*(2.51*v+.03)/(v*(2.43*v+.59)+.14),0.,1.);
      gl_FragColor=vec4(film,c.a);
      #include <colorspace_fragment>
    }`})
  private quad=new FullScreenQuad(this.shader)
  private depthPass=new T.MeshBasicMaterial({color:0x151b21,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2})
  // Reuse static surfaces on software WebGL only. The depth test still resolves
  // each moving triangle against the static parts from the exact same camera.
  private fixed=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:new T.DepthTexture(1,1)})
  private copy=new T.ShaderMaterial({
    uniforms:{rgba:{value:this.fixed.texture},depth:{value:this.fixed.depthTexture}},
    vertexShader:'varying vec2 p;void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D rgba,depth;varying vec2 p;void main(){gl_FragColor=texture2D(rgba,p);gl_FragDepth=texture2D(depth,p).r;}',
    depthFunc:T.AlwaysDepth,depthWrite:true,depthTest:true
  })
  private passthrough=new FullScreenQuad(this.copy)
  cacheFixed=false
  cacheValid=false
  wire=false
  cinematic=false
  exposure=.54
  render(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,focus:number,high:boolean){
    const u=this.uniforms
    const size=renderer.getDrawingBufferSize(u.view.value)
    const samples=high?Math.min(4,renderer.capabilities.maxSamples):0
    if(this.target.samples!==samples){
      this.target.samples=samples;this.target.dispose()
    }
    if(this.target.width!==size.x||this.target.height!==size.y)this.target.setSize(size.x,size.y)
    u.focus.value=this.cinematic?focus:0;u.exposure.value=this.exposure
    u.nf.value.set(camera.near,camera.far)
    u.lens.value=size.y*.5/Math.tan(camera.fov*Math.PI/360)
    u.occlusion.value=high?1:0
    const mask=camera.layers.mask
    if(this.cacheFixed){
      if(!this.cacheValid||this.fixed.width!==size.x||this.fixed.height!==size.y){
        this.fixed.setSize(size.x,size.y)
        renderer.setRenderTarget(this.fixed)
        camera.layers.set(0)
        renderer.render(scene,camera)
        this.cacheValid=true
      }
      renderer.setRenderTarget(this.target)
      this.passthrough.render(renderer)
      renderer.autoClear=false
      camera.layers.set(1)
    }else renderer.setRenderTarget(this.target)
    if(this.wire){
      scene.overrideMaterial=this.depthPass
      renderer.render(scene,camera)
      scene.overrideMaterial=null
      renderer.autoClear=false
    }
    renderer.render(scene,camera)
    camera.layers.mask=mask
    renderer.autoClear=true
    renderer.setRenderTarget(null);this.quad.render(renderer)
  }
  dispose(){this.fixed.dispose();this.passthrough.dispose();this.copy.dispose();this.depthPass.dispose();this.target.dispose();this.shader.dispose();this.quad.dispose()}
}
