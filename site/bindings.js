// The numbered editions stay with their respective rigid bodies. Colours
// are linear albedos. 0 cloth, 1 calfskin, 2 paper jacket.
const editions=[
  [.092,.189,.205,0,'Soundings'],
  [.092,.137,.073,0,'Field Notes'],
  [.084,.124,.069,0,'Field Notes'],
  [.10,.141,.073,0,'Field Notes'],
  [.304,.097,.063,2,'Last Tram Home'],
  [.146,.052,.034,1,'Coastal Atlas'],
  [.359,.229,.109,0,'Wireless'],
  [.20,.068,.071,1,'The Harbour'],
  [.335,.231,.157,2,'City Maps'],
  [.061,.129,.135,0,'Sea Room'],
  [.078,.111,.169,0,'Aerials'],
  [.256,.118,.085,0,'Letters'],
  [.394,.340,.239,2,'Radio Service'],
  [.080,.167,.130,0,'The Orchard'],
  [.103,.074,.065,1,'Tides'],
  [.297,.119,.047,2,'The Lookout'],
  [.068,.111,.139,1,'Photographs'],
  [.191,.075,.060,0,'Scrapbook'],
  [.202,.210,.147,0,'On the Shore'],
  [.258,.206,.143,1,'Our Family']
];
export const bindings=editions.map(([r,g,b,finish],i)=>[r,g,b,finish*20+i]);

// One monochrome atlas. Middle grey leaves the binding untouched. Dark
// printing and light foil share one channel, including the worn corners.
// 20 cells of 192 × 192, each with a 48 px spine and a 144 px cover.
export function makeBindings(gl){
  const sheet=document.createElement('canvas');
  sheet.width=960;sheet.height=768;
  const c=sheet.getContext('2d',{alpha:false});
  let seed=7625;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const mid='#808080',dark='#303030',light='#dedede',foil='#bcbcbc';
  const box=(x,y,w,h,ink)=>{c.fillStyle=ink;c.fillRect(x,y,w,h)};
  const rule=(x,y,w,h,ink)=>{c.strokeStyle=ink;c.strokeRect(x,y,w,h)};
  const type=(word,x,y,size,ink,face='Georgia,serif',width=39)=>{
    c.font='bold '+size+'px '+face;
    c.fillStyle=ink;c.textAlign='center';c.textBaseline='middle';
    c.fillText(word,x,y,width);
  };
  const crest=(x,y,k,ink)=>{
    c.save();c.translate(x,y);c.rotate(Math.PI/4);
    rule(-k,-k,2*k,2*k,ink);box(-k*.36,-k*.36,k*.72,k*.72,ink);
    c.restore();
  };
  box(0,0,sheet.width,sheet.height,mid);
  editions.forEach(([,,,finish,title],i)=>{
    c.save();c.translate(i%5*192,Math.floor(i/5)*192);
    const paper=finish===2,antique=finish===1,series=i>=1&&i<=3;
    const lettering=paper&&i!==4?dark:antique?foil:light;
    // Small-run field guides with numbered pasted labels.
    if(series){
      box(5,35,38,43,foil);rule(7,37,34,39,'#747474');
      type('FIELD',24,47,9,dark);type('NOTES',24,57,9,dark);
      type(['I','II','III'][i-1],24,69,8,dark);
      crest(24,153,4,foil);
    }else if(antique){
      if(i===5||i===7){
        for(const y of [15,19,167])box(2,y,44,1.4,foil);
        box(2,38,44,27,'#525252');
        type(title.toUpperCase(),24,52,10,light);
      }else if(i===16){
        type('ALBUM',24,42,10,foil);crest(24,60,4,foil);
      }else if(i===14)crest(24,33,6,foil);
      else rule(8,20,32,151,'#626262');
    }else if(i===11||i===18||i===6){
      box(5,24,38,i===6?35:23,light);
      type(title,24,36,9,dark);
      if(i===6){
        type('1957',24,50,8,dark);
        box(8,139,32,22,'#686868');
        type('L. 12',24,150,9,light);
      }
    }else if(i===9||i===17){
      // A faded accession sticker, or nothing left on the spine at all.
      if(i===9){box(6,151,36,19,'#aaaaaa');type('64',24,161,9,dark)}
    }else{
      const flip=i===8||i===13;
      if(i===12){box(1,2,46,22,dark);type('V',24,14,13,light)}
      if(i===4)box(2,2,44,36,'#555555');
      c.save();c.translate(24,i===4?99:i===12?91:81);
      c.rotate(flip?-Math.PI/2:Math.PI/2);
      type(title.toUpperCase(),0,0,paper?14:12,lettering,paper?'Arial,sans-serif':'Georgia,serif',111);
      c.restore();
      if(i===0||i===15)crest(24,156,4,lettering);
    }
    // Covers become visible during a fall or on the top of a stack.
    if(antique||series){
      rule(63,12,119,166,antique?foil:'#686868');
      if(antique)rule(66,15,113,160,'#626262');
    }
    if(i===16||i===19){
      rule(83,49,78,87,dark);rule(86,52,72,81,foil);crest(122,91,16,foil);
    }else if(i!==17){
      if(paper)box(51,25,138,39,i===4?'#515151':'#adadad');
      type(title,122,paper?45:61,16,lettering,paper?'Arial,sans-serif':'Georgia,serif',105);
      if(series)type(['I','II','III'][i-1],122,89,15,foil);
      if(!paper)crest(122,137,6,foil);
    }
    // Cloth threads and scuffs are baked once and filtered with the type.
    for(let n=0;n<116;n++){
      const x=2+random()*187;
      const y=random()<.5?3+random()**3*16:189-random()**3*18;
      box(x,y,.6+3*random(),.4+random(),random()>.4?'#ffffff31':'#16161631');
    }
    if(!finish)for(let y=2;y<192;y+=3)box(0,y,192,.65,'#ffffff0d');
    c.restore();
  });
  const atlas=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,atlas);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,gl.RED,gl.UNSIGNED_BYTE,sheet);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  return atlas;
}
