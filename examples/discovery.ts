// Discovery endpoint: lists the registered versions, the default version, aliases and deprecations.
//
// $ bun --watch ./examples/discovery.ts
// $ curl localhost:3000/versions
// {"default":"v2","versions":[{"version":"v1","deprecatedAt":"2026-09-01T00:00:00.000Z",...},{"version":"v2","aliases":["latest"]}]}
//
// Pass `discovery: { path, transform }` to change the path or the response body.

import { showRoutes } from 'hono/dev'
import { hc } from 'hono/client'
import { Hono } from 'hono'

import { versioning } from '../src'

const users = [{ name: 'Ada' }]

const v1 = new Hono().get('/users', (context) => context.json(users))
const v2 = new Hono().get('/users', (context) => context.json({ data: users }))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  aliases: { latest: 'v2' },
  deprecations: {
    v1: {
      deprecatedAt: new Date('2026-09-01'),
      sunsetAt: new Date('2027-03-01'),
      link: 'https://docs.example.com/migrate',
    },
  },
  discovery: true,
})

showRoutes(app)

export type App = typeof app

// The client knows the endpoint: `await (await client.versions.$get()).json()`
export const client = hc<App>('http://localhost:3000')

export default app
