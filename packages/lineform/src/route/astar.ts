/**
 * Sparse Hanan/visibility-channel A* orthogonal router with bend and
 * wire-sharing penalties.
 */

import type { Point, Rect, Side } from '#src/ir'

import {
  PART_BORDER_CLEARANCE,
  pointInRect,
  segmentIntersectsRect,
  segmentRidesPartBorder,
  segmentRidesRectBorder,
  sideNormal,
  simplifyPolyline,
} from './geom'

const CLEAR = 10
const BORDER_CLEAR = 14
const BORDER_CORRIDOR = 16
const BEND_COST = 28
const SHARE_COST = 12
const BORDER_RIDE_COST = 2_000
const PART_BORDER_RIDE_COST = 50_000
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

interface _Grid {
  readonly xs: readonly number[]
  readonly ys: readonly number[]
  readonly nx: number
  readonly ny: number
  readonly obstacles: readonly Rect[]
  readonly groupBorders: readonly Rect[]
  readonly usedSegments: ReadonlySet<string>
}

interface _HeapItem {
  readonly state: number
  readonly f: number
}

class MinHeap {
  private readonly items: _HeapItem[] = []

  get size(): number {
    return this.items.length
  }

  push(item: _HeapItem): void {
    this.items.push(item)
    this.sift_up(this.items.length - 1)
  }

  pop(): _HeapItem | undefined {
    const [top] = this.items
    const last = this.items.pop()
    if (this.items.length > 0 && last) {
      this.items[0] = last
      this.sift_down(0)
    }
    return top
  }

  private sift_up(index: number): void {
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

  private sift_down(index: number): void {
    let i = index
    const len = this.items.length
    while (i < len) {
      const best = this.smallest_child(i, len)
      if (best === i) break
      const curr = this.items[i]
      const child = this.items[best]
      if (!curr || !child) break
      this.items[i] = child
      this.items[best] = curr
      i = best
    }
  }

  private smallest_child(i: number, len: number): number {
    const left = i * 2 + 1
    const right = left + 1
    let best = i
    if (left < len && this.is_less(left, best)) best = left
    if (right < len && this.is_less(right, best)) best = right
    return best
  }

  private is_less(a: number, b: number): boolean {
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

function stub_point(
  point: Point,
  side: Side,
  obstacles: readonly Rect[],
): Point {
  const [nx, ny] = sideNormal(side)
  for (const dist of [CLEAR, 5, 2]) {
    const cand: Point = [point[0] + nx * dist, point[1] + ny * dist]
    if (!point_hits_any(cand, obstacles)) return cand
  }
  return point
}

function point_hits_any(point: Point, obstacles: readonly Rect[]): boolean {
  for (const rect of obstacles) {
    if (pointInRect(point, rect, -0.5)) return true
  }
  return false
}

function dedupe_sorted(values: number[]): number[] {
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

function append_tight_gap_midpoints(edges: number[], out: number[]): void {
  edges.sort((a, b) => a - b)
  for (let i = 0; i < edges.length - 1; i += 1) {
    const lo = edges[i]!
    const hi = edges[i + 1]!
    const gap = hi - lo
    if (gap >= PART_BORDER_CLEARANCE && gap <= CLEAR * 2) {
      out.push((lo + hi) / 2)
    }
  }
}

function collect_coords(
  s: Point,
  e: Point,
  obstacles: readonly Rect[],
  groupBorders: readonly Rect[],
): { xs: number[]; ys: number[] } {
  const xs = [s[0], e[0], (s[0] + e[0]) / 2]
  const ys = [s[1], e[1], (s[1] + e[1]) / 2]
  const edgeXs: number[] = []
  const edgeYs: number[] = []
  for (const rect of obstacles) {
    xs.push(rect.x - CLEAR, rect.x + rect.w + CLEAR)
    ys.push(rect.y - CLEAR, rect.y + rect.h + CLEAR)
    edgeXs.push(rect.x, rect.x + rect.w)
    edgeYs.push(rect.y, rect.y + rect.h)
  }
  append_tight_gap_midpoints(edgeXs, xs)
  append_tight_gap_midpoints(edgeYs, ys)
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
  return { xs: dedupe_sorted(xs), ys: dedupe_sorted(ys) }
}

function nearest_index(sorted: readonly number[], value: number): number {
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

function corridor_obstacles(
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

function segment_clear(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
): boolean {
  for (const rect of obstacles) {
    if (segmentIntersectsRect(a, b, rect, 0.5)) return false
  }
  return true
}

function encode_state(
  ix: number,
  iy: number,
  dir: number,
  nx: number,
): number {
  return (iy * nx + ix) * 2 + dir
}

function decode_state(
  state: number,
  nx: number,
): { ix: number; iy: number; dir: number } {
  const dir = state & 1
  const cell = state >> 1
  return { ix: cell % nx, iy: Math.floor(cell / nx), dir }
}

function side_to_dir(side: Side): number {
  return side === 'e' || side === 'w' ? 0 : 1
}

function heuristic(
  ix: number,
  iy: number,
  goalX: number,
  goalY: number,
  grid: _Grid,
): number {
  const gx = grid.xs[goalX] ?? 0
  const gy = grid.ys[goalY] ?? 0
  const cx = grid.xs[ix] ?? 0
  const cy = grid.ys[iy] ?? 0
  return Math.abs(gx - cx) + Math.abs(gy - cy)
}

interface _SearchState {
  readonly grid: _Grid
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

function border_ride_penalty(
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

function part_border_ride_penalty(
  fromPt: Point,
  toPt: Point,
  obstacles: readonly Rect[],
): number {
  for (const rect of obstacles) {
    if (segmentRidesPartBorder(fromPt, toPt, rect, PART_BORDER_CLEARANCE)) {
      return PART_BORDER_RIDE_COST
    }
  }
  return 0
}

function step_cost(
  fromPt: Point,
  toPt: Point,
  prevDir: number,
  nextDir: number,
  grid: _Grid,
): number {
  const dist = Math.abs(toPt[0] - fromPt[0]) + Math.abs(toPt[1] - fromPt[1])
  const bend = prevDir === nextDir ? 0 : BEND_COST
  const share = grid.usedSegments.has(segmentKey(fromPt, toPt))
    ? SHARE_COST
    : 0
  return (
    dist +
    bend +
    share +
    border_ride_penalty(fromPt, toPt, grid.groupBorders) +
    part_border_ride_penalty(fromPt, toPt, grid.obstacles)
  )
}

function in_bounds(nx: number, ny: number, grid: _Grid): boolean {
  return nx >= 0 && nx < grid.nx && ny >= 0 && ny < grid.ny
}

function grid_point(grid: _Grid, ix: number, iy: number): Point {
  return [grid.xs[ix] ?? 0, grid.ys[iy] ?? 0]
}

function update_relaxed(
  search: _SearchState,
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

function try_relax_neighbor(
  search: _SearchState,
  state: number,
  currG: number,
  delta: readonly [number, number, number],
): void {
  const { grid } = search
  const { ix, iy, dir } = decode_state(state, grid.nx)
  const nx = ix + delta[0]
  const ny = iy + delta[1]
  if (!in_bounds(nx, ny, grid)) return
  const fromPt = grid_point(grid, ix, iy)
  const toPt = grid_point(grid, nx, ny)
  if (!segment_clear(fromPt, toPt, grid.obstacles)) return
  const nextState = encode_state(nx, ny, delta[2], grid.nx)
  const cost = step_cost(fromPt, toPt, dir, delta[2], grid)
  update_relaxed(search, state, nextState, nx, ny, currG + cost)
}

function reconstruct_path(
  endState: number,
  parent: Int32Array,
  grid: _Grid,
): Point[] {
  const rev: Point[] = []
  let curr = endState
  while (curr >= 0) {
    const { ix, iy } = decode_state(curr, grid.nx)
    rev.push([grid.xs[ix] ?? 0, grid.ys[iy] ?? 0])
    curr = parent[curr] ?? -1
  }
  rev.reverse()
  return rev
}

function run_grid_search(
  startStub: Point,
  endStub: Point,
  startSide: Side,
  endSide: Side,
  obstacles: readonly Rect[],
  groupBorders: readonly Rect[],
  usedSegments: ReadonlySet<string>,
): Point[] | undefined {
  const { xs, ys } = collect_coords(
    startStub,
    endStub,
    obstacles,
    groupBorders,
  )
  const grid: _Grid = {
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
  const startX = nearest_index(xs, startStub[0])
  const startY = nearest_index(ys, startStub[1])
  const goalX = nearest_index(xs, endStub[0])
  const goalY = nearest_index(ys, endStub[1])
  const startDir = side_to_dir(startSide)
  const goalDir = side_to_dir(endSide)
  const startState = encode_state(startX, startY, startDir, grid.nx)
  const heap = new MinHeap()
  gScore[startState] = 0
  heap.push({
    state: startState,
    f: heuristic(startX, startY, goalX, goalY, grid),
  })

  const search: _SearchState = {
    grid,
    goalX,
    goalY,
    goalDir,
    gScore,
    parent,
    heap,
  }
  return expand_loop(search)
}

function is_goal_cell(state: number, search: _SearchState): boolean {
  const { ix, iy } = decode_state(state, search.grid.nx)
  return ix === search.goalX && iy === search.goalY
}

function relax_all(
  search: _SearchState,
  state: number,
  currG: number,
): void {
  for (const delta of DIRS) {
    try_relax_neighbor(search, state, currG, delta)
  }
}

function step_expand(
  search: _SearchState,
  state: number,
): Point[] | undefined {
  if (is_goal_cell(state, search)) {
    return reconstruct_path(state, search.parent, search.grid)
  }
  relax_all(search, state, search.gScore[state] ?? Infinity)
  return undefined
}

function expand_loop(search: _SearchState): Point[] | undefined {
  let expanded = 0
  while (search.heap.size > 0 && expanded < MAX_EXPANSIONS) {
    const item = search.heap.pop()
    if (!item) break
    const found = step_expand(search, item.state)
    if (found) return found
    expanded += 1
  }
  return undefined
}

function path_clears_all(
  points: readonly Point[],
  obstacles: readonly Rect[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && !segment_clear(a, b, obstacles)) return false
  }
  return true
}

function try_corridor_search(
  startStub: Point,
  endStub: Point,
  input: AStarRouteInput,
  used: ReadonlySet<string>,
): Point[] | undefined {
  const borders = input.groupBorders ?? []
  const localObs = corridor_obstacles(
    startStub,
    endStub,
    input.obstacles,
    100,
  )
  const localPath = run_grid_search(
    startStub,
    endStub,
    input.startSide,
    input.endSide,
    localObs,
    borders,
    used,
  )
  if (localPath && path_clears_all(localPath, input.obstacles)) {
    return localPath
  }
  return run_grid_search(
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
  const startStub = stub_point(
    input.start,
    input.startSide,
    input.obstacles,
  )
  const endStub = stub_point(input.end, input.endSide, input.obstacles)
  const chosen = try_corridor_search(startStub, endStub, input, used)
  return chosen
    ? simplifyPolyline([input.start, ...chosen, input.end])
    : undefined
}
