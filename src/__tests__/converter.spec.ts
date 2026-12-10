import { describe, expect, it } from 'vitest'

import {
  converterDefaultOptions,
  convertFromApiOptions,
  convertToApiOptions,
  converterFormResolver,
} from '@/converter'
import type { ConverterOptions } from '@/interfaces'

/** 造一份「全部等于默认值」的选项 */
function defaultValues(): ConverterOptions {
  return { ...converterDefaultOptions }
}

/** resolver 只关心 values，其余字段用不到 */
function resolve(values: Partial<ConverterOptions>) {
  return converterFormResolver({
    values: { ...defaultValues(), ...values },
  } as unknown as Parameters<typeof converterFormResolver>[0])
}

describe('convertToApiOptions', () => {
  it('全部是默认值时，每一项都置为 null', () => {
    const apiOptions = convertToApiOptions(defaultValues())

    for (const [key, value] of Object.entries(apiOptions)) {
      expect(value, `${key} 应该为 null`).toBeNull()
    }
  })

  it('只保留与默认值不同的项', () => {
    const values = { ...defaultValues(), group: '主力机场', strict: true }
    const apiOptions = convertToApiOptions(values)

    expect(apiOptions.group).toBe('主力机场')
    expect(apiOptions.strict).toBe(true)
    expect(apiOptions.target).toBeNull()
  })

  it('布尔默认值为 true 时，显式关闭也要记下来', () => {
    const values = { ...defaultValues(), emoji: false }
    const apiOptions = convertToApiOptions(values)

    expect(converterDefaultOptions.emoji).toBe(true)
    expect(apiOptions.emoji).toBe(false)
  })
})

describe('convertFromApiOptions', () => {
  it('null 的项回填为默认值', () => {
    const apiOptions = convertToApiOptions(defaultValues())
    const values = convertFromApiOptions(apiOptions)

    expect(values).toEqual(defaultValues())
  })

  it('非 null 的项原样保留', () => {
    const values = convertFromApiOptions({
      ...convertToApiOptions(defaultValues()),
      group: '主力机场',
      interval: 3600,
    })

    expect(values.group).toBe('主力机场')
    expect(values.interval).toBe(3600)
    expect(values.target).toBe(converterDefaultOptions.target)
  })

  it('两次转换可往返', () => {
    const original: ConverterOptions = {
      ...defaultValues(),
      group: '备用线路',
      include: '香港|台湾',
      ver: 3,
      tfo: true,
    }

    expect(convertFromApiOptions(convertToApiOptions(original))).toEqual(original)
  })
})

describe('converterFormResolver', () => {
  it('合法输入不产生错误', () => {
    const { errors } = resolve({ backend: 'https://converter.example.com/sub' })

    expect(errors).toEqual({})
  })

  it('后端地址为空时报错', () => {
    const { errors } = resolve({ backend: '' })

    expect(errors.backend).toEqual([{ message: '请填写后端地址' }])
  })

  it('后端地址超过 255 字符时报错', () => {
    const { errors } = resolve({ backend: `https://example.com/${'a'.repeat(250)}` })

    expect(errors.backend).toEqual([{ message: '后端地址长度不得大于 255' }])
  })

  it('版本号只接受 -1 或 2~4', () => {
    expect(resolve({ backend: 'https://x.dev/sub', ver: -1 }).errors.ver).toBeUndefined()
    expect(resolve({ backend: 'https://x.dev/sub', ver: 2 }).errors.ver).toBeUndefined()
    expect(resolve({ backend: 'https://x.dev/sub', ver: 4 }).errors.ver).toBeUndefined()

    expect(resolve({ backend: 'https://x.dev/sub', ver: 1 }).errors.ver).toEqual([
      { message: '版本号不合法' },
    ])
    expect(resolve({ backend: 'https://x.dev/sub', ver: 5 }).errors.ver).toEqual([
      { message: '版本号不合法' },
    ])
  })

  it('更新间隔为负时报错', () => {
    const { errors } = resolve({ backend: 'https://x.dev/sub', interval: -1 })

    expect(errors.interval).toEqual([{ message: '更新间隔不能小于 0' }])
  })

  it('多个字段同时出错时一起返回', () => {
    const { errors } = resolve({ backend: '', ver: 9, interval: -10 })

    expect(Object.keys(errors).sort()).toEqual(['backend', 'interval', 'ver'])
  })
})
