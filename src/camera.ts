import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { V } from './assembly'
export const views={
  Perspective:[.93,.71,1.08],Front:[0,0,1],Rear:[0,0,-1],Left:[1,0,0],Right:[-1,0,0],
  Top:[0,1,.0001],Bottom:[0,-1,.0001]
} satisfies Record<string,V>
export type View=keyof typeof views
const v3=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)

export class Rig {
  readonly camera = new T.PerspectiveCamera(26,1,4,6500)
  readonly orbit:OrbitControls
  private transition?: (t:number)=>boolean
  view:View='Perspective'
  dragging=false
  constructor(canvas:HTMLCanvasElement,notify:()=>void){
    this.orbit=new OrbitControls(this.camera,canvas)
    this.orbit.enableDamping=false; this.orbit.zoomToCursor=true
    this.orbit.minDistance=22; this.orbit.maxDistance=5400
    this.orbit.rotateSpeed=.72; this.orbit.zoomSpeed=.83
    this.orbit.addEventListener('start',()=>{this.cancel();this.dragging=true;notify()})
    this.orbit.addEventListener('end',()=>{this.dragging=false;notify()})
    this.orbit.addEventListener('change',notify)
  }
  resize(w:number,h:number,shift:number){
    this.camera.aspect=w/h
    this.camera.setViewOffset(w,h,-shift,0,w,h)
    this.camera.updateProjectionMatrix()
  }
  zoom(factor:number){
    const {position}=this.camera,origin=this.orbit.target
    this.fly(origin.clone(),position.clone().sub(origin),this.orbit.getDistance()*factor,230)
  }
  fly(target:T.Vector3,direction:T.Vector3,distance:number,ms=490){
    const from=this.orbit.target.clone()
    const offset=this.camera.position.clone().sub(from)
    const start=Math.max(offset.length(),1e-6)
    const dest=Math.min(5400,Math.max(23,distance))
    const dir=direction.clone().normalize()
    const a=new T.Spherical().setFromVector3(offset.normalize())
    const b=new T.Spherical().setFromVector3(dir)
    if(Math.abs(b.theta-a.theta)>Math.PI)a.theta+=Math.sign(b.theta-a.theta)*2*Math.PI
    const begin=performance.now()
    this.transition=(t)=>{
      const f=ms?T.MathUtils.smootherstep(t,begin,begin+ms):1
      this.orbit.target.lerpVectors(from,target,f)
      const r=T.MathUtils.lerp(start,dest,f)
      this.camera.position.setFromSphericalCoords(r,T.MathUtils.lerp(a.phi,b.phi,f),T.MathUtils.lerp(a.theta,b.theta,f)).add(this.orbit.target)
      this.orbit.update()
      return f<1
    }
    this.tick(begin)
  }
  tick(t:number){
    if(!this.transition)return false
    if(!this.transition(t))this.transition=undefined
    return true
  }
  get moving(){return !!this.transition}
  cancel(){this.transition=undefined}
  dispose(){this.orbit.dispose()}
}
