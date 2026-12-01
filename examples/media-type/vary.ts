// Vary header: media type versioning adds `Vary: Accept` so caches store one response per version.
//
// Values the version app sets itself are kept, `Accept` is appended.
//
// $ bun ./examples/media-type/vary.ts
// > application/vnd.example.v1+json -> v1 | Vary: Accept
// > application/vnd.example.v2+json -> v2 | Vary: Accept-Encoding, Accept

import { Hono } from 'hono'

import { versioning } from '../../src'

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => {
  context.header('Vary', 'Accept-Encoding')
  return context.text('v2')
})

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'mediaType', vendor: 'example' },
})

for (const accept of ['application/vnd.example.v1+json', 'application/vnd.example.v2+json']) {
  const res = await app.request('/users', { headers: { Accept: accept } })
  console.log('>', accept, '->', await res.text(), '| Vary:', res.headers.get('Vary'))
}
