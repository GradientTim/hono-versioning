import { describe, expect, mock, test } from 'bun:test'

import { inspectRoutes } from 'hono/dev'
import { hc } from 'hono/client'
import { Hono } from 'hono'

import { versioning, type SelectorVersioningStrategy, type VersionErrorInfo } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps, json } from './helpers'

type App = Hono<any, any, any>

interface SendOptions {
  /** Version to send; nothing is sent when omitted. */
  version?: string
  /** Header or query name to send the version in; defaults to the strategy's default name. */
  name?: string
  init?: RequestInit
}

interface SelectorCase {
  /** Strategies that work with only `{ type }`; `mediaType` needs a vendor or parameter and is tested below. */
  type: 'header' | 'query'
  defaultName: string
  /** Sends a request with the version in the header or query parameter. */
  send: (app: App, path: string, options?: SendOptions) => Promise<Response>
  /** Builds the strategy option with a custom header or query name. */
  named: (name: string) => SelectorVersioningStrategy
}

const cases: SelectorCase[] = [
  {
    type: 'header',
    defaultName: 'X-API-Version',
    send: async (app, path, { version, name = 'X-API-Version', init = {} }: SendOptions = {}) => {
      const headers = new Headers(init.headers)
      if (version !== undefined) {
        headers.set(name, version)
      }
      return app.request(path, { ...init, headers })
    },
    named: (headerName) => ({ type: 'header', headerName }),
  },
  {
    type: 'query',
    defaultName: 'version',
    send: async (app, path, { version, name = 'version', init = {} }: SendOptions = {}) => {
      if (version === undefined) {
        return app.request(path, init)
      }
      return app.request(`${path}?${new URLSearchParams({ [name]: version })}`, init)
    },
    named: (queryName) => ({ type: 'query', queryName }),
  },
]

function build(strategy: SelectorVersioningStrategy, defaultVersion: 'v1' | 'v2' = 'v2'): App {
  const { v1, v2 } = createVersionApps()
  return versioning({ versions: { v1, v2 } as Record<'v1' | 'v2', App>, defaultVersion, strategy })
}

describe.each(cases)('$type strategy', ({ type, defaultName, send, named }) => {
  test('selects the requested version', async () => {
    const app = build({ type })

    expect(await json(await send(app, '/users', { version: 'v1' }))).toEqual({ version: 1 })
    expect(await json(await send(app, '/users', { version: 'v2' }))).toEqual({ version: 2 })
  })

  test('only accepts the exact version key', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('unknown', HttpStatus.BAD_REQUEST))
    const app = build({ type, onError })

    expect((await send(app, '/users', { version: '1' })).status).toBe(HttpStatus.BAD_REQUEST)
    expect(onError.mock.calls[0]?.[1]).toMatchObject({ reason: 'unknown', raw: '1' })
  })

  test('uses the default version when none is sent', async () => {
    expect(await json(await send(build({ type }, 'v1'), '/users'))).toEqual({ version: 1 })
    expect(await json(await send(build({ type }, 'v2'), '/users'))).toEqual({ version: 2 })
  })

  test('supports other methods and status codes', async () => {
    const app = build({ type })

    const response = await send(app, '/users', { version: 'v1', init: { method: 'POST' } })
    expect(response.status).toBe(HttpStatus.CREATED)
    expect(await json(response)).toEqual({ version: 1, created: true })
  })

  test('returns 404 for routes the selected version does not define', async () => {
    const app = build({ type })

    expect((await send(app, '/posts', { version: 'v1' })).status).toBe(HttpStatus.NOT_FOUND)
    expect((await send(app, '/posts', { version: 'v2' })).status).toBe(HttpStatus.OK)
    expect((await send(app, '/users', { version: 'v2', init: { method: 'POST' } })).status).toBe(HttpStatus.NOT_FOUND)
  })

  test('uses the not found handler of the selected version', async () => {
    const v1 = new Hono().get('/users', (context) => context.text('v1'))
    v1.notFound((context) => context.text('v1 not found', HttpStatus.NOT_FOUND))
    const v2 = new Hono().get('/users', (context) => context.text('v2'))
    v2.notFound((context) => context.text('v2 not found', HttpStatus.NOT_FOUND))
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type } })

    expect(await (await send(app, '/missing', { version: 'v1' })).text()).toBe('v1 not found')
    expect(await (await send(app, '/missing')).text()).toBe('v2 not found')
  })

  test('responds 400 for a missing version when redirectDefault is false', async () => {
    const app = build({ type, redirectDefault: false })

    const response = await send(app, '/users')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe(`Missing API version (${defaultName})`)
  })

  test('responds 400 for an unknown version', async () => {
    const app = build({ type })

    const response = await send(app, '/users', { version: 'v9' })
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe(`Unknown API version 'v9'`)
  })

  test('reads the version from a custom name', async () => {
    const app = build(named('api'))

    expect(await json(await send(app, '/users', { version: 'v1', name: 'api' }))).toEqual({ version: 1 })
    // The default name is ignored, so this falls back to the default version.
    expect(await json(await send(app, '/users', { version: 'v1', name: defaultName }))).toEqual({ version: 2 })
  })

  test('calls onError with details for unknown versions', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('custom', HttpStatus.IM_A_TEAPOT))
    const app = build({ type, onError })

    const response = await send(app, '/users', { version: 'v9' })
    expect(response.status).toBe(HttpStatus.IM_A_TEAPOT)
    expect(await response.text()).toBe('custom')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'unknown',
      raw: 'v9',
      strategy: type,
      name: defaultName,
      available: ['v1', 'v2'],
    })
  })

  test('calls onError with details for missing versions', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('custom', HttpStatus.BAD_REQUEST))
    const app = build({ ...named('api'), redirectDefault: false, onError })

    await send(app, '/users')
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'missing',
      strategy: type,
      name: 'api',
      available: ['v1', 'v2'],
    })
  })

  test('calls onError for unknown paths too', async () => {
    const onError = mock((context) => context.text('custom', HttpStatus.BAD_REQUEST))
    const app = build({ type, onError })

    expect((await send(app, '/missing', { version: 'v9' })).status).toBe(HttpStatus.BAD_REQUEST)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  test('registers the real routes of all versions', () => {
    const app = build({ type })

    const routes = inspectRoutes(app)
      .filter((route) => !route.isMiddleware)
      .map(({ method, path }) => `${method} ${path}`)
    expect(routes).toEqual(['GET /users', 'POST /users', 'GET /posts'])
  })

  test('runs middleware of the selected version app', async () => {
    const v1 = new Hono()
      .use('*', async (context, next) => {
        await next()
        context.header('X-Served-By', 'v1')
      })
      .get('/users', (context) => context.text('ok'))
    const v2 = new Hono().get('/users', (context) => context.text('ok'))
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type } })

    expect((await send(app, '/users', { version: 'v1' })).headers.get('X-Served-By')).toBe('v1')
    expect((await send(app, '/users', { version: 'v2' })).headers.get('X-Served-By')).toBeNull()
  })

  test('passes env and execution context through to version apps', async () => {
    const executionCtx = { waitUntil() {}, passThroughOnException() {}, props: {} }
    const v1 = new Hono<{ Bindings: { NAME: string } }>().get('/info', (context) =>
      context.json({ name: context.env.NAME, sameCtx: context.executionCtx === executionCtx })
    )
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', strategy: { type } })

    const response = await app.request('/info', {}, { NAME: 'bound' }, executionCtx)
    expect(await json(response)).toEqual({ name: 'bound', sameCtx: true })
  })
})

describe('header strategy', () => {
  test('matches the header name case-insensitively', async () => {
    const app = build({ type: 'header' })

    const response = await app.request('/users', { headers: { 'x-api-version': 'v1' } })
    expect(await json(response)).toEqual({ version: 1 })
  })
})

describe('header strategy Vary', () => {
  const send = (app: App, path: string, version?: string) => {
    const headers = new Headers()
    if (version !== undefined) {
      headers.set('X-API-Version', version)
    }
    return app.request(path, { headers })
  }

  test('is set on version responses', async () => {
    const app = build({ type: 'header' })

    expect((await send(app, '/users', 'v1')).headers.get('Vary')).toBe('X-API-Version')
    // The default version is picked because of the missing header, so it varies too.
    expect((await send(app, '/users')).headers.get('Vary')).toBe('X-API-Version')
  })

  test('uses the custom header name', async () => {
    const app = build({ type: 'header', headerName: 'Accept-Version' })

    const response = await app.request('/users', { headers: { 'Accept-Version': 'v1' } })
    expect(response.headers.get('Vary')).toBe('Accept-Version')
  })

  test('is set on not found responses of the selected version', async () => {
    const app = build({ type: 'header' })

    const response = await send(app, '/missing', 'v1')
    expect(response.status).toBe(HttpStatus.NOT_FOUND)
    expect(response.headers.get('Vary')).toBe('X-API-Version')
  })

  test('keeps the Vary values of the version app', async () => {
    const v1 = new Hono().get('/users', (context) => {
      context.header('Vary', 'Accept-Encoding')
      return context.text('v1')
    })
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', strategy: { type: 'header' } })

    expect((await send(app, '/users', 'v1')).headers.get('Vary')).toBe('Accept-Encoding, X-API-Version')
  })

  test('is not duplicated when the version app already varies on it', async () => {
    const v1 = new Hono().get('/users', (context) => {
      context.header('Vary', 'x-api-version')
      return context.text('v1')
    })
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', strategy: { type: 'header' } })

    expect((await send(app, '/users', 'v1')).headers.get('Vary')).toBe('x-api-version')
  })

  test('is set when the default error handler throws', async () => {
    const app = build({ type: 'header' })

    const response = await send(app, '/users', 'v9')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(response.headers.get('Vary')).toBe('X-API-Version')
  })

  test('is set once when onError builds the response from the context', async () => {
    const app = build({ type: 'header', onError: (context) => context.json({ error: true }, HttpStatus.BAD_REQUEST) })

    expect((await send(app, '/users', 'v9')).headers.get('Vary')).toBe('X-API-Version')
  })

  test('is set when onError returns a plain Response', async () => {
    const app = build({ type: 'header', onError: () => new Response('custom', { status: HttpStatus.BAD_REQUEST }) })

    expect((await send(app, '/users', 'v9')).headers.get('Vary')).toBe('X-API-Version')
  })
})

describe('query strategy Vary', () => {
  test('is not set because the version is part of the URL', async () => {
    const app = build({ type: 'query' })

    expect((await app.request('/users?version=v1')).headers.get('Vary')).toBeNull()
    expect((await app.request('/users?version=v9')).headers.get('Vary')).toBeNull()
  })
})

describe('mediaType strategy', () => {
  const vendor: SelectorVersioningStrategy = { type: 'mediaType', vendor: 'example' }
  const parameter: SelectorVersioningStrategy = { type: 'mediaType', parameter: 'version' }

  const send = (app: App, path: string, accept?: string) => {
    if (accept === undefined) {
      return app.request(path)
    }
    return app.request(path, { headers: { Accept: accept } })
  }

  test('selects the version from a vendor media type', async () => {
    const app = build(vendor)

    expect(await json(await send(app, '/users', 'application/vnd.example.v1+json'))).toEqual({ version: 1 })
    expect(await json(await send(app, '/users', 'application/vnd.example.v2+json'))).toEqual({ version: 2 })
  })

  test('selects the version from a media type parameter', async () => {
    const app = build(parameter)

    expect(await json(await send(app, '/users', 'application/json; version=v1'))).toEqual({ version: 1 })
    expect(await json(await send(app, '/users', 'application/json; version=v2'))).toEqual({ version: 2 })
  })

  test('picks the highest weighted media type', async () => {
    const app = build(vendor)

    const accept = 'application/vnd.example.v2+json;q=0.5, application/vnd.example.v1+json'
    expect(await json(await send(app, '/users', accept))).toEqual({ version: 1 })
  })

  test('skips media types without a version', async () => {
    const app = build(vendor, 'v2')

    const accept = 'application/json, application/vnd.example.v1+json;q=0.9'
    expect(await json(await send(app, '/users', accept))).toEqual({ version: 1 })
  })

  test('uses the default version when the Accept header carries none', async () => {
    const app = build(vendor, 'v1')

    expect(await json(await send(app, '/users'))).toEqual({ version: 1 })
    expect(await json(await send(app, '/users', 'application/json'))).toEqual({ version: 1 })
    expect(await json(await send(app, '/users', '*/*'))).toEqual({ version: 1 })
  })

  test('ignores the other format', async () => {
    expect(await json(await send(build(vendor), '/users', 'application/json; version=v1'))).toEqual({ version: 2 })
    expect(await json(await send(build(parameter), '/users', 'application/vnd.example.v1+json'))).toEqual({
      version: 2,
    })
  })

  test('supports other methods and status codes', async () => {
    const app = build(vendor)

    const response = await app.request('/users', {
      method: 'POST',
      headers: { Accept: 'application/vnd.example.v1+json' },
    })
    expect(response.status).toBe(HttpStatus.CREATED)
    expect(await json(response)).toEqual({ version: 1, created: true })
  })

  test('responds 400 for a missing version when redirectDefault is false', async () => {
    const app = build({ ...vendor, redirectDefault: false })

    const response = await send(app, '/users', 'application/json')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe('Missing API version (Accept)')
  })

  test('responds 400 for an unknown version', async () => {
    const app = build(vendor)

    const response = await send(app, '/users', 'application/vnd.example.v9+json')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe(`Unknown API version 'v9'`)
  })

  test('works with the typed client', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'mediaType', vendor: 'example' },
    })
    const client = hc<typeof app>('http://localhost', { fetch: app.request })

    const response = await client.users.$get({
      header: { Accept: 'application/json, application/vnd.example.v1+json' },
    })
    expect(await response.json()).toEqual({ version: 1 })
  })

  test('calls onError with details', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('custom', HttpStatus.IM_A_TEAPOT))
    const app = build({ ...parameter, onError })

    const response = await send(app, '/users', 'application/json; version=v9')
    expect(response.status).toBe(HttpStatus.IM_A_TEAPOT)
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'unknown',
      raw: 'v9',
      strategy: 'mediaType',
      name: 'Accept',
      available: ['v1', 'v2'],
    })
  })
})

describe('mediaType strategy Vary', () => {
  const strategy: SelectorVersioningStrategy = { type: 'mediaType', vendor: 'example' }

  test('is set on version responses', async () => {
    const app = build(strategy)

    const response = await app.request('/users', { headers: { Accept: 'application/vnd.example.v1+json' } })
    expect(response.headers.get('Vary')).toBe('Accept')
    // The default version is picked because of the missing version, so it varies too.
    expect((await app.request('/users')).headers.get('Vary')).toBe('Accept')
  })

  test('keeps the Vary values of the version app', async () => {
    const v1 = new Hono().get('/users', (context) => {
      context.header('Vary', 'Accept-Encoding')
      return context.text('v1')
    })
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', strategy })

    expect((await app.request('/users')).headers.get('Vary')).toBe('Accept-Encoding, Accept')
  })

  test('is set when the default error handler throws', async () => {
    const app = build(strategy)

    const response = await app.request('/users', { headers: { Accept: 'application/vnd.example.v9+json' } })
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(response.headers.get('Vary')).toBe('Accept')
  })
})

describe('subdomain strategy', () => {
  const strategy: SelectorVersioningStrategy = { type: 'subdomain', baseDomain: 'api.example.com' }

  test('selects the version from the host', async () => {
    const app = build(strategy)

    expect(await json(await app.request('http://v1.api.example.com/users'))).toEqual({ version: 1 })
    expect(await json(await app.request('http://v2.api.example.com/users'))).toEqual({ version: 2 })
  })

  test('prefers the Host header over the URL', async () => {
    const app = build(strategy)

    const response = await app.request('http://localhost/users', { headers: { Host: 'v1.api.example.com' } })
    expect(await json(response)).toEqual({ version: 1 })
  })

  test('uses the default version without a version subdomain', async () => {
    const app = build(strategy, 'v1')

    expect(await json(await app.request('http://api.example.com/users'))).toEqual({ version: 1 })
    expect(await json(await app.request('http://other.org/users'))).toEqual({ version: 1 })
  })

  test('uses the leftmost label without a base domain', async () => {
    const app = build({ type: 'subdomain' })

    expect(await json(await app.request('http://v1.example.com/users'))).toEqual({ version: 1 })
    expect(await json(await app.request('http://example.com/users'))).toEqual({ version: 2 })
  })

  test('supports other methods and status codes', async () => {
    const app = build(strategy)

    const response = await app.request('http://v1.api.example.com/users', { method: 'POST' })
    expect(response.status).toBe(HttpStatus.CREATED)
    expect(await json(response)).toEqual({ version: 1, created: true })
  })

  test('responds 400 for a missing version when redirectDefault is false', async () => {
    const app = build({ ...strategy, redirectDefault: false })

    const response = await app.request('http://api.example.com/users')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe('Missing API version (Host)')
  })

  test('responds 400 for an unknown version', async () => {
    const app = build(strategy)

    const response = await app.request('http://v9.api.example.com/users')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(await response.text()).toBe(`Unknown API version 'v9'`)
  })

  test('calls onError with details', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('custom', HttpStatus.IM_A_TEAPOT))
    const app = build({ ...strategy, onError })

    const response = await app.request('http://v9.api.example.com/users')
    expect(response.status).toBe(HttpStatus.IM_A_TEAPOT)
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'unknown',
      raw: 'v9',
      strategy: 'subdomain',
      name: 'Host',
      available: ['v1', 'v2'],
    })
  })

  test('does not set Vary because the host is part of the cache key', async () => {
    const app = build(strategy)

    expect((await app.request('http://v1.api.example.com/users')).headers.get('Vary')).toBeNull()
  })
})

describe('subdomain strategy trustForwardedHost', () => {
  const strategy: SelectorVersioningStrategy = {
    type: 'subdomain',
    baseDomain: 'api.example.com',
    trustForwardedHost: true,
  }

  test('reads the version from X-Forwarded-Host', async () => {
    const app = build(strategy)

    const response = await app.request('http://internal:8080/users', {
      headers: { 'X-Forwarded-Host': 'v1.api.example.com' },
    })
    expect(await json(response)).toEqual({ version: 1 })
  })

  test('uses the first entry of a forwarded host list', async () => {
    const app = build(strategy)

    const response = await app.request('http://internal:8080/users', {
      headers: { 'X-Forwarded-Host': 'v1.api.example.com, v2.api.example.com' },
    })
    expect(await json(response)).toEqual({ version: 1 })
  })

  test('falls back to the URL host without X-Forwarded-Host', async () => {
    const app = build(strategy)

    expect(await json(await app.request('http://v1.api.example.com/users'))).toEqual({ version: 1 })
  })

  test('reports X-Forwarded-Host as the name', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('custom', HttpStatus.BAD_REQUEST))
    const app = build({ ...strategy, onError })

    await app.request('http://internal:8080/users', { headers: { 'X-Forwarded-Host': 'v9.api.example.com' } })
    expect(onError.mock.calls[0]?.[1]).toMatchObject({ reason: 'unknown', raw: 'v9', name: 'X-Forwarded-Host' })
  })

  test('is ignored when not enabled', async () => {
    const app = build({ type: 'subdomain', baseDomain: 'api.example.com' })

    const response = await app.request('http://v2.api.example.com/users', {
      headers: { 'X-Forwarded-Host': 'v1.api.example.com' },
    })
    expect(await json(response)).toEqual({ version: 2 })
  })
})
