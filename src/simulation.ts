import { D, RAD, area, clearance, cylZ, side, tdc, wrap } from './spec'

export type Stroke = 'Power'|'Exhaust'|'Intake'|'Compression'
export interface Cylinder {
  n:number; side:number; z:number; phase:number; x:number; y:number
  pinX:number; pinY:number; rodAngle:number; travel:number; velocity:number
  volume:number; intake:number; exhaust:number; stroke:Stroke
}
export interface State { totalAngle:number; angle:number; cam:number; rpm:number; firing:number; cylinders:Cylinder[] }

// Symmetric fit between the zero-lash endpoints of BMW course Fig. 16.
// A raised cosine closes with zero velocity. No unmeasured lash ramp is asserted.
export function lift(phase:number,intake:boolean){
  const d = phase - (intake ? D.intakeCenter : D.exhaustCenter)
  return Math.abs(d) >= D.duration/2 ? 0 : D.lift*Math.cos(Math.PI*d/D.duration)**2
}
export function cylinder(angle:number,n:number,rpm=0):Cylinder{
  const s=side(n), a=s*D.bank*RAD, phase=wrap(angle-tdc(n)), theta=phase*RAD
  const t=Math.sin(theta), c=Math.cos(theta), q=D.r*t
  const h=Math.sqrt(D.rod**2-q*q), y=D.r*c+h, travel=D.rod+D.r-y
  const pinX=D.r*Math.sin(theta+a), pinY=D.r*Math.cos(theta+a)
  const xw=Math.sin(a)*y, yw=Math.cos(a)*y
  return {n,side:s,z:cylZ(n),phase,x:xw,y:yw,pinX,pinY,rodAngle:Math.atan2(pinX-xw,yw-pinY),travel,
    velocity:-q*(1+D.r*c/h)*rpm*2*Math.PI/60000,volume:clearance+area*travel/1000,
    intake:lift(phase,true),exhaust:lift(phase,false),
    stroke:phase<180?'Power':phase<360?'Exhaust':phase<540?'Intake':'Compression'}
}
export function simulate(totalAngle:number,rpm=0):State{
  const angle=wrap(totalAngle)
  return {totalAngle, angle,cam:angle/2,rpm,firing:D.fire[Math.floor(angle/60)],
    cylinders:Array.from({length:12},(_,i)=>cylinder(angle,i+1,rpm))}
}

// Pose is evaluated against an epoch. Frame rate cannot alter phase.
export class Transport {
  rpm=700
  speed=0.025
  direction=1
  playing=false
  private epoch=0
  private baseline=0
  at(time=performance.now()){
    return this.baseline + (this.playing ? (time-this.epoch)*0.006*this.rpm*this.speed*this.direction : 0)
  }
  seek(angle:number,time=performance.now()){ this.baseline=angle; this.epoch=time }
  change(values:Partial<Pick<Transport,'rpm'|'playing'|'speed'|'direction'>>,time=performance.now()){
    this.seek(this.at(time),time)
    Object.assign(this,values)
  }
  step(delta:number){
    this.change({playing:false})
    this.seek(this.baseline+delta)
  }
  event(dir:number){
    this.change({playing:false})
    this.seek((dir>0?Math.floor(this.baseline/60+1e-10)+1:Math.ceil(this.baseline/60-1e-10)-1)*60)
  }
}
