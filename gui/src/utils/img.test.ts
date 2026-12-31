import { describe, expect, it } from 'vitest'
import { getImageRect } from './img'

describe('getImageRect', () => {
  it.each([
    { fit: 'contain', rect: { x: 0, y: 10, width: 20, height: 20 } },
    { fit: 'cover', rect: { x: -10, y: 0, width: 40, height: 40 } },
    { fit: undefined, rect: { x: 0, y: 0, width: 20, height: 40 } }
  ] as const)('positions a square image on a portrait canvas with fit=$fit', ({ fit, rect }) => {
    expect(getImageRect({ naturalWidth: 40, naturalHeight: 40 }, { width: 20, height: 40 }, fit)).toEqual(rect)
  })
})
