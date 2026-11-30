// Vary header: header-based versioning adds `Vary: X-API-Version` so caches store one response per version.
//
// $ bun ./examples/header/vary.ts
// Body: v1
// Vary Header: X-API-Version

import { Hono } from 'hono'

import { versioning } from '../../src'

const v1 = new Hono().get('/users', (context) => context.text('v1'))
const v2 = new Hono().get('/users', (context) => context.text('v2'))
const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type: 'header' } })

const res = await app.request('/users', { headers: { 'X-API-Version': 'v1' } })
console.log('Body:', await res.text())
console.log('Vary Header:', res.headers.get('Vary'))
