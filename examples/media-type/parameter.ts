// Parameter format: read the version from a media type parameter, e.g. `Accept: application/json; version=v1`.
//
// The media type itself is not checked, only the parameter. The parameter name is matched case-insensitively.
//
// $ bun ./examples/media-type/parameter.ts
// > application/json; version=v1             200 v1
// > text/csv; version=v1                     200 v1
// > application/json; Version=v1             200 v1
// > application/json                         200 v2
// > application/vnd.example.v1+json          200 v2
// > application/json; version=v3             400 Unknown API version 'v3'

import { Hono } from 'hono'

import { versioning } from '../../src'

const ACCEPT_COLUMN_WIDTH = 40

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'mediaType', parameter: 'version' },
})

const accepts = [
  'application/json; version=v1',
  'text/csv; version=v1',
  'application/json; Version=v1',
  'application/json',
  'application/vnd.example.v1+json',
  'application/json; version=v3',
]

for (const accept of accepts) {
  const res = await app.request('/users', { headers: { Accept: accept } })
  console.log('>', accept.padEnd(ACCEPT_COLUMN_WIDTH), res.status, await res.text())
}
