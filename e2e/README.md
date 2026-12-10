# E2E 测试

基于 Playwright，覆盖 Chromium / Firefox / WebKit 三个内核，各有桌面与手机视口，共 6 个项目。

## 覆盖范围

| 用例         | 断言内容                                                                             |
| ------------ | ------------------------------------------------------------------------------------ |
| 登录与首页   | mock OIDC 自动登录、导航标题、三个快捷入口、分组列表                                 |
| 响应式排布   | 桌面三列 / 手机单列、页面无横向溢出                                                  |
| 分组页       | 订阅与共享账号标签切换、二维码对话框生成图片                                         |
| 融合订阅     | 输入 UUID 后生成 `/api/subscribe/?token=…` 链接                                      |
| 管理员编辑页 | 默认分组设置标签、订阅标签懒加载、搜索空状态、双击行内编辑、Esc 取消、手机端隐藏表头 |

用例只读，不会修改后端数据。

## 前置条件

1. MySQL、Redis 已启动。
2. 后端运行在 `http://127.0.0.1:8000`，且 OIDC 四个端点指向本地 mock OIDC（`http://127.0.0.1:9000`），详见下一节。
3. 数据库中有至少一个当前用户可访问的分组；如需覆盖编辑页用例，该分组还需有订阅。
4. 必须先访问 `http://127.0.0.1:5173`，不要用 `localhost`：本机 `localhost` 可能被其他项目占用，且 OIDC 回调与 `CSRF_TRUSTED_ORIGINS` 按该地址配置。

Vite 与 mock OIDC 都由 Playwright 自动启动（Vite 本地走 `dev`，CI 构建后走 `preview`）；端口上已有服务时直接复用。

## 本地 mock OIDC

`e2e/mock-oidc/server.js` 是一个零依赖的最小 OIDC Provider，专门为「自动登录」用例准备：授权端点不弹登录页，收到请求就带 `code` 回跳，所以浏览器一访问就处于已登录状态。

它只实现 `mozilla-django-oidc` 需要的四个端点（authorize / token / userinfo / jwks），id_token 用 RS256 现场签发。

**后端需要指向它**（以本仓库配套的 Django 后端为例，用环境变量覆盖，不必改 `.env`）：

```bash
export OIDC_AUTHORIZATION_ENDPOINT=http://127.0.0.1:9000/application/o/authorize/ \
       OIDC_TOKEN_ENDPOINT=http://127.0.0.1:9000/application/o/token/ \
       OIDC_USER_ENDPOINT=http://127.0.0.1:9000/application/o/userinfo/ \
       OIDC_JWKS_ENDPOINT=http://127.0.0.1:9000/application/o/jwks/ \
       OIDC_SIGN_ALGO=RS256
python manage.py runserver 127.0.0.1:8000
```

**默认登录成谁**：`MOCK_OIDC_SUB` 默认是开发库里 `admin` 对应的那个 `oidc_sub`，因此不会新建用户，直接复用已有分组与订阅数据。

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

# 全部 6 个项目（36 个用例）
pnpm test:e2e

# 只跑某个项目
pnpm test:e2e --project=chromium-desktop
pnpm test:e2e --project=webkit-mobile

# 交互式调试
pnpm test:e2e --ui

# 只需要 mock OIDC（例如手动起后端调试登录）
pnpm mock:oidc
```

失败时会在 `test-results/` 保留 trace，可用 `pnpm exec playwright show-trace <文件>` 查看。

## 说明

- 本地走 HTTP。后端 `SESSION_COOKIE_SECURE` 现在由 `DEBUG` 决定（`settings.py`），因为 WebKit 不会像 Chrome / Firefox 那样对 `127.0.0.1` 放行 Secure Cookie；生产环境 `DEBUG=false` 时仍为 `True`。
- CI 使用 `4173` 端口的 preview 服务，Playwright 会先执行 `build-only`。后端仍需由流水线提前启动。
