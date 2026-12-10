import type { Page } from '@playwright/test'

import type {
  APIBasicList,
  APIGroup,
  APIGroupShares,
  APIGroupSubscribes,
  APIUser,
} from '../../src/interfaces'

/**
 * e2e 用的假后端。
 *
 * 目的：让 e2e 不依赖本地 Django / MySQL / Redis 也能跑全量用例，
 * 因此在 CI 里可以直接跑，不需要起任何服务。
 *
 * 需要对着真实后端跑时，设 `E2E_REAL_BACKEND=1` 即可关闭所有拦截
 * （此时仍需本地后端 + `pnpm mock:oidc`，见 e2e/README.md）。
 *
 * 数据是固定的：2 个分组、3 个订阅、1 个共享账号。
 * 断言依赖这些固定值，改动时注意同步 app.spec.ts。
 */

const MOCK_CSRF_TOKEN = 'mock-csrf-token'

const MOCK_USER: APIUser = {
  id: 1,
  username: 'admin',
  first_name: 'Mock',
  last_name: 'Admin',
  email: 'admin@example.com',
  is_superuser: true,
  is_staff: true,
  is_active: true,
  last_login: '2026-01-01T00:00:00Z',
  date_joined: '2025-01-01T00:00:00Z',
}

const MOCK_GROUPS: APIGroup[] = [
  {
    id: 1,
    name: '主力机场',
    emoji: '🚀',
    subscribes: [1, 2],
    shares: [1],
    myself: { expire: '2030-01-01T00:00:00Z', admin: true },
  },
  {
    id: 2,
    name: '备用线路',
    emoji: null,
    subscribes: [3],
    shares: [],
    myself: { expire: '2030-01-01T00:00:00Z', admin: false },
  },
]

const MOCK_SUBSCRIBES: Record<number, APIGroupSubscribes[]> = {
  1: [
    {
      id: 1,
      name: '主力订阅',
      url: 'https://example.com/api/v1/client/subscribe?token=mock-token-1',
      converter: false,
      group: 1,
      order: 0,
      date_created: '2026-01-01T00:00:00Z',
      converter_options: null,
    },
    {
      id: 2,
      name: '备用订阅',
      url: 'https://example.com/api/v1/client/subscribe?token=mock-token-2',
      converter: true,
      group: 1,
      order: 1,
      date_created: '2026-01-02T00:00:00Z',
      converter_options: null,
    },
  ],
  2: [
    {
      id: 3,
      name: '备用线路订阅',
      url: 'https://example.com/api/v1/client/subscribe?token=mock-token-3',
      converter: false,
      group: 2,
      order: 0,
      date_created: '2026-01-03T00:00:00Z',
      converter_options: null,
    },
  ],
}

const MOCK_SHARES: Record<number, APIGroupShares[]> = {
  1: [
    {
      id: 1,
      name: '共享账号 A',
      account: 'demo@example.com',
      password: 'mock-password',
      manage_url: 'https://example.com/manage',
      manage_aff: null,
      group: 1,
      order: 0,
      date_created: '2026-01-01T00:00:00Z',
    },
  ],
  2: [],
}

/** 组装分页返回体 */
function basicList<T>(results: T[]): APIBasicList<T> {
  return { count: results.length, next: null, previous: null, results }
}

/** 按搜索词过滤，模拟后端的 ?search= 行为 */
function filterBySearch<T extends { name: string }>(items: T[], search: string): T[] {
  const keyword = search.trim().toLowerCase()
  if (!keyword) return items
  return items.filter((item) => item.name.toLowerCase().includes(keyword))
}

/**
 * 给页面装上假后端。
 * @param page Playwright 页面
 */
export async function installApiMock(page: Page): Promise<void> {
  // 先接管一切 /api/ 请求，再按路径分发，避免漏网的接口打到真实后端
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname

    if (path === '/api/v3/csrf/') {
      return route.fulfill({ json: { csrf_token: MOCK_CSRF_TOKEN } })
    }

    if (path === '/api/v3/user/') {
      return route.fulfill({ json: MOCK_USER })
    }

    if (path === '/api/v3/groups/') {
      return route.fulfill({ json: basicList(MOCK_GROUPS) })
    }

    const subscribeMatch = path.match(/^\/api\/v3\/groups\/(\d+)\/subscribes\/$/)
    if (subscribeMatch) {
      const groupId = Number(subscribeMatch[1])
      const search = url.searchParams.get('search') ?? ''
      return route.fulfill({ json: basicList(filterBySearch(MOCK_SUBSCRIBES[groupId] ?? [], search)) })
    }

    const shareMatch = path.match(/^\/api\/v3\/groups\/(\d+)\/shares\/$/)
    if (shareMatch) {
      const groupId = Number(shareMatch[1])
      const search = url.searchParams.get('search') ?? ''
      return route.fulfill({ json: basicList(filterBySearch(MOCK_SHARES[groupId] ?? [], search)) })
    }

    const usageMatch = path.match(/^\/api\/v3\/groups\/(\d+)\/subscribes\/(\d+)\/usage\/$/)
    if (usageMatch) {
      return route.fulfill({
        json: { id: Number(usageMatch[2]), upload: 1024, download: 2048, total: 10240, expire: null },
      })
    }

    const groupMatch = path.match(/^\/api\/v3\/groups\/(\d+)\/$/)
    if (groupMatch) {
      const group = MOCK_GROUPS.find((item) => item.id === Number(groupMatch[1]))
      if (!group) return route.fulfill({ status: 404, json: { detail: '未找到。' } })
      return route.fulfill({ json: group })
    }

    // 其余写操作（改名、排序等）只回 200，用例不依赖结果
    if (request.method() !== 'GET') {
      return route.fulfill({ json: {} })
    }

    // 兜底：任何没实现的 GET 都返回空列表，避免用例被未知请求拖挂
    return route.fulfill({ json: basicList([]) })
  })
}
