// Deprecated versions and routes: `Deprecation` (RFC 9745), `Sunset` (RFC 8594) and `Link` response headers.
//
// $ bun --watch ./examples/deprecation.ts
// $ curl -i localhost:3000/v1/users          -> 410 Gone (v1 is past its sunset)
// $ curl -i localhost:3000/v2/users          -> 200 with Deprecation, Sunset and Link headers
// $ curl -i localhost:3000/v3/users/search   -> 200 with a Deprecation header for this route only
// $ curl -i localhost:3000/users             -> 200 from v3, no deprecation headers

import { Hono } from 'hono'

import { deprecated, versioning } from '../src'

const users = [{ name: 'Ada' }]

const v1 = new Hono().get('/users', (context) => context.json(users))
const v2 = new Hono().get('/users', (context) => context.json({ data: users }))
const v3 = new Hono()
  .get('/users', (context) => context.json({ data: users, total: users.length }))
  // A single deprecated route. `true` means deprecated without a known date.
  .get('/users/search', deprecated({ deprecatedAt: true }), (context) => context.json({ data: users }))

const app = versioning({
  versions: { v1, v2, v3 },
  defaultVersion: 'v3',
  deprecations: {
    v1: {
      deprecatedAt: new Date('2025-01-01'),
      sunsetAt: new Date('2026-01-01'),
      // Answer with 410 Gone after the sunset, through the strategy's `onError` (`reason: 'sunset'`).
      afterSunset: 'gone',
    },
    v2: {
      deprecatedAt: new Date('2026-09-01'),
      sunsetAt: new Date('2027-09-01'),
      link: 'https://docs.example.com/migrate-to-v3', // Link: <...>; rel="deprecation"
      onDeprecated: (context, info) => {
        console.warn(`Deprecated ${info.version} called: ${context.req.method} ${context.req.path}`)
      },
    },
  },
})

export default app
