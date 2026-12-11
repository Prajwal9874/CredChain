// Draws a guilloché rosette whose shape comes from a credential ID, so each credential has its own mark.
// The pattern is decoration only: it proves nothing, and the ID it was drawn from is printed beside it.
const ring=(steps,radius,wave)=>{
  let d='';
  for(let t=0;t<=steps;t++){
    const a=t/steps*Math.PI*2,r=radius+wave(a);
    d+=(t?'L':'M')+(r*Math.cos(a)).toFixed(1)+' '+(r*Math.sin(a)).toFixed(1);
  }
  return d;
};

export function rosette(digest,{lines=36,steps=720,ink='currentColor',weight=.45}={}){
  const n=[...String(digest).replace(/^0x/,'').padEnd(8,'0').slice(0,8)].map(c=>parseInt(c,16)||0);
  const p1=5+n[0]%5,p2=13+n[1]%9,p3=11+n[2]%7,turn=.2+(n[3]+1)/40,tilt=n[4]/16*Math.PI;
  let paths='';
  for(let k=0;k<lines;k++){
    const d=ring(steps,128,a=>11*Math.sin(p1*a+k*turn+tilt)+5*Math.cos(p2*a-k*.21));
    paths+='<path d="'+d+'" stroke-opacity="'+(k%3?.3:.6)+'"/>';
  }
  const inner=Math.max(4,Math.round(lines*.4));
  for(let k=0;k<inner;k++)paths+='<path d="'+ring(Math.round(steps*.67),58,a=>7*Math.sin(p3*a+k*.45+tilt))+'" stroke-opacity=".5"/>';
  return '<svg viewBox="-200 -200 400 400" aria-hidden="true" focusable="false"><g fill="none" stroke="'+ink+'" stroke-width="'+weight+'">'+paths+'</g></svg>';
}
