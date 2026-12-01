// Tracking usage: `onDeprecated` runs for every request a deprecated version or route still serves.
// Use it to find out who still calls it before turning it off. It may be async, and isn't called once it is gone.
//
// $ bun ./examples/deprecation/on-deprecated.ts
// Deprecated: v1 GET /v1/users (client: legacy-app/1.0)
// Deprecated: v1 GET /v1/users (client: legacy-app/1.0)
// Deprecated: route GET /users/search (client: web/3.2)
// Calls: { "v1 GET /v1/users": 2, "route GET /users/search": 1 }

import { Hono } from 'hono'

import { deprecated, type DeprecationHandler, versioning } from '../../src'

const calls = new Map<string, number>()

// One handler for versions and routes. `info.version` is `undefined` for routes marked with `deprecated()`.
const trackUsage: DeprecationHandler = (context, info) => {
  const key = `${info.version ?? 'route'} ${context.req.method} ${context.req.path}`
  calls.set(key, (calls.get(key) ?? 0) + 1)
  console.log(`Deprecated: ${key} (client: ${context.req.header('User-Agent') ?? 'unknown'})`)
}

const v1 = new Hono().get('/users', (context) => context.json([{ name: 'Ada' }]))
const v2 = new Hono()
  .get('/users', (context) => context.json({ data: [{ name: 'Ada' }] }))
  .get('/users/search', deprecated({ deprecatedAt: true, onDeprecated: trackUsage }), (context) => context.json([]))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  deprecations: {
    v1: { deprecatedAt: new Date('2026-09-01'), onDeprecated: trackUsage },
  },
})

await app.request('/v1/users', { headers: { 'User-Agent': 'legacy-app/1.0' } })
await app.request('/v1/users', { headers: { 'User-Agent': 'legacy-app/1.0' } })
await app.request('/users/search', { headers: { 'User-Agent': 'web/3.2' } })
await app.request('/v2/users') // Not deprecated, not tracked

console.log('Calls:', Object.fromEntries(calls))
