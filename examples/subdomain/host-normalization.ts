// Host normalization: the `Host` header is cleaned up before the version is read from it.
//
// Ports, casing and a trailing FQDN dot are ignored. IP addresses never resolve to a version.
//
// $ bun ./examples/subdomain/host-normalization.ts
// > v1.api.example.com:8080        200 v1
// > V1.API.Example.COM             200 v1
// > v1.api.example.com.            200 v1
// > api.example.com:8080           200 v2
// > 127.0.0.1:3000                 200 v2
// > [::1]:3000                     200 v2

import { Hono } from 'hono'

import { versioning } from '../../src'

const HOST_COLUMN_WIDTH = 30

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'subdomain', baseDomain: 'api.example.com' },
})

const hosts = [
  'v1.api.example.com:8080',
  'V1.API.Example.COM',
  'v1.api.example.com.',
  'api.example.com:8080',
  '127.0.0.1:3000',
  '[::1]:3000',
]

for (const host of hosts) {
  const res = await app.request('/users', { headers: { Host: host } })
  console.log('>', host.padEnd(HOST_COLUMN_WIDTH), res.status, await res.text())
}
