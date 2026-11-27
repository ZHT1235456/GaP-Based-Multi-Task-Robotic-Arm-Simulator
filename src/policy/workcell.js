import { TYPES, expandedStock, outlineOf, shuffle } from './catalog.js'
export { TYPES } from './catalog.js'
export const BENCH={width:2.06,depth:1.30}

export const BINS = {
  A: { x: 0.405, z: -0.194 },
  B: { x: 0.405, z: 0.160 },
  C: { x: 0.762, z: -0.194 },
  D: { x: 0.762, z: 0.160 },
  E: { x: 0.405, z: -0.49 },
  F: { x: 0.762, z: -0.49 },
}
export const BIN = { width: 0.29, depth: 0.255, wall: 0.009, floor: 0.014 }
export const BASE = { x: -0.40, y: 0.18, z: -0.23 }
export const LINK = { upper: 0.67, fore: 0.73, tool: 0.145 }
export const OPEN = 0.108
export const HOME = { x: 0.075, y: 0.235, z: 0.004, yaw: -0.17, gap: OPEN }
export const clearance = 0.185
const slots = [[-0.068, -0.048], [0.067, -0.047], [-0.002, 0.061]]

export function createSeed() {
  return 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 999999
}

export function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let bits = Math.imul(state ^ state >>> 15, 1 | state)
    bits = bits + Math.imul(bits ^ bits >>> 7, 61 | bits) ^ bits
    return ((bits ^ bits >>> 14) >>> 0) / 4294967296
  }
}

export function makeLayout(seed,basis='classic') {
  const random = seededRandom(seed)
  if(basis==='shape'||basis==='color') {
    const stock=expandedStock(seededRandom(seed^0x61b1c8))
    const spots=[]
    for(const x of [-.88,-.68,-.47,-.26,-.06,.145]) for(const z of [-.48,-.27,-.06,.15,.36,.53]) {
      if(Math.hypot(x-BASE.x,z-BASE.z)>.25) spots.push([x,z])
    }
    shuffle(spots,random)
    return stock.map((part,i)=>({...part,x:spots[i][0]+(random()-.5)*.046,z:spots[i][1]+(random()-.5)*.046,
      y:TYPES[part.type].height/2,yaw:(random()-.5)*Math.PI,sorted:false}))
  }
  const anchors = []
  for (const x of [-0.45, -0.25, -0.05, 0.13]) {
    for (const z of [-0.18, 0.025, 0.235]) {
      if (Math.hypot(x - BASE.x, z - BASE.z) > 0.245) anchors.push([x, z])
    }
  }
  for (let i = anchors.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[anchors[i], anchors[j]] = [anchors[j], anchors[i]]
  }
  return anchors.slice(0, 6).map(([cx, cz], i) => {
    const type = i % 2 === 0 ? 'flange' : 'block'
    return {
      id: (type === 'flange' ? 'F' : 'B') + '-' + String(1 + Math.floor(i / 2)).padStart(2, '0'),
      type,color:type==='flange'?'orange':'green', x: cx + (random() - 0.5) * 0.065, z: cz + (random() - 0.5) * 0.065,
      y: TYPES[type].height / 2, yaw: (random() - 0.5) * Math.PI, sorted: false,
    }
  })
}

export function destination(part, parts, binId = TYPES[part.type].bin) {
  const bin = BINS[binId]
  const slot=slots[parts.filter(p => p.sorted && (p.placedBin ?? TYPES[p.type].bin) === binId).length]
  if (!slot || !bin) throw Error('目标料盒不存在或没有空料位')
  const [dx, dz] = slot
  return { x: bin.x + dx, y: BIN.floor + TYPES[part.type].height / 2, z: bin.z + dz, yaw: 0 }
}

export function fitsBin(part, parts, binId = TYPES[part.type].bin) {
  const { width, depth, height } = TYPES[part.type]
  const bin = BINS[binId]
  const cos = Math.abs(Math.cos(part.yaw)), sin = Math.abs(Math.sin(part.yaw))
  let halfX = TYPES[part.type].round ? width / 2 : (width * cos + depth * sin) / 2
  let halfZ = TYPES[part.type].round ? depth / 2 : (width * sin + depth * cos) / 2
  if(part.type==='nut'||part.type==='triangle') {
    const c=Math.cos(part.yaw),s=Math.sin(part.yaw), outline=outlineOf(part.type).outer
    halfX=Math.max(...outline.map(([x,y])=>Math.abs(x*c-y*s)))
    halfZ=Math.max(...outline.map(([x,y])=>Math.abs(x*s+y*c)))
  }
  return Math.abs(part.x - bin.x) + halfX <= BIN.width / 2 - BIN.wall
    && Math.abs(part.z - bin.z) + halfZ <= BIN.depth / 2 - BIN.wall
    && Math.abs(part.y - (BIN.floor + height / 2)) < 0.004
    && !parts.some(p => p !== part && p.sorted && Math.hypot(p.x - part.x, p.z - part.z) < 0.09)
}

export function isReachable(pose) {
  const d = Math.hypot(pose.x - BASE.x, pose.z - BASE.z, pose.y + LINK.tool - BASE.y)
  return d < LINK.upper + LINK.fore - 0.001 && d > Math.abs(LINK.upper - LINK.fore) + 0.001
}

export function measure(part, closeUp, sensor) {
  const grid = closeUp ? 0.003 : (sensor?.xyGrid ?? 0.020)
  const angle = closeUp ? Math.PI / 90 : (sensor?.yawGrid ?? Math.PI / 4)
  return {
    x: Math.round(part.x / grid) * grid, y: part.y, z: Math.round(part.z / grid) * grid,
    yaw: TYPES[part.type].directional ? Math.round(part.yaw / angle) * angle : 0,
  }
}

export function angleDifference(a, b) {
  return Math.atan2(Math.sin(2 * (a - b)), Math.cos(2 * (a - b))) / 2
}

export const GRIP_LIMITS = { offset:.016, angle:Math.PI/18, height:.006 }

export function gripFeedback(part, tool) {
  const offset = Math.hypot(tool.x - part.x, tool.z - part.z)
  const angle = TYPES[part.type].directional ? Math.abs(angleDifference(part.yaw, tool.yaw)) : 0
  const height = Math.abs(tool.y - part.y)
  const ok = offset <= GRIP_LIMITS.offset && angle <= GRIP_LIMITS.angle && height <= GRIP_LIMITS.height
  return { ok, offset, angle, height }
}
