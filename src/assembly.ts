import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { createMaterials, type Mat } from './materials'
import type { State } from './simulation'
export type {Mat}
export type V = [number,number,number]
export type System = 'block'|'sump'|'crank'|'pistons'|'rods'|'heads'|'valves'|'cams'|'covers'|'timing'|'intake'|'fuel'|'exhaust'|'accessories'|'ignition'|'cooling'
type Axis='x'|'y'|'z'
interface Options {cylinder?:number;bank?:number;dimensions?:string;status?:string;relation?:string;parent?:T.Object3D;detail?:boolean}
export interface Part extends Omit<Options,'parent'> {id:string;name:string;system:System;object:T.Group;material:Mat;purpose:string;status:string;parentId?:string}
const normal:Record<Axis,V>={x:[0,0,-Math.PI/2],y:[0,0,0],z:[Math.PI/2,0,0]}
export class Assembly {
  root=new T.Group()
  parts:Part[]=[]
  materials=createMaterials()
  private motions:((s:State)=>void)[]=[]
  private offsets:[T.Group,V][]=[]
  private library = new Map<string,T.BufferGeometry>()
  private previous = -1
  private geometry(key:string,build:()=>T.BufferGeometry){
    let g=this.library.get(key)
    if(!g){g=build();this.library.set(key,g)}
    return g
  }
  drive(fn:(s:State)=>void){this.motions.push(fn)}
  update(s:State,explosion=0){
    for(const f of this.motions) f(s)
    if(explosion!==this.previous){
      for(const [group,v] of this.offsets) group.position.fromArray(v).multiplyScalar(explosion)
      this.previous=explosion
    }
    this.root.updateMatrixWorld(true)
  }
  owner(o:T.Object3D|null):Part|undefined{
    while(o){ if(o.userData.partIndex!=null) return this.parts[o.userData.partIndex]; o=o.parent }
  }
  part(system:System,name:string,material:Mat,purpose:string,explode:V,options:Options={}){
    const {parent=this.root,...data}=options, p=this.owner(parent)
    const frame=this.group(parent)
    this.offsets.push([frame,explode])
    const object=this.group(frame)
    object.name=name
    const id='M70-'+String(this.parts.length+1).padStart(4,'0')
    object.userData={partIndex:this.parts.length,id}
    this.parts.push({id,system,name,material,purpose,object,status:'Estimated',cylinder:p?.cylinder,bank:p?.bank,parentId:p?.id,...data})
    return object
  }
  group(parent:T.Object3D,pos:V=[0,0,0],rot:V=[0,0,0]){
    const group=new T.Group()
    group.position.fromArray(pos);group.rotation.set(...rot)
    parent.add(group)
    return group
  }
  mesh(parent:T.Object3D,geo:T.BufferGeometry,mat:Mat,pos:V=[0,0,0],rot:V=[0,0,0]){
    const m=new T.Mesh(geo,this.materials[mat])
    m.position.fromArray(pos);m.rotation.set(...rot)
    parent.add(m)
    return m
  }
  box(parent:T.Object3D,mat:Mat,size:V,pos:V,bevel=0,rot:V=[0,0,0]){
    return this.mesh(parent,this.geometry('b'+[...size,bevel],()=>bevel>0?
      new RoundedBoxGeometry(...size,bevel>=4?2:1,bevel):new T.BoxGeometry(...size)),mat,pos,rot)
  }
  cyl(parent:T.Object3D,mat:Mat,r:number,h:number,pos:V,axis:Axis='y',segments=32,topRadius=r){
    return this.mesh(parent,this.geometry('c'+[r,h,segments,topRadius],()=>new T.CylinderGeometry(topRadius,r,h,segments)),mat,pos,normal[axis])
  }
  ring(parent:T.Object3D,mat:Mat,outer:number,inner:number,h:number,pos:V,axis:Axis='y',segments=40,bevel=0){
    const geometry=this.geometry('r'+[outer,inner,h,segments,bevel],()=>{
      const t=h/2,b=Math.min(bevel,(outer-inner)*0.48,t*0.96)
      const path=b?[[inner,-t+b],[inner+b,-t],[outer-b,-t],[outer,-t+b],[outer,t-b],[outer-b,t],[inner+b,t],[inner,t-b],[inner,-t+b],[inner+b,-t]]:
        [[inner,-t],[outer,-t],[outer,t],[inner,t],[inner,-t]]
      // Split radial faces when no bevel is requested to retain hard machining edges.
      if(!b){
        const shape=new T.Shape()
        shape.absarc(0,0,outer,0,Math.PI*2,false)
        const hole=new T.Path()
        hole.absarc(0,0,inner,0,Math.PI*2,true)
        shape.holes.push(hole)
        const pts=[],idx=[],nm=[]
        for(let k=0;k<4;k++){
          const [r0,y0]=path[k],[r1,y1]=path[k+1]
          const start=pts.length/3
          for(let i=0;i<=segments;i++){
            const a=i*Math.PI*2/segments, x=Math.sin(a),z=Math.cos(a)
            pts.push(x*r0,y0,z*r0,x*r1,y1,z*r1)
            const n=Math.sign(y1-y0),ny=Math.sign(r0-r1)
            for(let j=0;j<2;j++)nm.push(n*x,ny,n*z)
            const o=start+2*i
            if(i<segments)idx.push(o,o+2,o+1,o+1,o+2,o+3)
          }
        }
        const g=new T.BufferGeometry()
        g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
        g.setAttribute('normal',new T.Float32BufferAttribute(nm,3));g.setIndex(idx)
        return g
      }
      return new T.LatheGeometry(path.slice(0,-1).map(([r,y])=>new T.Vector2(r,y)),segments)
    })
    return this.mesh(parent,geometry,mat,pos,normal[axis])
  }
  torus(parent:T.Object3D,mat:Mat,r:number,tubeRadius:number,pos:V,axis:Axis='y',segments=36){
    return this.mesh(parent,this.geometry('t'+[r,tubeRadius,segments],()=>new T.TorusGeometry(r,tubeRadius,8,segments)),
      mat,pos,axis==='y'?[Math.PI/2,0,0]:axis==='x'?[0,Math.PI/2,0]:[0,0,0])
  }
  tube(parent:T.Object3D,mat:Mat,points:V[],r:number,segments=24,sides=10){
    const curve=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)))
    return this.mesh(parent,new T.TubeGeometry(curve,segments,r,sides,false),mat)
  }
  bolt(parent:T.Object3D,pos:V,r=5,axis:Axis='y',dir=1){
    const p=this.owner(parent), v:V=[0,0,0];v['xyz'.indexOf(axis)]=dir*27
    const g=this.part(p?.system??'block','Hex fastener','steel','Clamps the mating faces and distributes load through the washer.',v,
      {parent,detail:true,dimensions:'Head Ø '+(r*2).toFixed(1)+' mm across corners',relation:p?.name})
    g.position.fromArray(pos);g.rotation.set(...normal[axis]);if(dir<0)g.rotateX(Math.PI)
    this.cyl(g,'steel',1.16*r,.22*r,[0,.11*r,0],'y',16)
    this.cyl(g,'machined',r,.8*r,[0,.6*r,0],'y',6)
    this.cyl(g,'brushed',r,.12*r,[0,1.06*r,0],'y',6,.78*r)
    return g
  }
  dispose(){
    const geos=new Set<T.BufferGeometry>()
    this.root.traverse(m=>{if(m instanceof T.Mesh)geos.add(m.geometry)})
    geos.forEach(g=>g.dispose());Object.values(this.materials).forEach(m=>m.dispose())
    this.library.clear(); this.motions=[]; this.offsets=[]; this.parts=[];this.root.clear()
  }
}
