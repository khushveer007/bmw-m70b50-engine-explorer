import * as T from 'three'
import { buildModel } from './model'
import { simulate, type State } from './simulation'
import { type Mat, type Part, type System, type V } from './assembly'
import { Combustion } from './combustion'
import { Rig, views, type View } from './camera'
import { Display } from './display'
import { Film, lightStudio, microfinish } from './studio'
import { side,cylZ } from './spec'
export const modes={assembled:'Assembled',running:'Running engine',transparent:'Transparent',cutaway:'Cutaway',exploded:'Exploded',crank:'Crank & pistons',valves:'Valvetrain',single:'Single cylinder',combustion:'Combustion',wire:'Wireframe'} as const
export type Mode=keyof typeof modes
const inners=new Set<System>(['crank','rods','pistons','valves','cams','timing'])
const cylinders=new Set<System>(['valves','pistons','rods','cams'])
const casing=new Set<System>(['block','heads','sump','covers','intake','exhaust','fuel','accessories','cooling','ignition'])
const cutPlane=new T.Plane(new T.Vector3(-1,0,0),0)

export class Engine{
  readonly model=buildModel()
  readonly display:Display
  readonly renderer:T.WebGLRenderer
  readonly rig:Rig
  readonly scene=new T.Scene()
  readonly film=new Film()
  private combustion=new Combustion()
  private studio=lightStudio(this.scene)
  private originals:{mesh:T.Mesh,part:Part,mat:T.MeshStandardMaterial}[]=[]
  private highlighter=new T.MeshStandardMaterial({color:0xffad38,metalness:.57,roughness:.37,emissive:0x391400})
  private shell=new T.MeshBasicMaterial({color:0xb2cadb,transparent:true,opacity:.115,depthWrite:false,blending:T.NormalBlending})
  private line=new T.MeshBasicMaterial({color:0x96a5b4,wireframe:true,depthWrite:false})
  private clip=new Map<T.Material,T.MeshStandardMaterial>()
  private shadow:T.Mesh
  private grid:T.GridHelper
  private explosion?:{from:number,to:number,t:number}
  private low=false
  private software=false
  private distant=false
  private redraw=true
  private lastUpdate=0
  private currentState:State=simulate(0)
  private isolatedIds=new Set<string>()
  private clippedIds=new Set<string>()
  private byId=new Map<string,Part>()
  mode:Mode='assembled'
  cylinder=1
  selected?:Part
  isolated?:Part
  systems=new Set<System>()
  hidden=new Set<string>()
  explode=0
  quality=1
  gridVisible=true
  dirty=true
  width=0
  height=0
  shift=0
  autoOrbit=false
  onSelect:(p?:Part)=>void=()=>{}
  onDraw:()=>void=()=>{}
  constructor(readonly canvas:HTMLCanvasElement){
    const renderer=this.renderer=new T.WebGLRenderer({canvas,alpha:true,premultipliedAlpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true})
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap
    renderer.shadowMap.autoUpdate=false
    renderer.localClippingEnabled=true
    renderer.info.autoReset=false
    const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    this.software=!!ext&&/swiftshader|llvmpipe/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
    this.rig=new Rig(canvas,()=>{this.dirty=true})
    this.model.parts.forEach(p=>this.byId.set(p.id,p))
    for(const m of Object.values(this.model.materials)){
      microfinish(m)
      const section=m.clone();section.clippingPlanes=[cutPlane];section.clipShadows=true;section.side=T.DoubleSide
      microfinish(section); this.clip.set(m,section)
    }
    this.model.root.traverse(o=>{
      if(o instanceof T.Mesh){
        const part=this.model.owner(o)!
        this.originals.push({mesh:o,part,mat:o.material})
        o.castShadow=o.receiveShadow=true
        if(inners.has(part.system)&&!this.exposed(part))o.visible=false
      }
    })
    // Only fixed opaque geometry can share a colour and depth buffer on CPU WebGL.
    // A non-integral reference pose identifies accessory descendants and moving fasteners.
    if(this.software){
      const initial=this.originals.map(({mesh})=>mesh.matrixWorld.clone())
      this.model.update(simulate(87.25))
      this.originals.forEach(({mesh,part},i)=>{
        if(!mesh.matrixWorld.equals(initial[i])||inners.has(part.system)||part.system==='sump'&&/rotor|chain/.test(part.name))mesh.layers.set(1)
      })
      this.model.update(this.currentState)
      this.rig.camera.layers.enable(1)
      this.scene.traverse(o=>{if(o instanceof T.Light)o.layers.enable(1)})
    }
    this.display=new Display(this.model)
    this.scene.add(this.display.root,this.combustion.root)
    const ground=new T.MeshBasicMaterial({transparent:true,depthWrite:false,color:0x000000})
    ground.onBeforeCompile=s=>{s.vertexShader='varying vec2 local;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlocal=uv-.5;')
      s.fragmentShader='varying vec2 local;\n'+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor.a*=.88*exp(-24.*dot(local,local));')}
    this.shadow=new T.Mesh(new T.PlaneGeometry(1330,1520),ground);this.shadow.rotation.x=-Math.PI/2
    this.shadow.position.set(0,-212,10);this.shadow.renderOrder=-6
    this.grid=new T.GridHelper(2800,35,0x9da5ac,0x9da5ac)
    this.grid.position.y=-214
    const gm=this.grid.material as T.LineBasicMaterial
    gm.transparent=true;gm.depthWrite=false;gm.opacity=.087
    gm.onBeforeCompile=s=>{s.vertexShader='varying vec2 gridPos;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngridPos=position.xz;')
      s.fragmentShader='varying vec2 gridPos;\n'+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=1.-smoothstep(210.,1080.,length(gridPos));')}
    this.grid.renderOrder=-7
    this.scene.add(this.shadow,this.grid)
    let down=[0,0], time=0
    canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];time=performance.now()})
    canvas.addEventListener('pointerup',e=>{
      if(e.button||performance.now()-time>700||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return
      const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster()
      ray.layers.enable(1)
      ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),this.rig.camera)
      const hit=this.display.pick(ray,this.mode==='cutaway'?[cutPlane]:[],p=>this.clippedIds.has(p.id))
      this.onSelect(hit)
    })
    this.resize()
    this.refresh()
    this.camera('Perspective',0)
  }
  private exposed(p:Part){return p.system==='crank'&&/plate|gear|pad|flange/i.test(p.name)}
  resize(){
    const {clientWidth:w,clientHeight:h}=this.canvas
    if(!w||!h)return
    this.width=w;this.height=h
    this.shift=w>870?Math.min(46,w*.032):0
    this.rig.resize(w,h,this.shift)
    this.dirty=true
  }
  camera(view:View='Perspective',ms=490){
    this.rig.view=view
    if(this.isolated){this.focus(this.isolated,ms,views[view]);return}
    const perspective=view==='Perspective'
    const dir=new T.Vector3(...views[view])
    let height=perspective?967:945
    let width=perspective?1110:(view==='Front'||view==='Rear')?844:960
    const target=new T.Vector3(0,perspective?78:114,view==='Top'?72:57)
    if(view==='Top')height=1090
    if(this.mode==='exploded'){
      height+=this.explode*640; width+=this.explode*700
      target.y+=this.explode*55
    }
    if(this.mode==='crank'){
      target.set(0,30,0);height=555;width=812
      if(perspective)dir.set(1,.54,.6)
    }
    if(this.mode==='valves'){
      target.set(0,166,27);height=685;width=884
      if(perspective)dir.set(.89,.56,.73)
    }
    if(this.mode==='single'||this.mode==='combustion'){
      const s=side(this.cylinder),gas=this.mode==='combustion'
      target.set(s*(gas?29:83),gas?150:118,cylZ(this.cylinder))
      height=gas?594:497;width=gas?618:340
      if(perspective)dir.set(-s*.38,.165,1)
    }
    if(!perspective){
      if(this.mode==='crank'){height=810;width=875}
      if(this.mode==='valves'){height=860;width=926}
      if(this.mode==='combustion'){height=650;width=670}
    }
    if(this.width<=760&&this.rig.camera.aspect>.95)height*=1.22
    const dist=Math.max(height,width/this.rig.camera.aspect)/2/Math.tan(this.rig.camera.fov*Math.PI/360)
    this.rig.fly(target,dir,dist,ms)
    this.dirty=true
  }
  focus(p:Part,ms=500,view?:V){
    const bounds=new T.Box3().setFromObject(p.object,true)
    const r=bounds.getBoundingSphere(new T.Sphere()).radius
    const dir=view?new T.Vector3(...view):this.rig.camera.position.clone().sub(this.rig.orbit.target)
    this.rig.fly(bounds.getCenter(new T.Vector3()),dir,r*5.65*Math.max(1,1/this.rig.camera.aspect),ms)
    this.dirty=true
  }
  setMode(mode:Mode,snap=false){
    this.mode=mode; this.isolated=undefined; this.selected=undefined
    this.hidden.clear();this.systems.clear()
    const dest=mode==='exploded'?1:0
    const prev=this.explode
    this.explode=dest
    this.camera('Perspective',snap?0:600)
    if(!snap&&prev!==dest&&mode!=='combustion'&&mode!=='single'){
      this.explosion={from:prev,to:dest,t:performance.now()};this.explode=prev
    }else this.explosion=undefined
    this.refresh()
  }
  setDistance(x:number){this.explosion=undefined;this.explode=x;this.dirty=this.redraw=true}
  plane(axis:string,distance:number,flip:boolean){
    const normal=new T.Vector3(+(axis==='X'),+(axis==='Y'),+(axis==='Z')).multiplyScalar(flip?1:-1)
    cutPlane.set(normal,distance*(flip?-1:1))
    this.dirty=this.redraw=true
  }
  private contains(set:Set<string>,p:Part){
    let node:Part|undefined=p
    while(node){
      if(set.has(node.id))return true
      node=node.parentId?this.byId.get(node.parentId):undefined
    }
    return false
  }
  private shown(p:Part){
    const s=p.system,m=this.mode
    if(this.systems.has(s)||this.contains(this.hidden,p))return false
    if(this.isolated)return this.contains(this.isolatedIds,p)
    if(this.selected&&p===this.selected)return true
    if(m==='assembled'||m==='running'){
      if(!this.hidden.size&&!this.systems.size&&!this.explosion){
        if(inners.has(s)&&!this.exposed(p))return false
        if(s==='sump'&&/chain|rotor|pickup|pump|grid|scavenge|oil volume/.test(p.name))return false
      }
    }else if(m==='crank')return s==='crank'||s==='rods'||s==='pistons'
    else if(m==='valves')return s==='valves'||s==='cams'||s==='timing'||/^Spark plug [0-9]/.test(p.name)
    else if(m==='single'||m==='combustion'){
      if(p.name==='Crankpin '+((this.cylinder-1)%6+1))return true
      return p.cylinder===this.cylinder&&(cylinders.has(s)||/^Spark plug [0-9]/.test(p.name)||
        (m==='combustion'&&(p.name.startsWith('Intake runner')||p.name.startsWith('Exhaust runner'))))
    }else if(m==='transparent')return inners.has(s)||['block','heads','covers','sump','intake','accessories'].includes(s)
    else if(m==='wire'&&this.distant)return !inners.has(s)
    return true
  }
  refresh(){
    this.isolatedIds.clear();this.clippedIds.clear()
    if(this.isolated)this.isolatedIds.add(this.isolated.id)
    const visible=new Map<Part,boolean>()
    for(const p of this.model.parts)visible.set(p,this.shown(p))
    const highlight=new Set(this.selected?[this.selected.id]:[])
    for(const {mesh,mat,part:p} of this.originals){
      mesh.visible=!!visible.get(p)&&!(this.distant&&p.detail&&!this.selected&&!this.isolated)
      const clip=this.mode==='cutaway'&&casing.has(p.system)&&!this.isolated
      const ghost=(this.mode==='transparent'&&casing.has(p.system))||(this.mode==='combustion'&&['intake','exhaust'].includes(p.system))
      const lit=this.selected&&this.contains(highlight,p)
      mesh.material=lit?this.highlighter:this.mode==='wire'?this.line:ghost?this.shell:clip?this.clip.get(mat)!:mat
      mesh.castShadow=mesh.receiveShadow=!ghost&&this.mode!=='wire'
      if(clip&&!lit)this.clippedIds.add(p.id)
    }
    this.dirty=this.redraw=true
  }
  get moving(){return !!this.explosion||this.rig.moving||this.autoOrbit||this.rig.dragging}
  draw(s:State,t:number,motion=false,force=false){
    if(this.explosion){
      const {from,to,t:begin}=this.explosion
      const f=T.MathUtils.smootherstep(t,begin,begin+640)
      this.explode=T.MathUtils.lerp(from,to,f)
      if(f===1){this.explosion=undefined;this.refresh()}
      this.redraw=this.dirty=true
    }
    const cameraMoved=this.rig.tick(t)
    if(this.autoOrbit&&!cameraMoved){
      this.rig.orbit.autoRotate=true;this.rig.orbit.autoRotateSpeed=.86
      this.rig.orbit.update((t-this.lastUpdate)/1000)
    }else this.rig.orbit.autoRotate=false
    this.lastUpdate=t
    const dynamic=motion||this.moving
    const low=dynamic&&!force
    const changeLOD=(this.rig.orbit.getDistance()>3150||(dynamic&&this.width<540))&&!this.isolated
    if(changeLOD!==this.distant){this.distant=changeLOD;this.refresh()}
    const moved=s.totalAngle!==this.currentState.totalAngle
    if(!force&&!moved&&!this.dirty&&!cameraMoved&&low===this.low&&!this.autoOrbit)return
    this.currentState=s
    const r=this.renderer
    const ratio=this.quality*(low?Math.min(this.software?.72:1.3,devicePixelRatio):Math.min(2,devicePixelRatio))
    const w=Math.max(2,Math.round(this.width*ratio)),h=Math.max(2,Math.round(this.height*ratio))
    if(this.canvas.width!==w||this.canvas.height!==h)r.setSize(w,h,false)
    this.model.update(s,this.explode)
    this.display.sync()
    this.combustion.update(s,this.mode==='combustion'&&!this.isolated,this.cylinder)
    this.shadow.visible=!this.isolated&&['assembled','running','exploded','cutaway','transparent'].includes(this.mode)&&this.rig.camera.position.y>-150
    this.shadow.position.y=-212-this.explode*180
    this.grid.position.y=this.shadow.position.y-2
    this.grid.visible=this.gridVisible&&this.mode!=='wire'&&!this.isolated&&this.rig.camera.position.y>-180
    r.shadowMap.needsUpdate=this.redraw||this.low!==low||(!low&&moved)||(!this.software&&moved)
    this.film.cacheFixed=low&&this.software&&motion&&!cameraMoved&&!this.moving&&
      !this.isolated&&!this.selected&&!this.hidden.size&&!this.systems.size&&(this.mode==='running'||this.mode==='assembled')
    if(this.redraw||this.dirty||!this.film.cacheFixed)this.film.cacheValid=false
    this.redraw=this.dirty=false
    this.low=low
    this.rig.camera.near=Math.min(55,Math.max(1,this.rig.orbit.getDistance()*.025))
    this.rig.camera.far=this.rig.orbit.getDistance()+2700;this.rig.camera.updateProjectionMatrix()
    r.info.reset()
    this.film.wire=this.mode==='wire'
    this.film.render(r,this.scene,this.rig.camera,this.rig.orbit.getDistance(),!low||(!this.software&&this.width>760))
    this.onDraw()
  }
  dispose(){
    this.display.dispose();this.model.dispose();this.combustion.dispose()
    this.rig.dispose();this.film.dispose()
    this.highlighter.dispose();this.shell.dispose();this.line.dispose();this.clip.forEach(m=>m.dispose())
    this.grid.dispose();this.shadow.geometry.dispose();(this.shadow.material as T.Material).dispose()
    this.studio.environment.dispose();this.studio.main.shadow.dispose();this.renderer.dispose()
  }
}
