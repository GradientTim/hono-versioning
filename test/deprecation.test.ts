import { describe, expect, mock, test } from 'bun:test'

import { type Context, Hono } from 'hono'

import { deprecated, versioning, type DeprecationInfo, type VersionErrorInfo } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps, json } from './helpers'

const deprecatedAt = new Date('2025-09-01T00:00:00Z')
const pastSunset = new Date('2026-03-01T00:00:00Z')
const futureSunset = new Date('2099-03-01T00:00:00Z')
const MS_PER_SECOND = 1000

const deprecationHeader = `@${deprecatedAt.getTime() / MS_PER_SECOND}`

function deprecationHeaders(response: Response) {
  return {
    deprecation: response.headers.get('Deprecation'),
    sunset: response.headers.get('Sunset'),
    link: response.headers.get('Link'),
  }
}

describe('deprecations validation', () => {
  const { v1, v2 } = createVersionApps()

  test('throws for unregistered versions', () => {
    expect(() =>
      versioning({ versions: { v1, v2 }, defaultVersion: 'v2', deprecations: { v3: { deprecatedAt } } as {} })
    ).toThrow("Version 'v3' cannot be deprecated as it is not registered.")
  })

  test('throws when sunsetAt is before deprecatedAt', () => {
    expect(() =>
      versioning({
        versions: { v1, v2 },
        defaultVersion: 'v2',
        deprecations: { v1: { deprecatedAt: pastSunset, sunsetAt: deprecatedAt } },
      })
    ).toThrow("Deprecation of version 'v1' cannot have 'sunsetAt' before 'deprecatedAt'.")
  })

  test('throws without any date', () => {
    expect(() => versioning({ versions: { v1, v2 }, defaultVersion: 'v2', deprecations: { v1: {} } })).toThrow(
      "Deprecation of version 'v1' requires 'deprecatedAt' or 'sunsetAt'."
    )
  })

  test('throws for afterSunset gone without sunsetAt', () => {
    expect(() => deprecated({ deprecatedAt: true, afterSunset: 'gone' })).toThrow(
      "Deprecation of route cannot use afterSunset 'gone' without 'sunsetAt'."
    )
  })

  test('throws for invalid dates', () => {
    expect(() => deprecated({ sunsetAt: new Date('nope') })).toThrow(
      "Deprecation of route has an invalid 'sunsetAt' date."
    )
  })
})

describe('deprecations with the uri strategy', () => {
  const { v1, v2 } = createVersionApps()
  const app = versioning({
    versions: { v1, v2 },
    defaultVersion: 'v1',
    aliases: { legacy: 'v1' },
    deprecations: {
      v1: {
        deprecatedAt,
        sunsetAt: futureSunset,
        link: 'https://docs.example.com/migrate',
        sunsetLink: 'https://docs.example.com/sunset',
      },
    },
  })

  test('sets the headers on the deprecated version, its aliases and the default mount', async () => {
    for (const path of ['/v1/users', '/legacy/users', '/users']) {
      const response = await app.request(path)
      expect(response.status).toBe(HttpStatus.OK)
      expect(deprecationHeaders(response)).toEqual({
        deprecation: deprecationHeader,
        sunset: futureSunset.toUTCString(),
        link: '<https://docs.example.com/migrate>; rel="deprecation", <https://docs.example.com/sunset>; rel="sunset"',
      })
    }
  })

  test('leaves other versions alone', async () => {
    expect(deprecationHeaders(await app.request('/v2/users'))).toEqual({ deprecation: null, sunset: null, link: null })
  })

  test('appends to an existing Link header and keeps headers set by the route', async () => {
    const v3 = new Hono().get('/users', (context) => {
      context.header('Link', '<https://example.com/next>; rel="next"')
      context.header('Deprecation', '@0')
      return context.text('ok')
    })
    const linked = versioning({
      versions: { v3 },
      defaultVersion: 'v3',
      deprecations: { v3: { deprecatedAt, link: 'https://docs.example.com/migrate' } },
    })

    const response = await linked.request('/v3/users')
    expect(response.headers.get('Deprecation')).toBe('@0')
    expect(response.headers.get('Link')).toBe(
      '<https://example.com/next>; rel="next", <https://docs.example.com/migrate>; rel="deprecation"'
    )
  })

  test('keeps serving after sunset by default', async () => {
    const continued = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      deprecations: { v1: { deprecatedAt, sunsetAt: pastSunset } },
    })

    const response = await continued.request('/v1/users')
    expect(response.status).toBe(HttpStatus.OK)
    expect(response.headers.get('Sunset')).toBe(pastSunset.toUTCString())
  })

  test('answers 410 after sunset with afterSunset gone', async () => {
    const gone = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v1',
      deprecations: { v1: { deprecatedAt, sunsetAt: pastSunset, afterSunset: 'gone' } },
      exposeVersion: { exposeAtValidVersion: true },
    })

    for (const path of ['/v1/users', '/users']) {
      const response = await gone.request(path)
      expect(response.status).toBe(HttpStatus.GONE)
      expect(await response.text()).toBe(`API version 'v1' was sunset on ${pastSunset.toUTCString()}`)
      expect(response.headers.get('Sunset')).toBe(pastSunset.toUTCString())
      expect(response.headers.get('X-API-Version')).toBeNull()
    }
  })

  test('calls the strategy onError for sunset versions', async () => {
    const onError = mock((context, info) => context.json({ error: info.reason }, HttpStatus.GONE))
    const gone = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'uri', onError },
      deprecations: { v1: { sunsetAt: pastSunset, afterSunset: 'gone' } },
    })

    const response = await gone.request('/v1/users')
    expect(response.status).toBe(HttpStatus.GONE)
    expect(await json(response)).toEqual({ error: 'sunset' })
    expect(response.headers.get('Sunset')).toBe(pastSunset.toUTCString())
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'sunset',
      version: 'v1',
      sunsetAt: pastSunset,
      strategy: 'uri',
      name: 'path',
      available: ['v1', 'v2'],
    })
  })
})

describe('deprecations with selector strategies', () => {
  const { v1, v2 } = createVersionApps()

  test('sets the headers next to Vary', async () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { legacy: 'v1' },
      strategy: { type: 'header' },
      deprecations: { v1: { deprecatedAt } },
    })

    for (const version of ['v1', 'legacy']) {
      const response = await app.request('/users', { headers: { 'X-API-Version': version } })
      expect(await json(response)).toEqual({ version: 1 })
      expect(response.headers.get('Deprecation')).toBe(deprecationHeader)
      expect(response.headers.get('Vary')).toBe('X-API-Version')
    }
    expect((await app.request('/users')).headers.get('Deprecation')).toBeNull()
  })

  test('calls onError with reason sunset after sunset with afterSunset gone', async () => {
    const onError = mock((context: Context, info: VersionErrorInfo) =>
      context.json({ error: info.reason }, HttpStatus.GONE)
    )
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'query', onError },
      deprecations: { v1: { deprecatedAt, sunsetAt: pastSunset, afterSunset: 'gone' } },
    })

    const response = await app.request('/users?version=v1')
    expect(response.status).toBe(HttpStatus.GONE)
    expect(response.headers.get('Deprecation')).toBe(deprecationHeader)
    expect(onError.mock.calls[0]?.[1]).toEqual({
      reason: 'sunset',
      version: 'v1',
      sunsetAt: pastSunset,
      strategy: 'query',
      name: 'version',
      available: ['v1', 'v2'],
    })
  })

  test('answers 410 by default and keeps Vary', async () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'header' },
      deprecations: { v1: { sunsetAt: pastSunset, afterSunset: 'gone' } },
    })

    const response = await app.request('/users', { headers: { 'X-API-Version': 'v1' } })
    expect(response.status).toBe(HttpStatus.GONE)
    expect(response.headers.get('Vary')).toBe('X-API-Version')
    expect(response.headers.get('Sunset')).toBe(pastSunset.toUTCString())
  })
})

describe('onDeprecated', () => {
  test('is called once per served request', async () => {
    const onDeprecated = mock((_context: unknown, _info: DeprecationInfo) => {})
    const v1 = new Hono()
      .use(async (_context, next) => {
        await next()
      })
      .get('/users', (context) => context.text('ok'))
    const app = versioning({
      versions: { v1 },
      defaultVersion: 'v1',
      deprecations: { v1: { deprecatedAt, onDeprecated } },
    })

    await app.request('/users')
    await app.request('/v1/users')

    expect(onDeprecated).toHaveBeenCalledTimes(2)
    expect(onDeprecated.mock.calls[0]?.[1]).toEqual({ version: 'v1', deprecatedAt, sunsetAt: undefined })
  })

  test('is not called once the version is gone', async () => {
    const onDeprecated = mock(() => {})
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'header' },
      deprecations: { v1: { sunsetAt: pastSunset, afterSunset: 'gone', onDeprecated } },
    })

    await app.request('/users', { headers: { 'X-API-Version': 'v1' } })
    expect(onDeprecated).not.toHaveBeenCalled()
  })
})

describe('deprecated()', () => {
  test('sets the headers on a single route', async () => {
    const before = Math.floor(Date.now() / MS_PER_SECOND)
    const v1 = new Hono()
      .get('/search', deprecated({ deprecatedAt: true, link: 'https://docs.example.com/search' }), (context) =>
        context.text('ok')
      )
      .get('/users', (context) => context.text('ok'))
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1' })

    const response = await app.request('/v1/search')
    const seconds = Number(response.headers.get('Deprecation')?.slice(1))
    expect(seconds).toBeGreaterThanOrEqual(before)
    expect(seconds).toBeLessThanOrEqual(Math.ceil(Date.now() / MS_PER_SECOND))
    expect(response.headers.get('Link')).toBe('<https://docs.example.com/search>; rel="deprecation"')
    expect((await app.request('/v1/users')).headers.get('Deprecation')).toBeNull()
  })

  test('wins over the deprecation of its version', async () => {
    const v1 = new Hono().get('/search', deprecated({ deprecatedAt: pastSunset }), (context) => context.text('ok'))
    const app = versioning({
      versions: { v1 },
      defaultVersion: 'v1',
      strategy: { type: 'header' },
      deprecations: { v1: { deprecatedAt } },
    })

    const response = await app.request('/search')
    expect(response.headers.get('Deprecation')).toBe(`@${pastSunset.getTime() / MS_PER_SECOND}`)
  })

  test('answers 410 after sunset with afterSunset gone', async () => {
    const app = new Hono().get('/search', deprecated({ sunsetAt: pastSunset, afterSunset: 'gone' }), (context) =>
      context.text('ok')
    )

    const response = await app.request('/search')
    expect(response.status).toBe(HttpStatus.GONE)
    expect(await response.text()).toBe(`This endpoint was sunset on ${pastSunset.toUTCString()}`)
    expect(response.headers.get('Sunset')).toBe(pastSunset.toUTCString())
  })
})
