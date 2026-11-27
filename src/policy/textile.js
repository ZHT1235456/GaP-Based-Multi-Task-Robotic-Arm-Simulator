// Surface dimensions are in metres. A ridge runs between two pattern points,
// bows sideways by its bend, and tapers to the surrounding material at each end.
export const TEXTILES={
  tshirt:{weave:'jersey',thickness:.00135,flex:1.05,grain:.071,ridges:[
    [-.16,-.16,-.052,.045,.018,.015,.012],[-.14,-.094,-.061,.082,-.013,.009,.006],
    [.15,-.155,.061,-.024,-.017,.013,.010],[-.111,.249,-.045,.093,.011,.015,.009],
    [.094,.249,.026,.112,-.012,.012,.006],[-.264,-.129,-.152,-.156,.012,.011,.007],
  ]},
  shirt:{weave:'poplin',thickness:.00095,flex:.91,grain:.062,ridges:[
    [-.326,-.026,-.142,-.151,.020,.015,.013],[-.308,-.066,-.16,-.171,-.010,.010,.008],
    [.323,-.033,.142,-.154,-.021,.014,.014],[.298,-.075,.159,-.180,.010,.009,.007],
    [-.136,-.114,-.043,.045,.017,.013,.012],[.136,-.106,.031,.018,-.024,.014,.011],
    [-.107,.228,-.037,.057,.013,.017,.009],[.125,.193,.054,.090,-.009,.011,.007],
  ]},
  tank:{weave:'rib',thickness:.00135,flex:1.2,grain:.058,ridges:[
    [-.105,-.112,-.046,.09,.014,.014,.010],[.097,-.143,.037,.015,-.014,.013,.009],
    [-.116,.231,-.041,.089,-.008,.014,.009],[.112,.232,.065,.078,.011,.012,.008],
  ]},
  trousers:{weave:'twill',thickness:.00185,flex:.73,grain:.061,ridges:[
    [-.139,-.16,-.018,-.081,-.012,.013,.012],[.137,-.156,.023,-.083,.015,.012,.011],
    [-.130,.008,-.049,.033,.012,.010,.009],[.050,.075,.133,.050,.014,.013,.010],
    [-.119,.187,-.057,.16,-.007,.012,.009],[.120,.206,.050,.228,.008,.013,.008],
    [-.116,.270,-.057,.247,.010,.012,.006],
  ]},
  skirt:{weave:'poplin',thickness:.00105,flex:1.16,grain:.055,ridges:[
    [-.19,.17,-.068,-.088,.012,.019,.007],[.198,.175,.077,-.085,-.014,.016,.006],
  ]},
}

export function relaxedPoint(p,kind,phase) {
  const {u,v}=p, material=TEXTILES[kind]
  const waviness=Math.sin(27*v+phase+.6*Math.sin(9*u))
  const edge=Math.min(1,Math.abs(u)/.14)
  let y=.0008+material.thickness*.5+.0007*(1+Math.sin(u*28+v*16+phase))
  let strongest=0,sum=0
  for(const [u0,v0,u1,v1,bend,width,height] of material.ridges) {
    const du=u1-u0,dv=v1-v0,length=Math.hypot(du,dv)
    const t=((u-u0)*du+(v-v0)*dv)/(length*length)
    if(t<=0 || t>=1) continue
    const envelope=Math.sin(t*Math.PI)
    const lateral=((u-u0)*dv-(v-v0)*du)/length-(bend+.003*Math.sin(phase+u0*17))*envelope
    const distance=lateral/(width*(.55+.45*envelope))
    const rise=1.25*height*envelope*Math.exp(-distance*distance)
    strongest=Math.max(strongest,rise);sum+=rise
  }
  y+=.84*strongest+.16*sum
  // Bound edges gather slightly between stitches. Multiple narrow ridges give
  // the lower edge a small turn even while the garment is resting on the mat.
  const hem={shirt:.244,tshirt:.252,tank:.232,trousers:.292,skirt:.224}[kind]
  const hemWave=.5+.5*Math.sin(52*u+phase+.6*Math.sin(19*u))
  y+=(kind==='skirt'?.002*hemWave:.0015+.0048*hemWave)*Math.exp(-(((v-hem)/.038)**2))
  if(kind==='skirt') {
    const length=Math.max(0,Math.min(1,(v+.194)/.42))
    const pitch=.027+.033*length
    const wave=(1+Math.cos(2*Math.PI*(u/pitch+.055*Math.sin(11*v+phase))))/2
    y+=(.006+.009*length)*Math.min(1,length*12)*wave**2
  }
  if(kind==='shirt') y+=.0028*Math.exp(-((u/.009)**2))
  if(kind==='trousers') y+=.0036*Math.exp(-(((v+.244)/.021)**2))
  // The laid-out T-shirt's registered cuffs and hem grip retain their recorded poses.
  const anchor=kind==='tshirt'?Math.min(1,Math.hypot(Math.abs(u)-.2595,v+.112)/.048,Math.hypot(u-.018,v-.252)/.055):1
  return {u:u+anchor*.0042*edge*waviness,
    v:v+anchor*.0038*Math.sin(27*u+phase+v*7)*Math.min(1,Math.abs(v)/.16),y}
}
