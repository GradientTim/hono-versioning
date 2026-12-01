import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import { versioning, type VersioningStrategy } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps, json } from './helpers'

const selectorStrategies: VersioningStrategy[] = [
  { type: 'header' },
  { type: 'query' },
  { type: 'mediaType', vendor: 'example' },
  { type: 'subdomain' },
]

describe('discovery', () => {
  test('is off by default', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2' })

    expect((await app.request('/versions')).status).toBe(HttpStatus.NOT_FOUND)
  })

  test('lists the versions and the default version at /versions', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: true })

    const response = await app.request('/versions')
    expect(response.status).toBe(HttpStatus.OK)
    expect(await json(response)).toEqual({ default: 'v2', versions: [{ version: 'v1' }, { version: 'v2' }] })
  })

  test('includes aliases and deprecations', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { latest: 'v2', current: 'v2' },
      deprecations: {
        v1: {
          deprecatedAt: new Date('2026-09-01T00:00:00Z'),
          sunsetAt: new Date('2027-03-01T00:00:00Z'),
          link: 'https://docs.example.com/migrate',
          sunsetLink: 'https://docs.example.com/sunset',
        },
      },
      discovery: true,
    })

    expect(await json(await app.request('/versions'))).toEqual({
      default: 'v2',
      versions: [
        {
          version: 'v1',
          deprecatedAt: '2026-09-01T00:00:00.000Z',
          sunsetAt: '2027-03-01T00:00:00.000Z',
          link: 'https://docs.example.com/migrate',
          sunsetLink: 'https://docs.example.com/sunset',
        },
        { version: 'v2', aliases: ['latest', 'current'] },
      ],
    })
  })

  test('uses a custom path', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: { path: '/meta/versions' } })

    expect((await app.request('/meta/versions')).status).toBe(HttpStatus.OK)
    expect((await app.request('/versions')).status).toBe(HttpStatus.NOT_FOUND)
  })

  test('sends the result of transform', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      discovery: { transform: (info) => info.versions.map((version) => version.version) },
    })

    expect(await json(await app.request('/versions'))).toEqual(['v1', 'v2'])
  })

  test('throws when the path does not start with a slash', () => {
    const { v1, v2 } = createVersionApps()

    expect(() => versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: { path: 'versions' } })).toThrow(
      "Discovery path 'versions' must start with '/'."
    )
  })

  test('keeps serving the versions', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: true })

    expect(await json(await app.request('/v1/users'))).toEqual({ version: 1 })
    expect(await json(await app.request('/users'))).toEqual({ version: 2 })
  })
})

describe('discovery with the uri strategy', () => {
  test('throws when the path conflicts with a version', () => {
    const versions = { v1: new Hono(), versions: new Hono() }

    expect(() => versioning({ versions, defaultVersion: 'v1', discovery: true })).toThrow(
      "Discovery path '/versions' cannot be used as it conflicts with version or alias 'versions'."
    )
  })

  test('throws when the path conflicts with an alias', () => {
    const { v1, v2 } = createVersionApps()

    expect(() =>
      versioning({
        versions: { v1, v2 },
        defaultVersion: 'v2',
        aliases: { latest: 'v2' },
        discovery: { path: '/latest' },
      })
    ).toThrow("Discovery path '/latest' cannot be used as it conflicts with version or alias 'latest'.")
  })

  test('throws when the path is inside a version', () => {
    const { v1, v2 } = createVersionApps()

    expect(() =>
      versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: { path: '/v1/versions' } })
    ).toThrow("Discovery path '/v1/versions' cannot be used as it conflicts with version or alias 'v1'.")
  })

  test('takes precedence over a route of the default version', async () => {
    const v1 = new Hono().get('/versions', (context) => context.text('v1'))
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', discovery: true })

    expect(await json(await app.request('/versions'))).toEqual({ default: 'v1', versions: [{ version: 'v1' }] })
    expect(await (await app.request('/v1/versions')).text()).toBe('v1')
  })
})

describe('discovery with selector strategies', () => {
  for (const strategy of selectorStrategies) {
    test(`answers without a version with the ${strategy.type} strategy`, async () => {
      const { v1, v2 } = createVersionApps()
      const app = versioning({
        versions: { v1, v2 },
        defaultVersion: 'v2',
        strategy: { ...strategy, redirectDefault: false },
        discovery: true,
      })

      const response = await app.request('/versions')
      expect(response.status).toBe(HttpStatus.OK)
      expect(await json(response)).toEqual({ default: 'v2', versions: [{ version: 'v1' }, { version: 'v2' }] })
      expect(response.headers.get('Vary')).toBeNull()
    })
  }

  test('takes precedence over a route of a version', async () => {
    const v1 = new Hono().get('/versions', (context) => context.text('v1'))
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', strategy: { type: 'header' }, discovery: true })

    const response = await app.request('/versions', { headers: { 'X-API-Version': 'v1' } })
    expect(await json(response)).toEqual({ default: 'v1', versions: [{ version: 'v1' }] })
  })

  test('allows a version or alias named like the path', async () => {
    const versions = { v1: new Hono(), versions: new Hono() }
    const app = versioning({ versions, defaultVersion: 'v1', strategy: { type: 'query' }, discovery: true })

    expect((await app.request('/versions')).status).toBe(HttpStatus.OK)
  })
})
