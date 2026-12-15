// The visible red ribbon and its contact test begin at the same vertex.
export function propTip(origin,angle,r=0) {
  const x=.315*Math.cos(r)-.128*Math.sin(r);
  return [origin[0]+x*Math.cos(angle),origin[1]+.128*Math.cos(r)+.315*Math.sin(r),origin[2]+x*Math.sin(angle)];
}
