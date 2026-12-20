// Resolution-independent skies for Halo & Mischief. No embedded bitmaps.
export function panorama(night,phone){
  const width=phone?850:1920,height=phone?1624:1080;
  let seed=night?9711:5489;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const fill=(id,colors,radial=false)=>{
    const g=radial?'radialGradient':'linearGradient';
    return '<'+g+' id="'+id+'" '+(radial?'':'x2="0" y2="1"')+'>'+
      colors.map((c,i)=>'<stop offset="'+i/(colors.length-1)+'" stop-color="'+c+'"/>').join('')+'</'+g+'>';
  };
  const arc=(d,c,stroke='none',sw=1)=>'<path d="'+d+'" fill="'+c+'" stroke="'+stroke+'" stroke-width="'+sw+'"/>';
  const group=(x,y,k,body,op=1)=>'<g opacity="'+op+'" transform="translate('+x+' '+y+') scale('+k+')">'+body+'</g>';
  const use=(id,x,y,s=1)=>'<use href="#'+id+'" transform="translate('+x+' '+y+') scale('+s+')"/>';
  let defs=fill('sky',night?['#160e31','#312654','#634579','#c57187','#682c60']:['#9bceed','#f7e3ed','#fff0cd','#ffd2d4','#9891ce'])+
    fill('stone',night?['#995873','#4c3357','#201a3b']:['#fff4cf','#ffe4d7','#ad90bd'])+
    fill('tiles',night?['#fbaf73','#a14e61','#49304b']:['#fffac8','#ffc561','#e2947b'])+
    fill('glass',night?['#fff9c6','#fe978d','#bb5685','#673c71']:['#caeaff','#967acb','#71628d'])+
    fill('cloud',night?['#db8da0','#825586','#433b69','#271d45']:['#fffde3','#ffe3e0','#bcd8ec','#bdabd9'])+
    fill('haze',night?['#e29da9','#805886','#413160']:['#ffffff','#fff6da','#ffc9dd'],true);
  const ink=night?'#231732':'#9d7493',rim=night?'#e79c76':'#fff9d8';
  const loop=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const cloud='M-275 86Q-266 19 -206 42Q-195 -22 -121 -10C-99 -90 19 -108 57 -53Q142 -94 157 -22Q219 -40 231 17Q266 13 287 79Q274 123 180 119Q127 164 61 131Q-30 184 -100 127Q-160 145 -185 109Q-267 124 -275 86Z';
  defs+='<g id="bank">'+arc(cloud,'url(#cloud)',ink,1.3)+
    arc('M-246 58Q-215 41 -196 53Q-185 -6 -115 2Q-52 -108 54 -38Q108 -68 136 -39Q114 -83 57 -53C19 -108 -99 -90 -121 -10Q-195 -22 -206 42Z',rim)+
    arc('M-181 66Q-144 27 -110 39Q-26 -45 39 22Q99 2 110 44Q176 8 226 66Q142 37 108 70Q70 21 29 42Q-31 -22 -103 58Z',night?'#ffbfac33':'#ffffff77')+'</g>';
  defs+='<g id="window">'+arc('M-14 40V-11Q-14 -31 0 -49Q14 -31 14 -11V40Z','url(#glass)',ink,4)+
    arc('M0 39V-46M-13 9H13M-13 -2L0 22L13 -2L0 -29Z','none',ink,2)+'</g>';
  defs+='<g id="tower">'+arc('M-60 230V-27H60V230Z','url(#stone)',ink,4)+
    arc(night?'M-72 -28Q-20 -123 0 -246Q20 -123 72 -28Z':'M-72 -28Q-71 -74 -33 -99Q-6 -116 0 -142Q6 -116 33 -99Q71 -74 72 -28Z','url(#tiles)',ink,4)+
    arc('M-67 -29H67V-17H-67ZM-65 82H65V91H-65Z',rim,ink,3)+
    loop(3,i=>use('window',i*35-35,40,.75))+
    loop(2,i=>use('window',i*48-24,165,1.25))+
    arc('M-51 -12V230M51 -12V230','none',rim,3)+'</g>';
  defs+='<g id="clock"><circle r="50" fill="#292043" stroke="#fab682" stroke-width="4"/><circle r="39" fill="none" stroke="#d89577" stroke-width="1"/>'+
    loop(12,i=>'<path transform="rotate('+30*i+')" d="M0 -46L3 -37L0 -33L-3 -37Z" fill="#ffc985"/>')+
    arc('M-20 -22L0 0L34 -9','none','#ffeca2',4)+'</g>';
  const stars=loop(night?470:98,()=>{
    const k=rand();return group(Math.floor(rand()*width),Math.floor(rand()*height*.9),(.05+k*k*k*.76).toFixed(2),arc('M-1 -1L0 -11L1 -1L7 0L1 1L0 11L-1 1L-7 0Z','#fffbe1'),(.35+rand()*.65).toFixed(2));
  });
  const scene='<rect width="100%" height="100%" fill="url(#sky)"/><ellipse cx="'+width*.48+'" cy="'+height*.51+'" rx="'+width*.88+'" ry="'+height*.81+'" fill="url(#haze)" opacity=".34"/>'+stars;
  const crescent=group(width*.72,154,phone?.75:1,arc('M33 -87A92 92 0 1 0 79 48A78 78 0 0 1 33 -87','#fff4c2'));
  const temple=(x,y,k)=>group(x,y,k,use('tower',-110,96,.68)+use('tower',97,62,.76)+use('tower',0,0)+
    (night?use('clock',0,39,.84):'')+use('bank',0,259,1.04));
  const banks=loop(4,j=>loop(Math.ceil(width/334)+2,i=>{
    const x=i*368-84+Math.floor(rand()*60);
    const y=height*.85+j*94-((x-width/2)/(width/2))**2*height*.27+Math.floor(rand()*58);
    return use('bank',x,Math.round(y),(1.2+rand()*.48).toFixed(2));
  }));
  const dusk=night?crescent+temple(63,height*.39,1.26)+temple(width-169,height*.42,1.25):temple(127,height*.52,.79)+temple(width-202,height*.5,1.06);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><defs>'+defs+'</defs>'+scene+dusk+banks+'</svg>';
}
