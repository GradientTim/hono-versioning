// Subdomain versioning: all versions share the same paths, the subdomain in front of `baseDomain` picks one.
//
// $ bun --watch ./examples/subdomain.ts
// $ curl v1.localhost:3000/users   -> [{"name":"Ada"}]
// $ curl v2.localhost:3000/users   -> {"data":[{"name":"Ada"}],"total":1}
// $ curl localhost:3000/users      -> v2 response (no subdomain, default version)
// $ curl v3.localhost:3000/users   -> 400 Unknown API version 'v3'
//
// Curl resolves `*.localhost` to 127.0.0.1 on its own. For other clients, send the host explicitly:
// $ curl localhost:3000/users -H 'Host: v1.localhost:3000'

import { showRoutes } from 'hono/dev'
import { Hono } from 'hono'

import { versioning } from '../src'

const users = [{ name: 'Ada' }]

const v1 = new Hono().get('/users', (context) => context.json(users))
const v2 = new Hono().get('/users', (context) => context.json({ data: users, total: users.length }))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  // In production this is your API host, e.g. `api.example.com` for `v1.api.example.com`.
  strategy: { type: 'subdomain', baseDomain: 'localhost' },
})

showRoutes(app)

export type App = typeof app

export default app
