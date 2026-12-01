// Strict default: reject requests without a version subdomain instead of serving the default version.
//
// With `redirectDefault: false`, a host without a version goes to `onError` with reason `missing`.
// That is the base domain itself, or any host outside it. Unknown subdomains use reason `unknown`.
//
// $ bun ./examples/subdomain/strict-default.ts
// > v1.api.example.com             200 v1
// > api.example.com                400 {"error":"missing_version","hint":"use one of v1.api.example.com, v2.api.example.com"}
// > v3.api.example.com             400 {"error":"unknown_version","requested":"v3"}
// > other.org                      400 {"error":"missing_version","hint":"use one of v1.api.example.com, v2.api.example.com"}

import { Hono } from 'hono'

import { HttpStatus } from '~/constants.ts'

import { versioning } from '../../src'

const HOST_COLUMN_WIDTH = 30

const baseDomain = 'api.example.com'

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: {
    type: 'subdomain',
    baseDomain,
    redirectDefault: false,
    onError: (context, info) => {
      if (info.reason === 'missing') {
        const hosts = info.available.map((version) => `${version}.${baseDomain}`).join(', ')
        return context.json({ error: 'missing_version', hint: `use one of ${hosts}` }, HttpStatus.BAD_REQUEST)
      }
      if (info.reason === 'unknown') {
        return context.json({ error: 'unknown_version', requested: info.raw }, HttpStatus.BAD_REQUEST)
      }
      return context.json({ error: 'sunset_version', version: info.version }, HttpStatus.GONE)
    },
  },
})

for (const host of ['v1.api.example.com', 'api.example.com', 'v3.api.example.com', 'other.org']) {
  const res = await app.request(`http://${host}/users`)
  console.log('>', host.padEnd(HOST_COLUMN_WIDTH), res.status, await res.text())
}
