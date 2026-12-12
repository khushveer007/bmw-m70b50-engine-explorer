// Reference dimensions in mm. See SPECIFICATIONS.md for sources and fit policy.
export const RAD = Math.PI / 180
export const D = Object.freeze({
  bore:84, stroke:75, r:37.5, rod:135, pitch:91, offset:17, bank:30, deck:206.5,
  crown:34.45, piston:83.976, main:75, pin:45, wrist:22, cam:320, intake:42, exhaust:35,
  lift:10.6, duration:248, compression:8.8, limit:6000, timingZ:315, fire:[1,7,5,11,3,9,6,12,2,8,4,10],
  intakeCenter:464, exhaustCenter:252, advance:8
})
export const side = (n:number) => n<=6 ? -1 : 1
export const throwZ = (i:number) => (2.5-i)*D.pitch
export const cylZ = (n:number) => throwZ((n-1)%6)-side(n)*D.offset/2
export const tdc = (n:number) => D.fire.indexOf(n)*60
export const wrap = (degrees:number,range=720) => degrees - range*Math.floor(degrees/range)
export const area = Math.PI*(D.bore/2)**2
export const swept = area*D.stroke/1000
export const clearance = swept/(D.compression-1)
