// Media type versioning: all versions share the same paths, a vendor media type in `Accept` picks one.
//
// $ bun --watch ./examples/media-type.ts
// $ curl localhost:3000/users -H 'Accept: application/vnd.example.v1+json'   -> [{"name":"Ada"}]
// $ curl localhost:3000/users -H 'Accept: application/vnd.example.v2+json'   -> {"data":[{"name":"Ada"}],"total":1}
// $ curl localhost:3000/users                                                -> v2 response (default version)
// $ curl localhost:3000/users -H 'Accept: application/vnd.example.v3+json'   -> 400 Unknown API version 'v3'
//
// Responses carry `Vary: Accept`, so caches store one response per version.

import { showRoutes } from 'hono/dev'
import { hc } from 'hono/client'
import { Hono } from 'hono'

import { versioning } from '../src'

const users = [{ name: 'Ada' }]

const v1 = new Hono().get('/users', (context) => context.json(users))
const v2 = new Hono().get('/users', (context) => context.json({ data: users, total: users.length }))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  // Matches `application/vnd.example.<version>`, with any `+json` / `+xml` suffix.
  strategy: { type: 'mediaType', vendor: 'example' },
})

showRoutes(app)

export type App = typeof app

// The client requires an `Accept` header that contains the vendor media type of registered version.
// Other media types may be listed around it:
// `await client.users.$get({ header: { Accept: 'application/vnd.example.v1+json' } })`
// `await client.users.$get({ header: { Accept: 'application/json, application/vnd.example.v1+json;q=0.9' } })`
export const client = hc<App>('http://localhost:3000')

export default app
