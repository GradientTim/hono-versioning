import { describe, expect, mock, test } from 'bun:test'

import { inspectRoutes } from 'hono/dev'
import { Hono } from 'hono'

import { versioning, type VersionErrorInfo } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps, json } from './helpers'

describe('aliases', () => {
  test('throws when an alias has the same name as a version', () => {
    const { v1, v2 } = createVersionApps()

    expect(() => versioning({ versions: { v1, v2 }, defaultVersion: 'v2', aliases: { v1: 'v2' } })).toThrow(
      "Alias 'v1' cannot be used as it has the same name as a registered version."
    )
  })

  test('throws when an alias points to an unregistered version', () => {
    const { v1, v2 } = createVersionApps()

    expect(() => versioning({ versions: { v1, v2 }, defaultVersion: 'v2', aliases: { latest: 'v3' as 'v2' } })).toThrow(
      "Alias 'latest' cannot point to version 'v3' as it is not registered."
    )
    expect(() =>
      versioning({ versions: { v1, v2 }, defaultVersion: 'v2', aliases: { latest: 'toString' as 'v2' } })
    ).toThrow("Alias 'latest' cannot point to version 'toString' as it is not registered.")
  })
})

describe('aliases with the uri strategy', () => {
  const { v1, v2 } = createVersionApps()
  const app = versioning({
    versions: { v1, v2 },
    defaultVersion: 'v2',
    aliases: { latest: 'v2', stable: 'v1' },
  })

  test('serves the aliased version under the alias path', async () => {
    expect(await json(await app.request('/latest/posts'))).toEqual({ version: 2, posts: [] })
    expect(await json(await app.request('/stable/users'))).toEqual({ version: 1 })

    const created = await app.request('/stable/users', { method: 'POST' })
    expect(created.status).toBe(HttpStatus.CREATED)
  })

  test('does not serve routes the aliased version lacks', async () => {
    expect((await app.request('/stable/posts')).status).toBe(HttpStatus.NOT_FOUND)
  })

  test('mounts alias routes through new handlers', () => {
    const handlers = new Set(v1.routes.map((route) => route.handler))
    const aliasRoutes = app.routes.filter((route) => route.path.startsWith('/stable/'))

    expect(aliasRoutes.length).toBeGreaterThan(0)
    expect(aliasRoutes.some((route) => handlers.has(route.handler))).toBe(false)
  })

  test('exposes the aliased version when valid versions are exposed', async () => {
    const exposed = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { stable: 'v1' },
      exposeVersion: { exposeAtValidVersion: true },
    })

    expect((await exposed.request('/stable/users')).headers.get('X-API-Version')).toBe('v1')
    expect((await app.request('/stable/users')).headers.get('X-API-Version')).toBeNull()
  })

  test('works when mounted inside another app', async () => {
    const root = new Hono().route('/api', app)

    expect(await json(await root.request('/api/stable/users'))).toEqual({ version: 1 })
  })
})

describe('aliases with selector strategies', () => {
  const { v1, v2 } = createVersionApps()
  const versions = { v1, v2 }
  const aliases = { stable: 'v1' } as const

  test('header', async () => {
    const app = versioning({ versions, defaultVersion: 'v2', aliases, strategy: { type: 'header' } })
    const response = await app.request('/users', { headers: { 'X-API-Version': 'stable' } })

    expect(await json(response)).toEqual({ version: 1 })
    expect(response.headers.get('Vary')).toBe('X-API-Version')
  })

  test('query', async () => {
    const app = versioning({ versions, defaultVersion: 'v2', aliases, strategy: { type: 'query' } })

    expect(await json(await app.request('/users?version=stable'))).toEqual({ version: 1 })
  })

  test('mediaType', async () => {
    const vendor = versioning({
      versions,
      defaultVersion: 'v2',
      aliases,
      strategy: { type: 'mediaType', vendor: 'ex' },
    })
    const parameter = versioning({
      versions,
      defaultVersion: 'v2',
      aliases,
      strategy: { type: 'mediaType', parameter: 'version' },
    })

    const vendorResponse = await vendor.request('/users', { headers: { Accept: 'application/vnd.ex.stable+json' } })
    const parameterResponse = await parameter.request('/users', {
      headers: { Accept: 'application/json; version=stable' },
    })

    expect(await json(vendorResponse)).toEqual({ version: 1 })
    expect(await json(parameterResponse)).toEqual({ version: 1 })
  })

  test('subdomain', async () => {
    const app = versioning({
      versions,
      defaultVersion: 'v2',
      aliases,
      strategy: { type: 'subdomain', baseDomain: 'api.example.com' },
    })

    expect(await json(await app.request('http://stable.api.example.com/users'))).toEqual({ version: 1 })
  })

  test('exposes the aliased version, not the alias', async () => {
    const app = versioning({
      versions,
      defaultVersion: 'v2',
      aliases,
      strategy: { type: 'header' },
      exposeVersion: { exposeAtValidVersion: true },
    })
    const response = await app.request('/users', { headers: { 'X-API-Version': 'stable' } })

    expect(response.headers.get('X-API-Version')).toBe('v1')
  })

  test('only lists registered versions as available', async () => {
    const onError = mock((context, _info: VersionErrorInfo) => context.text('unknown', HttpStatus.BAD_REQUEST))
    const app = versioning({ versions, defaultVersion: 'v2', aliases, strategy: { type: 'header', onError } })

    const response = await app.request('/users', { headers: { 'X-API-Version': 'v3' } })
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(onError.mock.calls[0]?.[1].available).toEqual(['v1', 'v2'])
  })

  test('does not register extra routes', () => {
    const app = versioning({ versions, defaultVersion: 'v2', aliases, strategy: { type: 'header' } })
    const plain = versioning({ versions, defaultVersion: 'v2', strategy: { type: 'header' } })

    expect(inspectRoutes(app)).toEqual(inspectRoutes(plain))
  })
})
