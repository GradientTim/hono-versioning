// Version aliases: extra names that resolve to a registered version, e.g. `latest` and `stable`.
//
// $ bun --watch ./examples/aliases.ts
// $ curl localhost:3000/latest/users   -> v3 response
// $ curl localhost:3000/stable/users   -> v2 response
// $ curl localhost:3000/v1/users       -> v1 response
// $ curl localhost:3000/users          -> v2 response (default version)
//
// Aliases work with every strategy, e.g. `X-API-Version: latest` or `?version=stable`.

import { showRoutes } from 'hono/dev'
import { hc } from 'hono/client'
import { Hono } from 'hono'

import { versioning } from '../src'

const users = [{ name: 'Ada' }]

const v1 = new Hono().get('/users', (context) => context.json(users))
const v2 = new Hono().get('/users', (context) => context.json({ data: users }))
const v3 = new Hono().get('/users', (context) => context.json({ data: users, total: users.length }))

const app = versioning({
  versions: { v1, v2, v3 },
  defaultVersion: 'v2',
  // Values must be registered version keys, names must not clash with one.
  aliases: { latest: 'v3', stable: 'v2' },
})

showRoutes(app)

export type App = typeof app

// The client knows the aliases: `await client.latest.users.$get()`
export const client = hc<App>('http://localhost:3000')

export default app
