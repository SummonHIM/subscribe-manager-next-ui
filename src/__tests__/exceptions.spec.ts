import { describe, expect, it } from 'vitest'

import { parseAPIError } from '@/exceptions'

/** 造一个 axios 风格错误：isAxiosError 为 true 即可被 isAxiosError 识别 */
function axiosError(data: unknown): unknown {
  return { isAxiosError: true, response: { status: 400, data } }
}

describe('parseAPIError', () => {
  it('不是 axios 错误时返回未知错误', () => {
    expect(parseAPIError(new Error('boom'))).toEqual({
      fieldErrors: {},
      messages: ['未知错误'],
    })
  })

  it('没有响应体时给出通用提示', () => {
    expect(parseAPIError({ isAxiosError: true, response: undefined })).toEqual({
      fieldErrors: {},
      messages: ['请求失败，请稍后重试'],
    })
  })

  it('优先取 detail', () => {
    expect(parseAPIError(axiosError({ detail: '没有权限。' }))).toEqual({
      fieldErrors: {},
      messages: ['没有权限。'],
    })
  })

  it('解析字段错误与 non_field_errors', () => {
    const result = parseAPIError<{ name: string; url: string }>(
      axiosError({
        name: ['不能为空。'],
        url: ['格式不正确。', '必须以 http 开头。'],
        non_field_errors: ['该分组已过期。'],
      }),
    )

    expect(result.fieldErrors).toEqual({
      name: '不能为空。',
      url: '格式不正确。，必须以 http 开头。',
    })
    expect(result.messages).toEqual([
      '该分组已过期。',
      'name：不能为空。',
      'url：格式不正确。',
      'url：必须以 http 开头。',
    ])
  })

  it('忽略非字符串数组的字段', () => {
    const result = parseAPIError(axiosError({ subscribes: [1, 2, 3] }))

    expect(result.fieldErrors).toEqual({})
    expect(result.messages).toEqual([])
  })
})
