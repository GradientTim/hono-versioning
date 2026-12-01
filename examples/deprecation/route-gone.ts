// A deprecated route past its sunset: with `afterSunset: 'gone'`, `deprecated()` throws a 410 `HTTPException`.
//
// The app's `onError` turns it into a custom response. The deprecation headers are kept on it.
// Clients can still find the migration guide. `deprecated()` is a plain Hono middleware, so no `versioning()` needed.
//
// $ bun ./examples/deprecation/route-gone.ts
// GET /users/export -> 410 {"error":"endpoint_gone","message":"This endpoint was sunset on Thu, 01 Jan 2026 00:00:00 GMT"}
//   Sunset: Thu, 01 Jan 2026 00:00:00 GMT
//   Link:   <https://docs.example.com/exports>; rel="deprecation"

import { HTTPException } from 'hono/http-exception'
import { Hono } from 'hono'

import { HttpStatus } from '~/constants.ts'

import { deprecated } from '../../src'

const app = new Hono()
  .get('/users', (context) => context.json([{ name: 'Ada' }]))
  .get(
    '/users/export',
    deprecated({
      deprecatedAt: new Date('2025-01-01'),
      sunsetAt: new Date('2026-01-01'),
      link: 'https://docs.example.com/exports',
      afterSunset: 'gone',
    }),
    (context) => context.text('name\nAda')
  )
  .onError((error, context) => {
    if (error instanceof HTTPException && error.status === HttpStatus.GONE) {
      return context.json({ error: 'endpoint_gone', message: error.message }, HttpStatus.GONE)
    }
    throw error
  })

const res = await app.request('/users/export')
console.log('GET /users/export ->', res.status, await res.text())
console.log('  Sunset:', res.headers.get('Sunset'))
console.log('  Link:  ', res.headers.get('Link'))
