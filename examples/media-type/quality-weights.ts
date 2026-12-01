// Quality weights: `Accept` may list several media types, the one with the highest `q` that carries a version wins.
//
// Entries with equal weight keep their order, entries without a version are skipped and `q=0` means "not acceptable".
//
// $ bun ./examples/media-type/quality-weights.ts
// > application/vnd.example.v1+json, application/vnd.example.v2+json            200 v1
// > application/vnd.example.v1+json;q=0.5, application/vnd.example.v2+json      200 v2
// > application/json, application/vnd.example.v1+json;q=0.1                     200 v1
// > application/vnd.example.v1+json;q=0                                         200 v2
// > */*                                                                         200 v2

import { Hono } from 'hono'

import { versioning } from '../../src'

const ACCEPT_COLUMN_WIDTH = 75

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'mediaType', vendor: 'example' },
})

const accepts = [
  'application/vnd.example.v1+json, application/vnd.example.v2+json',
  'application/vnd.example.v1+json;q=0.5, application/vnd.example.v2+json',
  'application/json, application/vnd.example.v1+json;q=0.1',
  'application/vnd.example.v1+json;q=0',
  '*/*',
]

for (const accept of accepts) {
  const res = await app.request('/users', { headers: { Accept: accept } })
  console.log('>', accept.padEnd(ACCEPT_COLUMN_WIDTH), res.status, await res.text())
}
