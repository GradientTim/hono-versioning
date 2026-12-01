// Forwarded host: behind a reverse proxy the original host arrives in `X-Forwarded-Host`.
//
// Only enable `trustForwardedHost` when a proxy you control sets or overwrites that header.
// Otherwise any client can pick a version by sending it.
// When the header holds a list, the first (client-facing) entry is used.
// When it is missing, the request URL's hostname is used instead.
//
// $ bun ./examples/subdomain/forwarded-host.ts
// > Host only                        ignored: 200 v1   trusted: 200 v2
// > X-Forwarded-Host                 ignored: 200 v2   trusted: 200 v1
// > X-Forwarded-Host list            ignored: 200 v2   trusted: 200 v1

import { Hono } from 'hono'

import { versioning } from '../../src'

const LABEL_COLUMN_WIDTH = 32
const RESULT_COLUMN_WIDTH = 17

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))

const ignoringProxy = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'subdomain', baseDomain: 'api.example.com' },
})
const trustingProxy = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
  strategy: { type: 'subdomain', baseDomain: 'api.example.com', trustForwardedHost: true },
})

// The proxy talks to the app on an internal host, the client used `v1.api.example.com`.
const cases: [string, Record<string, string>][] = [
  ['Host only', { Host: 'v1.api.example.com' }],
  ['X-Forwarded-Host', { Host: 'app.internal:3000', 'X-Forwarded-Host': 'v1.api.example.com' }],
  [
    'X-Forwarded-Host list',
    { Host: 'app.internal:3000', 'X-Forwarded-Host': 'v1.api.example.com, edge.cdn.example.net' },
  ],
]

for (const [label, headers] of cases) {
  const ignored = await ignoringProxy.request('http://app.internal/users', { headers })
  const trusted = await trustingProxy.request('http://app.internal/users', { headers })
  console.log(
    '>',
    label.padEnd(LABEL_COLUMN_WIDTH),
    `ignored: ${ignored.status} ${await ignored.text()}`.padEnd(RESULT_COLUMN_WIDTH),
    `trusted: ${trusted.status} ${await trusted.text()}`
  )
}
