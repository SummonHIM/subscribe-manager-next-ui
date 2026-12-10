import { type Page, test as base, expect } from '@playwright/test'

import { installApiMock } from './api-mock'

/**
 * 统一入口：默认给每个用例装假后端，让 e2e 不依赖本地服务就能跑。
 *
 * 需要打真实后端时（先按 e2e/README.md 起好后端与 mock OIDC）：
 *   E2E_REAL_BACKEND=1 pnpm test:e2e
 */
export const test = base.extend<{ mocked: boolean }>({
  mocked: [
    async ({}, use) => {
      await use(process.env.E2E_REAL_BACKEND !== '1')
    },
    { option: true },
  ],

  page: async ({ page, mocked }, use) => {
    if (mocked) {
      await installApiMock(page)
    }
    await use(page)
  },
})

export { expect }
export type { Page }
