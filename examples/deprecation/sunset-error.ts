// Custom response for a sunset version: with `afterSunset: 'gone'`, the strategy's `onError` is called with
// `reason: 'sunset'` once `sunsetAt` has passed. This works with every strategy, including `uri`.
//
// $ bun ./examples/deprecation/sunset-error.ts
// GET /v1/users -> 410 {"error":"version_sunset","version":"v1","sunsetAt":"2026-01-01T00:00:00.000Z","use":"v2"}
// GET /v2/users -> 200 {"data":[{"name":"Ada"}]}

import { Hono } from 'hono'

import { HttpStatus } from '~/constants.ts'

import { versioning } from '../../src'

const v1 = new Hono().get('/users', (context) => context.json([{ name: 'Ada' }]))
const v2 = new Hono().get('/users', (context) => context.json({ data: [{ name: 'Ada' }] }))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: {
    type: 'uri',
    onError: (context, info) =>
      context.json(
        { error: 'version_sunset', version: info.version, sunsetAt: info.sunsetAt, use: 'v2' },
        HttpStatus.GONE
      ),
  },
  deprecations: {
    v1: {
      deprecatedAt: new Date('2025-01-01'),
      sunsetAt: new Date('2026-01-01'),
      link: 'https://docs.example.com/migrate-to-v2',
      afterSunset: 'gone',
    },
  },
})

for (const path of ['/v1/users', '/v2/users']) {
  const res = await app.request(path)
  console.log(`GET ${path} ->`, res.status, await res.text())
}
