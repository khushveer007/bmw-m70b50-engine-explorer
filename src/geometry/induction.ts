import { BufferGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Path, Shape, Vector3 } from 'three'
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg'
import { FontLoader, type FontData } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json'
import type { Assembly, V, Mat } from '../assembly'
import { D, RAD, cylZ, side } from '../spec'
import { headPort } from './heads'

const tau=Math.PI*2
const yAxis=new Vector3(0,1,0)
const zAxis=new Vector3(0,0,1)
const textFont=new FontLoader().parse(fontJson as FontData)
const world=(p:V,s:number):V=>new Vector3(...p).applyAxisAngle(zAxis,-s*D.bank*RAD).toArray()
const name=(s:number)=>s<0?'1–6':'7–12'

// See BMW M70 course, Figs 4, 36 and 37. The twelve central ducts interleave.
// Centre lines are ordered from head to collector for the common gas simulation.
export function runnerPath(n:number):V[]{
  const s=side(n), port=headPort(n,true), z=port[2], i=(n-1)%6
  const end=(2.5-i)*D.pitch, skew=(i-2.5)*6
  return [world(port,s),world([-s*93,258,z],s),[s*18,292,z],[0,335,z],
    [-s*38,365,z],[-s*84,382,end-s*14],[-s*142,386,end+skew*.6],
    [-s*194,373,end+skew],[-s*232,356,end+skew]]
}
export function exhaustPath(n:number):V[]{
  const s=side(n),port=headPort(n,false),z=port[2]
  return [world(port,s),world([s*88,246,z],s),[s*211,149,z-3],[s*224,132,z-17],[s*230,124,z-40]]
}

function duct(points:V[],outer:number,inner:number,steps=28,flared=0){
  const path=new CatmullRomCurve3(points.map(v=>new Vector3(...v)))
  const frames=path.computeFrenetFrames(steps,false)
  const count=28, pos:number[]=[],idx:number[]=[]
  for(let k=0;k<=steps;k++){
    const t=k/steps, p=path.getPointAt(t)
    const swell=flared*Math.sin(t*Math.PI/2)**3
    for(const radius of [outer+swell,inner+swell*.65]){
      for(let j=0;j<count;j++){
        const alpha=tau*j/count
        const v=p.clone().addScaledVector(frames.normals[k],radius*Math.cos(alpha))
          .addScaledVector(frames.binormals[k],radius*Math.sin(alpha))
        pos.push(...v.toArray())
      }
    }
    for(let j=0;j<count;j++){
      const a=2*k*count+j,b=2*k*count+(j+1)%count
      if(k<steps){
        const c=a+count*2,d=b+count*2
        idx.push(a,b,c,c,b,d,a+count,c+count,b+count,c+count,d+count,b+count)
      }
      if(k===0)idx.push(a,a+count,b,b,a+count,b+count)
      if(k===steps)idx.push(a,b,a+count,b,b+count,a+count)
    }
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals()
  return geo
}

function section(width:number,height:number,r:number){
  const x=width/2,y=height/2,s=new Shape()
  s.moveTo(x-r,y); s.lineTo(-x+r,y); s.quadraticCurveTo(-x,y,-x,y-r)
  s.lineTo(-x,-y+r);s.quadraticCurveTo(-x,-y,-x+r,-y);s.lineTo(x-r,-y);s.quadraticCurveTo(x,-y,x,-y+r)
  s.lineTo(x,y-r);s.quadraticCurveTo(x,y,x-r,y);s.closePath()
  return s
}
function through(s:Shape,u:number,v:number,r:number){
  const h=new Path()
  h.absarc(u,v,r,0,tau,true);s.holes.push(h)
}
function extrude(s:Shape,d:number,b=0){
  return new ExtrudeGeometry(s,{depth:d,steps:1,bevelEnabled:b>0,bevelSize:b,bevelThickness:b,bevelSegments:3,curveSegments:8}).translate(0,0,-d/2)
}
function flange(a:Assembly,n:number,inlet:boolean){
  const bank=side(n),dir=inlet?-bank:bank,sys=inlet?'intake':'exhaust'
  const port=headPort(n,inlet),p=world(port,bank)
  const part=a.part(sys,(inlet?'Intake':'Exhaust')+' flange '+n,inlet?'aluminum':'iron',
    'Locates the manifold neck on the cylinder head and compresses its port seal.',
    [dir*35,inlet?110:18,0],{bank,cylinder:n})
  part.position.fromArray(p);part.rotation.z=-bank*D.bank*RAD
  const shape=section(50,51,11)
  through(shape,0,0,inlet?18:15.5)
  for(const d of [-1,1])through(shape,-d*17.8,d*16.5,3.15)
  a.mesh(part,extrude(shape,6,.7),inlet?'aluminum':'iron',[dir*6.5,0,0],[0,Math.PI/2,0])
  const seal=a.part(sys,'Port gasket '+n,inlet?'rubber':'gasket','Seals the intake or exhaust passage at the head casting.',[dir*11,0,0],{parent:part})
  a.mesh(seal,extrude(shape,2.9),inlet?'rubber':'gasket',[dir*1.7,0,0],[0,Math.PI/2,0])
  for(const d of [-1,1])a.bolt(part,[dir*10.25,16.5*d,17.8*d],4.9,'x',dir)
}

function lettering(a:Assembly,g:Group,s:number,x:number,y:number){
  const text=new TextGeometry('BMW',{font:textFont,size:19,depth:1.8,bevelEnabled:true,bevelThickness:.26,bevelSize:.27,bevelSegments:2,curveSegments:6})
  text.center();text.rotateX(-Math.PI/2);text.rotateY(s*Math.PI/2)
  a.mesh(g,text,'machined',[x,y,0])
}

// On the inner plenum wall, subtract the six runner bores along their local tangents.
function socketedShell(raw:BufferGeometry,bank:number,x:number,y:number){
  const cut=new Evaluator()
  cut.useGroups=false
  cut.attributes=['position','normal']
  let shell=new Brush(raw)
  for(let i=0;i<6;i++){
    const path=runnerPath(i+(bank<0?1:7))
    const end=new Vector3(...path.at(-1)!)
    const axis=end.clone().sub(new Vector3(...path.at(-2)!)).normalize()
    const hole=new Brush(new CylinderGeometry(20.4,20.4,62,32))
    hole.position.copy(end).addScaledVector(axis,-9).sub(new Vector3(x,y,0))
    hole.quaternion.setFromUnitVectors(yAxis,axis)
    hole.updateMatrixWorld(true);shell.updateMatrixWorld(true)
    const next=cut.evaluate(shell,hole,SUBTRACTION)
    for(const tool of [shell,hole]){tool.disposeCacheData();tool.geometry.dispose()}
    shell=next
  }
  return shell.geometry
}
function plenum(a:Assembly,s:number){
  const b=-s, x=s*264, y=344
  const unit=a.part('intake','Intake plenum · '+name(b),'aluminum',
    'Distributes air from one electronic throttle to six long runners that cross the valley to the opposite bank.',
    [s*147,183,0],{bank:b,dimensions:'88 × 80 × 544 mm envelope',status:'Verified crossover layout · estimated casting',
      relation:'Electronic throttle · six runners · cylinders '+name(b)})
  unit.position.set(x,y,0)
  // Hollow plenum with a machined open face and six bored inlet sockets.
  const shell=section(86,78,18)
  const cavity=section(77,69,14)
  shell.holes.push(cavity)
  const body=socketedShell(extrude(shell,537,1),b,x,y)
  a.mesh(unit,body,'aluminum')
  const end=section(85,77,16)
  a.mesh(unit,extrude(end,6,1.4),'aluminum',[0,0,-271])
  const throat=section(86,78,14)
  through(throat,0,0,32)
  a.mesh(unit,extrude(throat,6,1.25),'machined',[0,0,271])
  for(const z of [-264,-250,257,266]){
    const rim=section(88,80,17)
    rim.holes.push(section(81,73,15))
    a.mesh(unit,extrude(rim,2.7,.45),'cast',[0,0,z])
  }
  for(let j=-2;j<=2;j++){
    for(const dir of [-1,1]){
      a.box(unit,'machined',[3.25,3.4,205],[10*j,40,dir*150],1.2)
    }
  }
  for(const dy of [-16,-12,11]){
    a.box(unit,'aluminum',[3.8,3.2,502],[s*43.5,dy,0],1.2)
  }
  for(const z of [-223,0,223]){
    a.box(unit,'cast',[14,23,20],[s*35,-35,z],3)
    a.bolt(unit,[s*41,-40,z],5.3,'x',s)
  }
  lettering(a,unit,s,0,41)
  const cap=a.part('intake','Manifold vacuum takeoff · '+name(b),'brass',
    'Connects the vacuum branch to manifold pressure.',[s*18,17,-43],{parent:unit})
  a.cyl(cap,'brass',8,8,[0,0,-279],'z',6)
  a.ring(cap,'brass',5.5,3.4,16,[0,0,-290],'z',20,.4)
  a.tube(cap,'rubber',[[0,0,-296],[0,-1,-310],[-s*30,-34,-318],[-s*77,-42,-322],[-s*103,-66,-319],[-s*139,-73,-303]],5.5)
  const throttle=a.part('intake','Electronic throttle · '+name(b),'machined',
    'A motor sets butterfly angle for the bank under electronic throttle control.',
    [s*147,172,87],{bank:b,dimensions:'Ø64 mm estimated throat',relation:'Intake plenum and EML actuator'})
  throttle.position.set(x,y,274)
  a.mesh(throttle,extrude(throat,5,.5),'gasket',[0,0,3])
  a.mesh(throttle,extrude(throat,6,.85),'aluminum',[0,0,9])
  a.ring(throttle,'machined',38,32,54,[0,0,39],'z',56,1.6)
  for(const z of [15,25,55,63])a.ring(throttle,'aluminum',39.8,37.2,2.7,[0,0,z],'z',48,.7)
  for(const dx of [-1,1])for(const dy of [-1,1]){
    a.cyl(throttle,'cast',7.1,13,[dx*31,dy*27,17],'z',20)
    a.bolt(throttle,[dx*31,dy*27,23.7],5,'z')
  }
  const flap=a.part('intake','Throttle butterfly · '+name(b),'brass',
    'Varies the air opening. Shown at a fixed illustrative setting without load simulation.',
    [0,0,35],{parent:throttle})
  a.cyl(flap,'brass',31.7,1.4,[0,0,36],'z',48).rotateX(.42)
  a.cyl(flap,'steel',3.8,78,[0,0,36],'x',16)
  const motor=a.part('intake','Throttle actuator · '+name(b),'black','Drives the plate through its reduction housing.',
    [-s*34,8,0],{parent:throttle})
  a.box(motor,'cast',[26,54,56],[-s*43,13,30],7)
  a.cyl(motor,'black',20,65,[-s*84,22,29],'x')
  a.cyl(motor,'dark',19,7,[-s*117,22,29],'x')
  for(const dx of [56,62,108])a.ring(motor,'brushed',21.4,19,3.6,[-s*dx,22,29],'x',32,.55)
  a.box(motor,'plastic',[21,13,19],[-s*120,22,28],2)
  a.tube(motor,'rubber',[[-s*130,22,28],[-s*148,22,28],[-s*168,9,2],[-s*173,-17,-2],[-s*179,-34,-10]],4)
  const elbow=a.part('intake','Air inlet bellows · '+name(b),'rubber',
    'Couples the throttle inlet to the vehicle air-meter duct and accommodates engine movement.',
    [s*80,41,65],{parent:throttle,dimensions:'Ø65 mm nominal modeled opening'})
  const points:V[]=[[0,0,66],[0,0,82],[s*11,-3,109],[s*40,-8,131],[s*66,-11,144]]
  a.mesh(elbow,duct(points,37,32.5,24),'rubber')
  const curve=new CatmullRomCurve3(points.map(p=>new Vector3(...p)))
  for(let i=0;i<12;i++){
    const t=i===0?.045:i===11?.949:(i*.072+.09)
    const steel=i===0||i===11
    const band=a.ring(elbow,steel?'brushed':'rubber',steel?39:40,36,steel?8:5,[0,0,0],'y',34,steel?.55:1.8)
    band.quaternion.setFromUnitVectors(yAxis,curve.getTangentAt(t));band.position.copy(curve.getPointAt(t))
  }
  a.box(elbow,'brushed',[10,8,14],[0,38,72],1)
  a.cyl(elbow,'machined',4.8,15,[0,39,71],'x',12)
}

function trim(a:Assembly){
  const panel=a.part('covers','Central acoustic cover','black',
    'Shields the injection rails and wiring in the valley. Its raised ribs run along the engine axis.',
    [0,290,-7],{dimensions:'198 × 575 mm estimated plan',relation:'Fuel rails · intake manifolds'})
  panel.position.y=6
  const shell=new Shape()
  shell.moveTo(-101,376);shell.lineTo(-98,404)
  shell.quadraticCurveTo(-97,411,-91,414);shell.lineTo(-62,429);shell.quadraticCurveTo(-58,431,-50,431)
  shell.lineTo(50,431);shell.quadraticCurveTo(58,431,62,429);shell.lineTo(91,414)
  shell.quadraticCurveTo(97,411,98,404);shell.lineTo(101,376);shell.lineTo(96,376);shell.lineTo(93,404)
  shell.lineTo(57,426);shell.lineTo(-57,426);shell.lineTo(-93,404);shell.lineTo(-96,376);shell.closePath()
  // The curved skirt is relieved above the twelve pipes.
  const profile=new Shape()
  profile.moveTo(-99,408); profile.lineTo(-91,414);profile.lineTo(-62,429);profile.lineTo(-54,431)
  profile.lineTo(54,431); profile.lineTo(62,429);profile.lineTo(91,414);profile.lineTo(99,408)
  profile.lineTo(95,406);profile.lineTo(54,426);profile.lineTo(-54,426);profile.lineTo(-95,406);profile.closePath()
  a.mesh(panel,extrude(profile,554,1.4),'black')
  for(const d of [-1,1]){
    a.mesh(panel,extrude(shell,16,1.2),'black',[0,0,d*284])
    const face=new Shape()
    face.moveTo(-97,375);face.lineTo(-94,405);face.lineTo(-56,428);face.lineTo(56,428);face.lineTo(94,405);face.lineTo(97,375);face.closePath()
    a.mesh(panel,extrude(face,4,1.2),'black',[0,0,d*291])
    for(let i=-3;i<=3;i++){
      a.box(panel,'machined',[4.25,3.9,239],[i*10,433,d*150],1.25)
    }
    for(const z of [-176,172]){
      const hole=a.group(panel,[79*d,420.7,z],[0,0,-d*.5])
      a.cyl(hole,'rubber',8.3,2,[0,0,0]);a.ring(hole,'dark',9,6,2,[0,1.4,0],'y',24,.42);a.bolt(hole,[0,1,0],3.8)
    }
  }
  const badge=a.part('covers','Engine cover roundel','brushed','Identifies the manufacturer on the center cover.',[0,40,0],{parent:panel,dimensions:'Ø60 mm estimated'})
  a.cyl(badge,'black',30,4.3,[0,433.7,0],'y',60)
  a.ring(badge,'machined',30,28,1.9,[0,436,0],'y',60,.32)
  a.ring(badge,'machined',19,17.8,1.7,[0,436,0],'y',56,.22)
  for(let i=0;i<4;i++){
    a.mesh(badge,new CylinderGeometry(17.8,17.8,1.8,16,1,false,(i+1)*Math.PI/2,Math.PI/2),i%2?'blue':'white',[0,436,0])
  }
  for(const [i,c] of [...'BMW'].entries()){
    const t=(i-1)*.74
    const g=new TextGeometry(c,{font:textFont,size:6.5,depth:.75,curveSegments:4}).center()
    g.rotateX(-Math.PI/2);g.rotateY(-t)
    a.mesh(badge,g,'machined',[23.3*Math.sin(t),436.5,-23.3*Math.cos(t)])
  }
}
function injection(a:Assembly,s:number){
  const rail=a.part('fuel','Fuel rail · '+name(s),'brushed',
    'Supplies the six port injectors on one bank through a common pressure rail.',
    [s*65,136,0],{bank:s,dimensions:'Ø19 × 538 mm estimated',relation:'Pressure regulator and injector inlets'})
  const x=s*66, y=318
  a.ring(rail,'brushed',9.5,6.5,538,[x,y,0],'z',24)
  for(const r of [-1,1]){
    a.cyl(rail,'brass',10.1,9,[x,y,r*269],'z',6)
    a.ring(rail,'steel',6.8,4,10,[x,y,r*278],'z',16)
    a.tube(rail,'rubber',[[x,y,r*281],[x,y-1,r*290],[s*48,y-9,r*293],[s*43,y-23,r*287]],5)
  }
  const valve=a.part('fuel','Pressure regulator · '+name(s),'brushed',
    'Regulates the pressure difference between fuel supply and manifold.',
    [s*6,17,-56],{parent:rail})
  valve.position.x=-s*5
  a.cyl(valve,'steel',17,23,[x,y+3,-237],'y',32,16)
  a.ring(valve,'polished',18,12,4,[x,y+10,-237],'y',32,.7)
  a.cyl(valve,'machined',15,8,[x,y+18,-237],'y',24,8)
  a.ring(valve,'brass',4.5,2.5,8,[x,y+25,-237])
  for(let i=0;i<6;i++){
    const n=(s<0?1:7)+i,z=headPort(n,true)[2]
    const injector=a.part('fuel','Fuel injector '+n,'steel',
      'Meters fuel into the intake port upstream of the inlet valve.',
      [s*30,86,0],{bank:s,cylinder:n,relation:'Fuel rail and intake port '+n})
    const start=new Vector3(s*47,277,z),finish=new Vector3(x,y-6,z)
    const axis=finish.clone().sub(start)
    injector.position.copy(start);injector.quaternion.setFromUnitVectors(yAxis,axis.clone().normalize())
    a.cyl(injector,'brass',4.4,13,[0,6.5,0])
    a.cyl(injector,'polished',7.6,26,[0,20,0])
    a.cyl(injector,'plastic',9.5,13,[0,27,0])
    a.box(injector,'black',[13,11,15],[0,27,10],2)
    for(const h of [5,18,35,39])a.ring(injector,h===5||h===35?'rubber':'brushed',8,4,2.4,[0,h,0],'y',18,.5)
    a.cyl(injector,'steel',6,14,[0,38,0])

  }

}
export function buildInduction(a:Assembly){
  trim(a)
  for(const s of [-1,1]){
    plenum(a,s)
    injection(a,s)
    for(let k=0;k<2;k++){
      const first=(s<0?1:7)+3*k
      const front=exhaustPath(first).at(-1)![2],rear=front-199
      const collector=a.part('exhaust','Exhaust manifold · '+first+'–'+(first+2),'iron',
        'Three runners combine at a common outlet to the front exhaust pipes.',
        [s*154,-24,k?-65:35],{bank:s,relation:'Exhaust valves and downpipe connection',dimensions:'Ø45 mm estimated collector bore'})
      const tube:V[]=[[s*230,124,front+19],[s*230,124,front-40],[s*230,124,rear+25],[s*230,120,rear],[s*230,89,rear-24],[s*230,68,rear-25]]
      a.mesh(collector,duct(tube,26,22.5,28),'iron')
      a.cyl(collector,'iron',26,4,[s*230,124,front+19],'z')
      a.ring(collector,'iron',31,22.5,13,[s*230,74,rear-25],'y',32,2)
      const flange=section(77,58,19)
      through(flange,0,0,22.5)
      for(const dir of [-1,1])through(flange,dir*30,0,4)
      a.mesh(collector,extrude(flange,8,1),'steel',[s*230,65,rear-25],[Math.PI/2,0,0])
      for(const dir of [-1,1])a.bolt(collector,[s*230+dir*30,60,rear-25],5.5,'y',-1)
    }
  }
  for(let n=1;n<=12;n++){
    const s=side(n)
    flange(a,n,true);flange(a,n,false)
    const path=runnerPath(n)
    const part=a.part('intake','Intake runner '+n,'aluminum',
      'The long crossover tract conducts the air charge from the opposite plenum. Its length shapes the pressure waves in the inlet.',
      [-s*114,170,0],{cylinder:n,bank:s,relation:'Cylinder '+n+' · intake port and opposite plenum',dimensions:'Ø36 mm estimated port'})
    a.mesh(part,duct(path,20.6,18,42,4),'aluminum')
    const cuff=a.group(part,world([-s*88,258,path[0][2]],s),[0,0,-s*D.bank*RAD])
    a.ring(cuff,'aluminum',22.2,18,12,[0,0,0],'x',28,.6)
    const ex=a.part('exhaust','Exhaust runner '+n,'iron',
      'Carries the spent charge to the corresponding three-cylinder manifold.',[s*115,-24,0],
      {cylinder:n,bank:s,relation:'Exhaust port '+n,dimensions:'Ø31 mm estimated port'})
    a.mesh(ex,duct(exhaustPath(n),19,15.5,22,1.5),'iron')
  }
}
