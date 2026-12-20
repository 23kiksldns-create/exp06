// Vector master shared by the engraved logo, free drops and prize frames.
export function crest(kind){
  const logo=kind==='logo',mega=kind==='mega',bonus=kind==='bonus';
  const ink='#381938',gold='url(#gold)',rose='url(#ruby)';
  const path=(d,c,s=ink,w=3)=>'<path d="'+d+'" fill="'+c+'" stroke="'+s+'" stroke-width="'+w+'" stroke-linejoin="round"/>';
  const group=(t,v)=>'<g transform="'+t+'">'+v+'</g>';
  const mirror=v=>v+group('translate(1000 0) scale(-1 1)',v);
  const grad=(id,colors)=>'<linearGradient id="'+id+'" x1="0" x2=".18" y1="0" y2="1">'+colors.map((c,i)=>'<stop offset="'+i/(colors.length-1)+'" stop-color="'+c+'"/>').join('')+'</linearGradient>';
  const defs=grad('gold',['#fffadd','#eb9d54','#fff1b1','#cd7441','#ffeaa4','#974143'])+
    grad('ruby',['#fff3da','#ff9eb1','#e5457d','#7d1d54'])+grad('ivory',['#fff9ee','#ffeddf','#b7abdb','#786da9'])+
    grad('silk',mega?['#a12668','#6b1f53','#38102d','#260e38']:bonus?['#764987','#392659','#261237','#190d33']:['#7f4467','#522345','#2f1537','#27122e']);
  const gem=path('M0 39 C-22 20 -56 -10 -32 -28 Q-15 -39 0 -19 Q20 -41 37 -23 C54 -4 23 24 0 39Z',rose,gold,7)+
    path('M-28 -18 Q-16 -32 -4 -16 Q-14 -19 -28 -6Z','#fffbe7','none')+path('M31 -16 Q41 -4 3 28 L14 5Z','#fff2c0','none');
  const feather=path('M222 304 Q44 244 9 44 Q52 85 146 117 Q215 139 279 230Z','url(#ivory)',ink,5)+
    Array.from({length:6},(_,i)=>group('translate('+(i*12)+' '+(i*26)+') rotate('+(-6*i)+' 220 157)',path('M228 176 C162 114 60 136 20 69 Q54 190 224 220Z','url(#ivory)','#805875',3)+path('M48 109 Q99 164 200 171','none','#fff7dd',4))).join('');
  const bat=path('M233 300 Q165 189 119 276 Q85 195 24 229 Q90 106 209 77 Q155 195 292 211Z','url(#silk)',gold,7)+
    path('M42 216 Q101 150 181 114 Q115 163 119 261 M183 114 Q160 170 197 221','none','#e99594',5);
  const panel='M500 89 C411 157 331 83 251 169 Q170 151 148 233 Q191 288 134 342 Q174 410 170 458 Q207 506 280 500 C350 558 424 501 500 580 C576 501 650 558 720 500 Q793 506 830 458 Q826 410 866 342 Q809 288 852 233 Q830 151 749 169 C669 83 589 157 500 89Z';
  const frame=path(panel,gold,ink,10)+group('translate(25 17) scale(.95)',path(panel,'url(#silk)',ink,6))+
    group('translate(40 27) scale(.92)',path(panel,'none','#ffda91',3));
  const scroll=path('M198 386 Q195 471 281 465 C338 462 339 523 298 497 Q334 499 311 486 Q180 505 198 386 M197 277 Q198 181 292 193 C329 202 354 149 322 155 Q358 126 349 171 Q345 213 286 208 Q223 202 197 277Z',gold,ink,2);
  const crown=path('M390 141 Q388 83 348 63 Q411 60 430 103 L421 48 L476 96 L500 10 L524 96 L579 48 L570 103 Q589 60 652 63 Q612 83 610 141 Q500 106 390 141Z',gold,ink,6);
  const body=(mega?mirror(bat):bonus?feather+group('translate(1000 0) scale(-1 1)',bat):mirror(feather))+frame+mirror(scroll)+
    (mega?crown:'<ellipse cx="500" cy="50" rx="126" ry="25" fill="none" stroke="#fff1aa" stroke-width="10"/>')+
    group('translate(500 110) scale(1.45)',gem)+group('translate(500 543) scale(.82)',gem)+
    mirror(group('translate(172 343) rotate(-17) scale(.7)',gem)+path('M251 90 L259 116 L282 122 L259 129 L251 154 L244 129 L220 122 L244 116Z','#fff5cd',gold));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600" preserveAspectRatio="none"><defs>'+defs+'</defs>'+body+'</svg>';
}
