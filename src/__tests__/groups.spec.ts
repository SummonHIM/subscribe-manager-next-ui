import { describe, expect, it } from 'vitest'

import { moveByIndex } from '@/groups'

describe('moveByIndex', () => {
  it('把元素移动到目标下标', () => {
    expect(moveByIndex(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveByIndex(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })

  it('原地不动时返回等值的新数组', () => {
    const source = ['a', 'b', 'c']
    const result = moveByIndex(source, 1, 1)

    expect(result).toEqual(source)
    expect(result).not.toBe(source)
  })

  it('不修改原数组', () => {
    const source = ['a', 'b', 'c']
    moveByIndex(source, 0, 2)

    expect(source).toEqual(['a', 'b', 'c'])
  })

  it('下标越界时不抛错', () => {
    expect(moveByIndex(['a', 'b'], 5, 0)).toEqual(['a', 'b'])
    expect(moveByIndex([], 0, 1)).toEqual([])
  })
})
