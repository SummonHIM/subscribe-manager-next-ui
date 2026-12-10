# E2E 测试

基于 Playwright，覆盖 Chromium / Firefox / WebKit 三个内核，各有桌面与手机视口，共 6 个项目、36 个用例。

**默认零依赖**：用例走 `e2e/fixtures/` 里的假后端，不需要启动 Django / MySQL / Redis，CI 里也是这样跑的。

## 覆盖范围

| 用例         | 断言内容                                                                             |
| ------------ | ------------------------------------------------------------------------------------ |
| 登录与首页   | 自动登录、导航标题、三个快捷入口、分组列表                                           |
| 响应式排布   | 桌面三列 / 手机单列、页面无横向溢出                                                  |
| 分组页       | 订阅与共享账号标签切换、二维码对话框生成图片                                         |
| 融合订阅     | 输入 UUID 后生成 `/api/subscribe/?token=…` 链接                                      |
| 管理员编辑页 | 默认分组设置标签、订阅标签懒加载、搜索空状态、双击行内编辑、Esc 取消、手机端隐藏表头 |

用例只读，不会修改任何数据。

## 两种运行模式

| 模式 | 触发方式 | 数据来源 | 需要什么 |
| --- | --- | --- | --- |
| **假后端（默认）** | 直接 `pnpm test:e2e` | `e2e/fixtures/api-mock.ts` 的固定数据 | 无 |
| **真后端** | `E2E_REAL_BACKEND=1 pnpm test:e2e` | 本地 Django + 数据库里的真实数据 | 见下一节 |

### 假后端

`e2e/fixtures/api-mock.ts` 用 `page.route` 接管 `/api/**`，返回固定数据（2 个分组、3 个订阅、1 个共享账号），并且：

- 列表接口支持 `?search=`，所以编辑页的搜索空状态用例能真跑
- 未实现的 GET 一律返回空列表，写操作返回 200
- `/api/v3/user/` 直接返回用户，于是不会触发 `/oidc/authenticate/` 跳转 —— 这就是零依赖的原因

断言依赖这些固定值，改数据时记得同步 `app.spec.ts`。

### 真后端

需要：MySQL、Redis 已启动；后端跑在 `http://127.0.0.1:8000`；库里至少有一个当前用户可访问的分组（编辑页用例还要求该分组有订阅）。

后端要指向本地 mock OIDC（`http://127.0.0.1:9000`），用环境变量覆盖，不必改后端 `.env`：

```bash
export OIDC_AUTHORIZATION_ENDPOINT=http://127.0.0.1:9000/application/o/authorize/ \
       OIDC_TOKEN_ENDPOINT=http://127.0.0.1:9000/application/o/token/ \
       OIDC_USER_ENDPOINT=http://127.0.0.1:9000/application/o/userinfo/ \
       OIDC_JWKS_ENDPOINT=http://127.0.0.1:9000/application/o/jwks/ \
       OIDC_SIGN_ALGO=RS256
python manage.py runserver 127.0.0.1:8000
```

访问地址必须是 `http://127.0.0.1:5173`，不要用 `localhost`：OIDC 回调与 `CSRF_TRUSTED_ORIGINS` 按该地址配置。

## 本地 mock OIDC

`e2e/mock-oidc/server.js` 是一个零依赖的最小 OIDC Provider，只给「真后端」模式用：授权端点不弹登录页，收到请求就带 `code` 回跳，所以浏览器一访问就处于已登录状态。

只实现 `mozilla-django-oidc` 需要的四个端点（authorize / token / userinfo / jwks），id_token 用 RS256 现场签发。Playwright 的 `webServer` 会自动拉起它，也可以单独跑：

```bash
pnpm mock:oidc
```

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `MOCK_OIDC_PORT` | `9000` | 监听端口 |
| `MOCK_OIDC_HOST` | `127.0.0.1` | 监听地址 |
| `MOCK_OIDC_SUB` | 开发库 admin 的 `oidc_sub` | 要登录成的用户 |
| `MOCK_OIDC_EMAIL` | `admin@example.com` | userinfo 邮箱 |
| `MOCK_OIDC_NAME` | `Mock Admin` | userinfo 显示名 |

> ⚠️ 任何请求都会被自动批准，且只监听 `127.0.0.1`。它只用于本地开发与 e2e，**绝不要转发到外网或用于任何真实环境**。

## 运行

```bash
# 首次安装三个内核
pnpm exec playwright install chromium firefox webkit

# 全部 6 个项目（36 个用例，默认假后端）
pnpm test:e2e

# 只跑某个项目
pnpm test:e2e --project=chromium-desktop
pnpm test:e2e --project=webkit-mobile

# 对着真实后端跑
E2E_REAL_BACKEND=1 pnpm test:e2e

# 交互式调试
pnpm test:e2e --ui
```

失败时会在 `test-results/` 保留 trace，可用 `pnpm exec playwright show-trace <文件>` 查看。

## CI

`.github/workflows/ci.yml` 里：

- `check` —— eslint、type-check、vitest
- `e2e` —— 按 chromium / firefox / webkit 分三个 job 并行，各跑桌面 + 手机，走假后端，不需要任何服务
- `build` —— 构建产物；打 `v*.*.*` tag 时发 release

CI 下 Playwright 走 `CI=1`：先 `build-only` 再用 `preview` 的 `4173` 端口，等于顺带验证了生产产物。
