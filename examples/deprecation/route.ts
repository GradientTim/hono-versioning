// Single deprecated routes: `deprecated()` adds the deprecation headers to one route instead of a whole version.
//
// $ bun ./examples/deprecation/route.ts
// GET /v2/users/search -> 200
//   Deprecation: @1780272000
//   Sunset:      Tue, 01 Jun 2027 00:00:00 GMT
//   Link:        <https://docs.example.com/users-filter>; rel="deprecation", <https://docs.example.com/sunset-policy>; rel="sunset"
// GET /v2/users -> 200
//   Deprecation: null
//   Sunset:      null
//   Link:        null

import { Hono } from 'hono'

import { deprecated, versioning } from '../../src'

const users = [{ name: 'Ada' }]

const v2 = new Hono()
  .get('/users', (context) => context.json(users))
  .get(
    '/users/search',
    deprecated({
      deprecatedAt: new Date('2026-06-01'),
      sunsetAt: new Date('2027-06-01'),
      link: 'https://docs.example.com/users-filter', // Link: <...>; rel="deprecation"
      sunsetLink: 'https://docs.example.com/sunset-policy', // Link: <...>; rel="sunset"
    }),
    (context) => context.json(users)
  )

const app = versioning({ versions: { v2 }, defaultVersion: 'v2' })

for (const path of ['/v2/users/search', '/v2/users']) {
  const res = await app.request(path)
  console.log(`GET ${path} ->`, res.status)
  console.log('  Deprecation:', res.headers.get('Deprecation'))
  console.log('  Sunset:     ', res.headers.get('Sunset'))
  console.log('  Link:       ', res.headers.get('Link'))
}
