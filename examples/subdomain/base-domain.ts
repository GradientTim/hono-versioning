// Base domain: why `baseDomain` should be set when your API itself lives on a subdomain.
//
// Without `baseDomain`, the version is the first label of a host with at least three labels.
// So the API host `api.example.com` is read as version `api`.
// With `baseDomain`, only the label right in front of it counts.
// Hosts outside the base domain never resolve to a version and fall back to the default.
//
// $ bun ./examples/subdomain/base-domain.ts
// > v1.example.com                 without: 200 v1                             with: 200 v2
// > api.example.com                without: 400 Unknown API version 'api'      with: 200 v2
// > v1.api.example.com             without: 200 v1                             with: 200 v1
// > internal.v1.api.example.com    without: 400 Unknown API version 'internal' with: 200 v1
// > v1.api.example.com.evil.org    without: 200 v1                             with: 200 v2

import { Hono } from 'hono'

import { versioning } from '../../src'

const HOST_COLUMN_WIDTH = 30
const RESULT_COLUMN_WIDTH = 43

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const withoutBaseDomain = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'subdomain' },
})
const withBaseDomain = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'subdomain', baseDomain: 'api.example.com' },
})

const hosts = [
  'v1.example.com',
  'api.example.com',
  'v1.api.example.com',
  'internal.v1.api.example.com',
  'v1.api.example.com.evil.org',
]

for (const host of hosts) {
  const without = await withoutBaseDomain.request(`http://${host}/users`)
  const withBase = await withBaseDomain.request(`http://${host}/users`)
  console.log(
    '>',
    host.padEnd(HOST_COLUMN_WIDTH),
    `without: ${without.status} ${await without.text()}`.padEnd(RESULT_COLUMN_WIDTH),
    `with: ${withBase.status} ${await withBase.text()}`
  )
}
