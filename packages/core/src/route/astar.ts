/**
 * Sparse Hanan/visibility-channel A* orthogonal router with bend and
 * wire-sharing penalties.
 */

import type { Point, Rect, Side } from '#src/ir/index.ts'

import {
  pointInRect,
  segmentIntersectsRect,
  segmentRidesRectBorder,
  sideNormal,
  simplifyPolyline,
} from './geom.ts'

const CLEAR = 10
const BORDER_CLEAR = 14
const BORDER_CORRIDOR = 16
const BEND_COST = 28
const SHARE_COST = 12
const BORDER_RIDE_COST = 2_000
const MAX_EXPANSIONS = 8000

/**
 * Inputs for a single obstacle-aware A* orthogonal wire route.
 */
export interface AStarRouteInput {
  readonly start: Point
  readonly startSide: Side
  readonly end: Point
  readonly endSide: Side
  readonly obstacles: readonly Rect[]
  readonly groupBorders?: readonly Rect[]
  readonly usedSegments?: ReadonlySet<string>
}

interface Grid {
  readonly xs: readonly number[]
  readonly ys: readonly number[]
  readonly nx: number
  readonly ny: number
  readonly obstacles: readonly Rect[]
  readonly groupBorders: readonly Rect[]
  readonly usedSegments: ReadonlySet<string>
}

interface HeapItem {
  readonly state: number
  readonly f: number
}

class MinHeap {
  private readonly items: HeapItem[] = []

  get size(): number {
    return this.items.length
  }

  push(item: HeapItem): void {
    this.items.push(item)
    this.siftUp(this.items.length - 1)
  }

  pop(): HeapItem | undefined {
    const [top] = this.items
    const last = this.items.pop()
    if (this.items.length > 0 && last) {
      this.items[0] = last
      this.siftDown(0)
    }
    return top
  }

  private siftUp(index: number): void {
    let i = index
    while (i > 0) {
      const parent = (i - 1) >> 1
      const curr = this.items[i]
      const par = this.items[parent]
      if (!curr || !par || curr.f >= par.f) break
      this.items[i] = par
      this.items[parent] = curr
      i = parent
    }
  }

  private siftDown(index: number): void {
    let i = index
    const len = this.items.length
    while (i < len) {
      const best = this.smallestChild(i, len)
      if (best === i) break
      const curr = this.items[i]
      const child = this.items[best]
      if (!curr || !child) break
      this.items[i] = child
      this.items[best] = curr
      i = best
    }
  }

  private smallestChild(i: number, len: number): number {
    const left = i * 2 + 1
    const right = left + 1
    let best = i
    if (left < len && this.isLess(left, best)) best = left
    if (right < len && this.isLess(right, best)) best = right
    return best
  }

  private isLess(a: number, b: number): boolean {
    const ia = this.items[a]
    const ib = this.items[b]
    return ia !== undefined && ib !== undefined && ia.f < ib.f
  }
}

/**
 * Computes a quantized key for a wire segment to discourage overlap.
 */
export function segmentKey(a: Point, b: Point): string {
  const ax = Math.round(a[0] / 4)
  const ay = Math.round(a[1] / 4)
  const bx = Math.round(b[0] / 4)
  const by = Math.round(b[1] / 4)
  const ordered = ax < bx || (ax === bx && ay <= by)
  return ordered ? `${ax},${ay}:${bx},${by}` : `${bx},${by}:${ax},${ay}`
}

function stubPoint(
  point: Point,
  side: Side,
  obstacles: readonly Rect[],
): Point {
  const [nx, ny] = sideNormal(side)
  for (const dist of [CLEAR, 5, 2]) {
    const cand: Point = [point[0] + nx * dist, point[1] + ny * dist]
    if (!pointHitsAny(cand, obstacles)) return cand
  }
  return point
}

function pointHitsAny(point: Point, obstacles: readonly Rect[]): boolean {
  for (const rect of obstacles) {
    if (pointInRect(point, rect, -0.5)) return true
  }
  return false
}

function dedupeSorted(values: number[]): number[] {
  values.sort((a, b) => a - b)
  const out: number[] = []
  for (const val of values) {
    const prev = out.at(-1)
    if (prev === undefined || val - prev > 0.5) {
      out.push(val)
    }
  }
  return out
}

function collectCoords(
  s: Point,
  e: Point,
  obstacles: readonly Rect[],
  groupBorders: readonly Rect[],
): { xs: number[]; ys: number[] } {
  const xs = [s[0], e[0], (s[0] + e[0]) / 2]
  const ys = [s[1], e[1], (s[1] + e[1]) / 2]
  for (const rect of obstacles) {
    xs.push(rect.x - CLEAR, rect.x + rect.w + CLEAR)
    ys.push(rect.y - CLEAR, rect.y + rect.h + CLEAR)
  }
  for (const grp of groupBorders) {
    xs.push(
      grp.x - BORDER_CORRIDOR,
      grp.x + BORDER_CORRIDOR,
      grp.x + grp.w - BORDER_CORRIDOR,
      grp.x + grp.w + BORDER_CORRIDOR,
    )
    ys.push(
      grp.y - BORDER_CORRIDOR,
      grp.y + BORDER_CORRIDOR,
      grp.y + grp.h - BORDER_CORRIDOR,
      grp.y + grp.h + BORDER_CORRIDOR,
    )
  }
  return { xs: dedupeSorted(xs), ys: dedupeSorted(ys) }
}

function nearestIndex(sorted: readonly number[], value: number): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < sorted.length; i += 1) {
    const dist = Math.abs((sorted[i] ?? 0) - value)
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

function corridorObstacles(
  start: Point,
  end: Point,
  obstacles: readonly Rect[],
  margin: number,
): Rect[] {
  const minX = Math.min(start[0], end[0]) - margin
  const maxX = Math.max(start[0], end[0]) + margin
  const minY = Math.min(start[1], end[1]) - margin
  const maxY = Math.max(start[1], end[1]) + margin
  return obstacles.filter(
    (r) =>
      r.x + r.w >= minX && r.x <= maxX && r.y + r.h >= minY && r.y <= maxY,
  )
}

function segmentClear(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
): boolean {
  for (const rect of obstacles) {
    if (segmentIntersectsRect(a, b, rect, 0.5)) return false
  }
  return true
}

function encodeState(
  ix: number,
  iy: number,
  dir: number,
  nx: number,
): number {
  return (iy * nx + ix) * 2 + dir
}

function decodeState(
  state: number,
  nx: number,
): { ix: number; iy: number; dir: number } {
  const dir = state & 1
  const cell = state >> 1
  return { ix: cell % nx, iy: Math.floor(cell / nx), dir }
}

function sideToDir(side: Side): number {
  return side === 'e' || side === 'w' ? 0 : 1
}

function heuristic(
  ix: number,
  iy: number,
  goalX: number,
  goalY: number,
  grid: Grid,
): number {
  const gx = grid.xs[goalX] ?? 0
  const gy = grid.ys[goalY] ?? 0
  const cx = grid.xs[ix] ?? 0
  const cy = grid.ys[iy] ?? 0
  return Math.abs(gx - cx) + Math.abs(gy - cy)
}

interface SearchState {
  readonly grid: Grid
  readonly goalX: number
  readonly goalY: number
  readonly goalDir: number
  readonly gScore: Float64Array
  readonly parent: Int32Array
  readonly heap: MinHeap
}

const DIRS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 1],
  [0, -1, 1],
]

function borderRidePenalty(
  fromPt: Point,
  toPt: Point,
  groupBorders: readonly Rect[],
): number {
  for (const grp of groupBorders) {
    if (segmentRidesRectBorder(fromPt, toPt, grp, BORDER_CLEAR)) {
      return BORDER_RIDE_COST
    }
  }
  return 0
}

function stepCost(
  fromPt: Point,
  toPt: Point,
  prevDir: number,
  nextDir: number,
  grid: Grid,
): number {
  const dist = Math.abs(toPt[0] - fromPt[0]) + Math.abs(toPt[1] - fromPt[1])
  const bend = prevDir === nextDir ? 0 : BEND_COST
  const share = grid.usedSegments.has(segmentKey(fromPt, toPt))
    ? SHARE_COST
    : 0
  return (
    dist + bend + share + borderRidePenalty(fromPt, toPt, grid.groupBorders)
  )
}

function inBounds(nx: number, ny: number, grid: Grid): boolean {
  return nx >= 0 && nx < grid.nx && ny >= 0 && ny < grid.ny
}

function gridPoint(grid: Grid, ix: number, iy: number): Point {
  return [grid.xs[ix] ?? 0, grid.ys[iy] ?? 0]
}

function updateRelaxed(
  search: SearchState,
  state: number,
  nextState: number,
  nx: number,
  ny: number,
  tentative: number,
): void {
  const prevG = search.gScore[nextState] ?? Infinity
  if (tentative >= prevG) return
  search.gScore[nextState] = tentative
  search.parent[nextState] = state
  const h = heuristic(nx, ny, search.goalX, search.goalY, search.grid)
  search.heap.push({ state: nextState, f: tentative + h })
}

function tryRelaxNeighbor(
  search: SearchState,
  state: number,
  currG: number,
  delta: readonly [number, number, number],
): void {
  const { grid } = search
  const { ix, iy, dir } = decodeState(state, grid.nx)
  const nx = ix + delta[0]
  const ny = iy + delta[1]
  if (!inBounds(nx, ny, grid)) return
  const fromPt = gridPoint(grid, ix, iy)
  const toPt = gridPoint(grid, nx, ny)
  if (!segmentClear(fromPt, toPt, grid.obstacles)) return
  const nextState = encodeState(nx, ny, delta[2], grid.nx)
  const cost = stepCost(fromPt, toPt, dir, delta[2], grid)
  updateRelaxed(search, state, nextState, nx, ny, currG + cost)
}

function reconstructPath(
  endState: number,
  parent: Int32Array,
  grid: Grid,
): Point[] {
  const rev: Point[] = []
  let curr = endState
  while (curr >= 0) {
    const { ix, iy } = decodeState(curr, grid.nx)
    rev.push([grid.xs[ix] ?? 0, grid.ys[iy] ?? 0])
    curr = parent[curr] ?? -1
  }
  rev.reverse()
  return rev
}

function runGridSearch(
  startStub: Point,
  endStub: Point,
  startSide: Side,
  endSide: Side,
  obstacles: readonly Rect[],
  groupBorders: readonly Rect[],
  usedSegments: ReadonlySet<string>,
): Point[] | undefined {
  const { xs, ys } = collectCoords(
    startStub,
    endStub,
    obstacles,
    groupBorders,
  )
  const grid: Grid = {
    xs,
    ys,
    nx: xs.length,
    ny: ys.length,
    obstacles,
    groupBorders,
    usedSegments,
  }
  const totalStates = grid.nx * grid.ny * 2
  const gScore = new Float64Array(totalStates).fill(Infinity)
  const parent = new Int32Array(totalStates).fill(-1)
  const startX = nearestIndex(xs, startStub[0])
  const startY = nearestIndex(ys, startStub[1])
  const goalX = nearestIndex(xs, endStub[0])
  const goalY = nearestIndex(ys, endStub[1])
  const startDir = sideToDir(startSide)
  const goalDir = sideToDir(endSide)
  const startState = encodeState(startX, startY, startDir, grid.nx)
  const heap = new MinHeap()
  gScore[startState] = 0
  heap.push({
    state: startState,
    f: heuristic(startX, startY, goalX, goalY, grid),
  })

  const search: SearchState = {
    grid,
    goalX,
    goalY,
    goalDir,
    gScore,
    parent,
    heap,
  }
  return expandLoop(search)
}

function isGoalCell(state: number, search: SearchState): boolean {
  const { ix, iy } = decodeState(state, search.grid.nx)
  return ix === search.goalX && iy === search.goalY
}

function relaxAll(search: SearchState, state: number, currG: number): void {
  for (const delta of DIRS) {
    tryRelaxNeighbor(search, state, currG, delta)
  }
}

function stepExpand(
  search: SearchState,
  state: number,
): Point[] | undefined {
  if (isGoalCell(state, search)) {
    return reconstructPath(state, search.parent, search.grid)
  }
  relaxAll(search, state, search.gScore[state] ?? Infinity)
  return undefined
}

function expandLoop(search: SearchState): Point[] | undefined {
  let expanded = 0
  while (search.heap.size > 0 && expanded < MAX_EXPANSIONS) {
    const item = search.heap.pop()
    if (!item) break
    const found = stepExpand(search, item.state)
    if (found) return found
    expanded += 1
  }
  return undefined
}

function pathClearsAll(
  points: readonly Point[],
  obstacles: readonly Rect[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && !segmentClear(a, b, obstacles)) return false
  }
  return true
}

function tryCorridorSearch(
  startStub: Point,
  endStub: Point,
  input: AStarRouteInput,
  used: ReadonlySet<string>,
): Point[] | undefined {
  const borders = input.groupBorders ?? []
  const localObs = corridorObstacles(
    startStub,
    endStub,
    input.obstacles,
    100,
  )
  const localPath = runGridSearch(
    startStub,
    endStub,
    input.startSide,
    input.endSide,
    localObs,
    borders,
    used,
  )
  if (localPath && pathClearsAll(localPath, input.obstacles)) {
    return localPath
  }
  return runGridSearch(
    startStub,
    endStub,
    input.startSide,
    input.endSide,
    input.obstacles,
    borders,
    used,
  )
}

/**
 * Finds an obstacle-avoiding orthogonal polyline from `start` to `end`
 * using sparse Hanan channel A*, or returns `undefined` if boxed in.
 */
export function routeAStar(input: AStarRouteInput): Point[] | undefined {
  const used = input.usedSegments ?? new Set<string>()
  const startStub = stubPoint(input.start, input.startSide, input.obstacles)
  const endStub = stubPoint(input.end, input.endSide, input.obstacles)
  const chosen = tryCorridorSearch(startStub, endStub, input, used)
  return chosen
    ? simplifyPolyline([input.start, ...chosen, input.end])
    : undefined
}
