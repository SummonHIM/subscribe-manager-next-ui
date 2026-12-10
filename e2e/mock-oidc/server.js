#!/usr/bin/env node
/**
 * 本地 e2e 用的最小 OIDC Provider（mock IdP）。
 *
 * 目的：让 `pnpm test:e2e` 里的「auto login」用例在没有真实 authentik 的情况下也能跑通。
 * 授权端点不弹登录页，收到请求就带 code 回跳，因此浏览器一访问就处于已登录状态。
 *
 * 实现的端点（只覆盖 mozilla-django-oidc 需要的部分）：
 *   GET  /application/o/authorize/           立刻 302 回 redirect_uri?code=…&state=…
 *   POST /application/o/token/               签发 access_token 与 id_token（RS256）
 *   GET  /application/o/userinfo/            返回 sub / email / name
 *   GET  /application/o/jwks/                签名公钥
 *   GET  /.well-known/openid-configuration   元数据
 *   GET  /health                             就绪探针
 *
 * ⚠️ 只监听 127.0.0.1，任何请求都会被自动批准。仅限本地开发，绝不要暴露到外网。
 *
 * 可用环境变量：
 *   MOCK_OIDC_PORT      监听端口，默认 9000
 *   MOCK_OIDC_HOST      监听地址，默认 127.0.0.1
 *   MOCK_OIDC_SUB       要登录成的 oidc_sub，默认是开发库里 admin 用的那个
 *   MOCK_OIDC_EMAIL     邮箱，默认 admin@example.com
 *   MOCK_OIDC_NAME      显示名，默认 Mock Admin
 */

import { createServer } from 'node:http'
import { generateKeyPairSync, sign } from 'node:crypto'

const PORT = Number(process.env.MOCK_OIDC_PORT ?? 9000)
const HOST = process.env.MOCK_OIDC_HOST ?? '127.0.0.1'
const SUB = process.env.MOCK_OIDC_SUB ?? '11111111-1111-4111-8111-111111111111'
const EMAIL = process.env.MOCK_OIDC_EMAIL ?? 'admin@example.com'
const NAME = process.env.MOCK_OIDC_NAME ?? 'Mock Admin'
const KID = 'mock-oidc-key-1'
const ISSUER = `http://${HOST}:${PORT}/`
const TOKEN_TTL = 600

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const { kty, n, e } = publicKey.export({ format: 'jwk' })
const JWKS = {
  keys: [{ kty, n, e, use: 'sig', alg: 'RS256', kid: KID }],
}

/** code -> nonce。token 请求里没有 state，只能靠 code 找回 nonce。 */
const pendingNonces = new Map()

const b64u = (value) => Buffer.from(value).toString('base64url')

function signIdToken(claims) {
  const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KID }))
  const payload = b64u(JSON.stringify(claims))
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey)
  return `${header}.${payload}.${signature.toString('base64url')}`
}

function json(res, status, body) {
  const raw = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': raw.length,
  })
  res.end(raw)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      // 本地 mock，不需要处理大请求体
      if (size > 64 * 1024) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function handleAuthorize(url, res) {
  const redirectUri = url.searchParams.get('redirect_uri')
  if (!redirectUri) {
    return json(res, 400, { error: 'invalid_request', detail: 'missing redirect_uri' })
  }

  const state = url.searchParams.get('state') ?? ''
  const code = `mock-code-${Math.random().toString(36).slice(2, 10)}`

  const nonce = url.searchParams.get('nonce')
  if (nonce) {
    pendingNonces.set(code, nonce)
    // 防止长时间运行后无限增长：只留最近 100 条
    if (pendingNonces.size > 100) {
      pendingNonces.delete(pendingNonces.keys().next().value)
    }
  }

  const location = new URL(redirectUri)
  location.searchParams.set('code', code)
  if (state) location.searchParams.set('state', state)

  res.writeHead(302, { Location: location.toString(), 'Content-Length': 0 })
  res.end()
}

async function handleToken(req, res) {
  const raw = await readBody(req)
  const form = new URLSearchParams(raw)

  if (form.get('grant_type') !== 'authorization_code') {
    return json(res, 400, { error: 'unsupported_grant_type' })
  }

  const code = form.get('code')
  if (!code) return json(res, 400, { error: 'invalid_request' })

  const now = Math.floor(Date.now() / 1000)
  const claims = {
    iss: ISSUER,
    sub: SUB,
    aud: form.get('client_id') ?? 'mock-client',
    iat: now,
    exp: now + TOKEN_TTL,
    email: EMAIL,
    name: NAME,
    preferred_username: NAME,
  }

  const nonce = pendingNonces.get(code)
  if (nonce) {
    claims.nonce = nonce
    pendingNonces.delete(code)
  }

  json(res, 200, {
    access_token: `mock-access-${Math.random().toString(36).slice(2)}`,
    token_type: 'Bearer',
    expires_in: TOKEN_TTL,
    id_token: signIdToken(claims),
    scope: 'openid email profile',
  })
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER)
  const path = url.pathname
  const method = req.method

  try {
    if (method === 'GET' && path === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      return res.end('ok')
    }

    if (method === 'GET' && path === '/.well-known/openid-configuration') {
      return json(res, 200, {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}application/o/authorize/`,
        token_endpoint: `${ISSUER}application/o/token/`,
        userinfo_endpoint: `${ISSUER}application/o/userinfo/`,
        jwks_uri: `${ISSUER}application/o/jwks/`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        scopes_supported: ['openid', 'email', 'profile'],
      })
    }

    if (method === 'GET' && path === '/application/o/jwks/') {
      return json(res, 200, JWKS)
    }

    if (method === 'GET' && path === '/application/o/userinfo/') {
      return json(res, 200, {
        sub: SUB,
        email: EMAIL,
        name: NAME,
        preferred_username: NAME,
      })
    }

    if (method === 'GET' && path === '/application/o/authorize/') {
      return handleAuthorize(url, res)
    }

    if (method === 'POST' && path === '/application/o/token/') {
      return await handleToken(req, res)
    }

    json(res, 404, { error: 'not_found', path })
  } catch (error) {
    console.error('[mock-oidc] 处理请求失败:', error)
    if (!res.headersSent) json(res, 500, { error: 'server_error' })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[mock-oidc] 已启动 http://${HOST}:${PORT}  sub=${SUB}`)
  console.log('[mock-oidc] 后端需要指向它的环境变量：')
  for (const [key, value] of [
    ['OIDC_AUTHORIZATION_ENDPOINT', `${ISSUER}application/o/authorize/`],
    ['OIDC_TOKEN_ENDPOINT', `${ISSUER}application/o/token/`],
    ['OIDC_USER_ENDPOINT', `${ISSUER}application/o/userinfo/`],
    ['OIDC_JWKS_ENDPOINT', `${ISSUER}application/o/jwks/`],
    ['OIDC_SIGN_ALGO', 'RS256'],
  ]) {
    console.log(`[mock-oidc]   ${key}=${value}`)
  }
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
