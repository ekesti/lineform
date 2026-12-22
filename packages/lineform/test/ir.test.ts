import { describe, expect, test } from 'bun:test'

import { VERSION, fix, report } from '#src'
import type { AssetResolver, SvgAsset } from '#src'
import {
  IR_SCHEMA_VERSION,
  LineIndex,
  hasErrors,
  isSafeSvgPath,
  isSafeViewBox,
  mergeSpans,
} from '#src/ir'
import type {
  Diagnostic,
  LineformSpec,
  PlannedPart,
  PlannedWire,
  ShapeNodeSpec,
} from '#src/ir'

describe('LineIndex', () => {
  test('maps offsets to 1-based line and column in O(log N)', () => {
    const source = 'row {\n  box app\n  app -> db\n}'
    const index = new LineIndex(source)

    expect(index.lineCount).toBe(4)
    expect(index.positionAt(0)).toEqual({ offset: 0, line: 1, col: 1 })
    expect(index.positionAt(5)).toEqual({ offset: 5, line: 1, col: 6 })
    expect(index.positionAt(6)).toEqual({ offset: 6, line: 2, col: 1 })
    expect(index.positionAt(12)).toEqual({ offset: 12, line: 2, col: 7 })
    expect(index.positionAt(source.length)).toEqual({
      offset: source.length,
      line: 4,
      col: 2,
    })
  })

  test('clamps out-of-range offsets and strips CRLF line endings', () => {
    const source = 'first\r\nsecond\r\nthird'
    const index = new LineIndex(source)

    expect(index.positionAt(-5)).toEqual({ offset: 0, line: 1, col: 1 })
    expect(index.positionAt(999)).toEqual({
      offset: source.length,
      line: 3,
      col: 6,
    })
    expect(index.lineText(1)).toBe('first')
    expect(index.lineText(2)).toBe('second')
    expect(index.lineText(3)).toBe('third')
    expect(index.lineText(0)).toBe('')
    expect(index.lineText(9)).toBe('')
  })

  test('constructs and merges spans', () => {
    const index = new LineIndex('box a\nbox b')
    const first = index.span(0, 5, 'arch.lf')
    const second = index.span(6, 11, 'arch.lf')
    const merged = mergeSpans(second, first)

    expect(merged.start).toEqual({ offset: 0, line: 1, col: 1 })
    expect(merged.end).toEqual({ offset: 11, line: 2, col: 6 })
    expect(merged.source).toBe('arch.lf')
  })
})

describe('formatDiagnostic', () => {
  test('renders caret underline, hint, and fix preview', () => {
    const source = ['row {', '  box app', '  client -> api', '}'].join('\n')
    const index = new LineIndex(source)
    const apiOffset = source.indexOf('api')
    const span = index.span(apiOffset, apiOffset + 3, 'diagram.lf')

    const diag: Diagnostic = {
      code: 'BP001',
      severity: 'error',
      message: "unknown node reference 'api'",
      span,
      hint: "did you mean 'app'?",
      fix: {
        message: "replace 'api' with 'app'",
        span,
        replacement: 'app',
      },
    }

    const formatted = report(diag, source)
    expect(formatted).toContain(
      "error[BP001]: unknown node reference 'api'",
    )
    expect(formatted).toContain(' --> diagram.lf:3:13')
    expect(formatted).toContain('3 |   client -> api')
    expect(formatted).toContain('  |             ^^^')
    expect(formatted).toContain("  = hint: did you mean 'app'?")
    expect(formatted).toContain("  = fix: replace 'api' with 'app'")
    expect(formatted).toContain('3 |   client -> app')

    expect(fix(source, diag.fix!)).toBe(
      ['row {', '  box app', '  client -> app', '}'].join('\n'),
    )
    expect(hasErrors([diag])).toBe(true)
    expect(hasErrors([{ ...diag, severity: 'warning' }])).toBe(false)
  })

  test('renders related spans and degrades gracefully without source', () => {
    const source = 'box dup\nbox dup'
    const index = new LineIndex(source)
    const first = index.span(4, 7, 'dup.lf')
    const second = index.span(12, 15, 'dup.lf')

    const diag: Diagnostic = {
      code: 'BP002',
      severity: 'error',
      message: "duplicate node id 'dup'",
      span: second,
      related: [{ message: 'first defined here', span: first }],
    }

    const withSource = report(diag, source)
    expect(withSource).toContain('2 | box dup')
    expect(withSource).toContain('1 | box dup')
    expect(withSource).toContain('--- first defined here')

    const withoutSource = report(diag)
    expect(withoutSource).toContain(' --> dup.lf:2:5')
    expect(withoutSource).toContain(' = note: first defined here')
  })
})

describe('LineformSpec contract', () => {
  test('supports nested containers and iso plates with children', () => {
    const plate: ShapeNodeSpec = {
      nodeType: 'shape',
      shape: 'plate',
      id: 'layer1',
      z: 2,
      children: [
        {
          nodeType: 'container',
          layout: 'row',
          gap: 1,
          children: [
            { nodeType: 'shape', shape: 'chip', id: 'cpu', label: 'CPU' },
            { nodeType: 'shape', shape: 'store', id: 'ram', label: 'RAM' },
          ],
          wires: [{ from: 'cpu', to: 'ram', style: 'signal' }],
        },
      ],
    }

    const spec: LineformSpec = {
      title: 'Compute Stack',
      caption: 'FIG 1',
      variant: 'technical',
      projection: 'iso',
      canvas: [20, 14],
      styles: [{ name: 'card', color: 'blue', badge: 'TIER' }],
      nodes: [plate],
    }

    expect(VERSION).toBe('0.4.0')
    expect(IR_SCHEMA_VERSION).toBe(2)
    expect(spec.nodes).toHaveLength(1)
    expect(spec.projection).toBe('iso')
    expect(spec.caption).toBe('FIG 1')
    expect(spec.canvas).toEqual([20, 14])
    expect(spec.styles).toHaveLength(1)
  })

  test('validates safe SVG path and viewBox helpers and exports AssetResolver / SvgAsset types', () => {
    expect(isSafeSvgPath('M12 6v6l4 2')).toBe(true)
    expect(isSafeSvgPath('M 0,0 C 1.5 -2.5, 3 +4, 5 6 Z')).toBe(true)
    expect(isSafeSvgPath('')).toBe(false)
    expect(isSafeSvgPath('   ')).toBe(false)
    expect(isSafeSvgPath('<script>alert(1)</script>')).toBe(false)
    expect(isSafeSvgPath('M0 0" onclick="alert(1)')).toBe(false)

    expect(isSafeViewBox('0 0 24 24')).toBe(true)
    expect(isSafeViewBox('-12.5, -12.5, 25, 25')).toBe(true)
    expect(isSafeViewBox('0 0 24')).toBe(false)
    expect(isSafeViewBox('0 0 24 24" onload="x')).toBe(false)

    const rawAsset: SvgAsset = '<circle cx="12" cy="12" r="8" />'
    const objAsset: SvgAsset = {
      viewBox: '0 0 24 24',
      body: '<path d="M2 12h20" />',
    }
    const mapResolver: AssetResolver = { raw: rawAsset, obj: objAsset }
    const fnResolver: AssetResolver = (name) =>
      name === 'obj' ? objAsset : undefined
    expect(mapResolver.raw).toBe(rawAsset)
    expect(fnResolver('obj')).toEqual(objAsset)
    expect(fnResolver('missing')).toBeUndefined()
  })

  test('supports PlannedPart lift/drop distinction and PlannedWire passUnder separate from iso under', () => {
    const raisedBlock: PlannedPart = {
      key: 'cube',
      scopedId: 'cube',
      shape: 'box',
      rect: { x: 0, y: 0, w: 80, h: 60 },
      fill: 'none',
      accent: false,
      ports: [],
      depth: 2,
      wall: 'dots',
      lift: 40,
      drop: 0,
      z: 0,
    }
    const slab: PlannedPart = {
      key: 'slab',
      scopedId: 'slab',
      shape: 'plate',
      rect: { x: 0, y: 0, w: 120, h: 80 },
      fill: 'none',
      accent: false,
      ports: [],
      drop: 10,
      z: 3,
    }
    const passUnderWire: PlannedWire = {
      id: 'w-under',
      points: [
        [0, 0],
        [0, 80],
        [100, 80],
      ],
      d: 'M 0 0 L 0 80 L 100 80',
      style: 'line',
      arrow: 'end',
      ends: ['a', 'b'],
      passUnder: true,
      accent: false,
    }
    const isoRiserWire: PlannedWire = {
      id: 'w-riser',
      points: [
        [40, 20],
        [40, 100],
      ],
      d: 'M 40 20 L 40 100',
      style: 'line',
      arrow: 'end',
      ends: ['slab', 'cube'],
      under: 'slab',
      accent: false,
    }

    expect(raisedBlock.lift).toBe(40)
    expect(raisedBlock.drop).toBe(0)
    expect(slab.drop).toBe(10)
    expect(slab.lift).toBeUndefined()
    expect(passUnderWire.passUnder).toBe(true)
    expect(passUnderWire.under).toBeUndefined()
    expect(isoRiserWire.under).toBe('slab')
    expect(isoRiserWire.passUnder).toBeUndefined()
  })
})
