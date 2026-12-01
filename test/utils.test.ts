import { describe, expect, test } from 'bun:test'

import { inspectRoutes } from 'hono/dev'
import { Hono } from 'hono'

import {
  deepMerge,
  extractMediaTypeVersion,
  extractVersionFromDomain,
  handleVaryHttpHeader,
  registerRoutes,
  setVaryHttpHeader,
  strategySelectorName,
  versionErrorReason,
} from '~/utils'
import type { MediaTypeVersioningStrategy, SubDomainVersioningStrategy } from '~/types'
import { HttpStatus } from '~/constants'

describe('versionErrorReason', () => {
  test('reports missing when nothing was sent', () => {
    expect(versionErrorReason(undefined)).toEqual({ reason: 'missing' })
  })

  test('reports unknown with the raw value', () => {
    expect(versionErrorReason('v9')).toEqual({ reason: 'unknown', raw: 'v9' })
  })
})

describe('strategySelectorName', () => {
  test('uses the default header name', () => {
    expect(strategySelectorName({ type: 'header' })).toBe('X-API-Version')
  })

  test('uses the default query name', () => {
    expect(strategySelectorName({ type: 'query' })).toBe('version')
  })

  test('uses the Accept header for media types', () => {
    expect(strategySelectorName({ type: 'mediaType', vendor: 'example' })).toBe('Accept')
    expect(strategySelectorName({ type: 'mediaType', parameter: 'version' })).toBe('Accept')
  })

  test('uses custom names', () => {
    expect(strategySelectorName({ type: 'header', headerName: 'Accept-Version' })).toBe('Accept-Version')
    expect(strategySelectorName({ type: 'query', queryName: 'api' })).toBe('api')
  })
})

describe('setVaryHttpHeader', () => {
  function varyAfter(existing: string | null) {
    const response = new Response(null)
    if (existing !== null) {
      response.headers.set('Vary', existing)
    }
    setVaryHttpHeader(response.headers, 'X-API-Version')
    return response.headers.get('Vary')
  }

  test('sets the header when none exists', () => {
    expect(varyAfter(null)).toBe('X-API-Version')
  })

  test('appends to an existing list', () => {
    expect(varyAfter('Accept-Encoding')).toBe('Accept-Encoding, X-API-Version')
  })

  test('does not add a name that is already listed', () => {
    expect(varyAfter('X-API-Version')).toBe('X-API-Version')
    expect(varyAfter('Accept-Encoding,X-API-Version')).toBe('Accept-Encoding,X-API-Version')
  })

  test('compares names case-insensitively', () => {
    expect(varyAfter('x-api-version')).toBe('x-api-version')
  })

  test('does not treat a longer name as a match', () => {
    expect(varyAfter('X-API-Version-Extra')).toBe('X-API-Version-Extra, X-API-Version')
  })

  test('leaves a wildcard untouched', () => {
    expect(varyAfter('*')).toBe('*')
    expect(varyAfter('Accept, *')).toBe('Accept, *')
  })
})

describe('handleVaryHttpHeader', () => {
  test('works on redirect responses', () => {
    // Per spec their headers are immutable (Workers, browsers); Bun does not enforce that.
    const redirect = Response.redirect('https://example.com/')

    const response = handleVaryHttpHeader(redirect, 'X-API-Version')
    expect(response.status).toBe(redirect.status)
    expect(response.headers.get('Location')).toBe('https://example.com/')
    expect(response.headers.get('Vary')).toBe('X-API-Version')
  })

  test('keeps status, headers and body', async () => {
    const original = new Response('body', { status: HttpStatus.CREATED, headers: { 'X-Custom': 'yes' } })

    const response = handleVaryHttpHeader(original, 'X-API-Version')
    expect(response.status).toBe(HttpStatus.CREATED)
    expect(response.headers.get('X-Custom')).toBe('yes')
    expect(await response.text()).toBe('body')
  })

  test('sets the header in place when headers are mutable', () => {
    const original = new Response('body')

    expect(handleVaryHttpHeader(original, 'X-API-Version')).toBe(original)
    expect(original.headers.get('Vary')).toBe('X-API-Version')
  })

  test('copies the response when headers are immutable', async () => {
    const original = new Response('body', { status: HttpStatus.CREATED, headers: { 'X-Custom': 'yes' } })
    Object.defineProperty(original, 'headers', { value: new ImmutableHeaders(original.headers) })

    const response = handleVaryHttpHeader(original, 'X-API-Version')
    expect(response).not.toBe(original)
    expect(response.status).toBe(HttpStatus.CREATED)
    expect(response.headers.get('X-Custom')).toBe('yes')
    expect(response.headers.get('Vary')).toBe('X-API-Version')
    expect(await response.text()).toBe('body')
  })

  test('returns immutable responses the Response constructor cannot copy unchanged', () => {
    // A WebSocket upgrade (101) cannot be constructed with `new Response`, so it is faked here.
    const upgrade = { status: 101, body: null, headers: new ImmutableHeaders() } as unknown as Response

    expect(handleVaryHttpHeader(upgrade, 'X-API-Version')).toBe(upgrade)
    expect(upgrade.headers.get('Vary')).toBeNull()
  })
})

/** Mimics the spec's "immutable" headers guard, which Bun does not enforce. */
class ImmutableHeaders extends Headers {
  override set = (): never => {
    throw new TypeError('immutable')
  }
}

describe('registerRoutes', () => {
  test('registers each unique method and path once, skipping middleware', () => {
    const first = new Hono()
      .use('*', async (_c, next) => next())
      .get('/users', (context) => context.text('first'))
      .post('/users', (context) => context.text('first'))
    const second = new Hono()
      .get('/users', (context) => context.text('second'))
      .get('/posts', (context) => context.text('second'))

    const target = new Hono()
    registerRoutes(target, [first, second], (context) => context.text('target'))

    const routes = inspectRoutes(target).map(({ method, path }) => `${method} ${path}`)
    expect(routes).toEqual(['GET /users', 'POST /users', 'GET /posts'])
  })

  test('routes requests to the given handler', async () => {
    const source = new Hono().get('/users', (context) => context.text('source'))
    const target = new Hono()
    registerRoutes(target, [source], (context) => context.text('target'))

    const response = await target.request('/users')
    expect(await response.text()).toBe('target')
  })
})

describe('deepMerge', () => {
  test('merges nested plain objects', () => {
    expect(deepMerge({ first: 1, nested: { second: 2, third: 3 } }, { nested: { third: 4 } })).toEqual({
      first: 1,
      nested: { second: 2, third: 4 },
    })
  })

  test('applies sources left to right', () => {
    expect(deepMerge({ first: 1 }, { first: 2 }, { first: 3, second: 4 })).toEqual({ first: 3, second: 4 })
  })

  test('skips undefined values', () => {
    const defaults: { name?: string } = { name: 'v' }
    const overrides: { name?: string } = { name: undefined }
    expect(deepMerge(defaults, overrides)).toEqual({ name: 'v' })
  })

  test('does not mutate the target or sources', () => {
    const target = { nested: { first: 1 } }
    const source = { nested: { second: 2 } }
    const result = deepMerge(target, source)

    expect(target).toEqual({ nested: { first: 1 } })
    expect(source).toEqual({ nested: { second: 2 } })
    expect(result.nested).not.toBe(target.nested)
    expect(result.nested).not.toBe(source.nested)
  })

  test('keeps class instances by reference instead of merging into them', () => {
    const app = new Hono().get('/', (context) => context.text('ok'))
    const result = deepMerge({ versions: {} as Record<string, Hono> }, { versions: { v1: app } })

    expect(result.versions.v1).toBe(app)
  })

  test('replaces arrays and functions', () => {
    const handler = (): string => 'new'
    const defaults = { list: [1, 2, 3], fn: (): string => 'old' }
    const result = deepMerge(defaults, { list: [4], fn: handler })

    expect(result.list).toEqual([4])
    expect(result.fn).toBe(handler)
  })

  test('ignores prototype pollution keys', () => {
    deepMerge({}, JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}}'))

    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('extractVersionFromDomain', () => {
  const withBase: SubDomainVersioningStrategy = { type: 'subdomain', baseDomain: 'api.example.com' }
  const withoutBase: SubDomainVersioningStrategy = { type: 'subdomain' }

  test.each([
    ['v1.api.example.com', 'v1'],
    ['V1.API.Example.com', 'v1'],
    ['v1.api.example.com:3000', 'v1'],
    ['v1.api.example.com.', 'v1'],
    ['foo.v1.api.example.com', 'v1'],
    ['v1.api.example.com, proxy.internal', 'v1'],
  ])('resolves %p under the base domain to %p', (host, expected) => {
    expect(extractVersionFromDomain(host, withBase)).toBe(expected)
  })

  test.each([
    'api.example.com',
    'api.example.com:3000',
    'v1.other.org',
    'v1.api.example.com.evil.org',
    'v1.evilapi.example.com',
    '',
    '   ',
  ])('returns undefined for %p with a base domain', (host) => {
    expect(extractVersionFromDomain(host, withBase)).toBeUndefined()
  })

  test.each([
    ['v1.example.com', 'v1'],
    ['v1.example.com:8080', 'v1'],
  ])('resolves %p without a base domain to %p', (host, expected) => {
    expect(extractVersionFromDomain(host, withoutBase)).toBe(expected)
  })

  test.each(['example.com', 'localhost', 'localhost:3000', '127.0.0.1', '[::1]:3000'])(
    'returns undefined for %p without a base domain',
    (host) => {
      expect(extractVersionFromDomain(host, withoutBase)).toBeUndefined()
    }
  )

  test('normalizes the configured base domain', () => {
    const strategy: SubDomainVersioningStrategy = { type: 'subdomain', baseDomain: 'Localhost:3000' }

    expect(extractVersionFromDomain('v1.localhost:3000', strategy)).toBe('v1')
  })
})

describe('extractMediaTypeVersion', () => {
  const vendor: MediaTypeVersioningStrategy = { type: 'mediaType', vendor: 'example' }
  const parameter: MediaTypeVersioningStrategy = { type: 'mediaType', parameter: 'version' }
  // oxlint-disable-next-line id-length -- `q` is the field name of a parsed Accept entry.
  const entry = (type: string, params: Record<string, string> = {}) => ({ type, params, q: 1 })

  test.each([
    ['application/vnd.example.v2+json', 'v2'],
    ['application/vnd.example.v2+xml', 'v2'],
    ['application/vnd.example.v2', 'v2'],
    ['application/vnd.example.2024-01-01+json', '2024-01-01'],
    ['Application/VND.Example.V2+JSON', 'v2'],
  ])('resolves vendor type %p to %p', (type, expected) => {
    expect(extractMediaTypeVersion(entry(type), vendor)).toBe(expected)
  })

  test.each([
    'application/vnd.example+json',
    'application/vnd.example.+json',
    'application/vnd.examples.v2+json',
    'application/vnd.other.v2+json',
    'application/json',
    '*/*',
  ])('returns undefined for vendor type %p', (type) => {
    expect(extractMediaTypeVersion(entry(type), vendor)).toBeUndefined()
  })

  test('matches the vendor case-insensitively', () => {
    const strategy: MediaTypeVersioningStrategy = { type: 'mediaType', vendor: 'Example' }

    expect(extractMediaTypeVersion(entry('application/vnd.example.v1+json'), strategy)).toBe('v1')
  })

  test('reads the parameter from any media type', () => {
    expect(extractMediaTypeVersion(entry('application/json', { version: 'v2' }), parameter)).toBe('v2')
    expect(extractMediaTypeVersion(entry('text/plain', { version: 'v3' }), parameter)).toBe('v3')
  })

  test('matches the parameter name case-insensitively', () => {
    expect(extractMediaTypeVersion(entry('application/json', { Version: 'v2' }), parameter)).toBe('v2')
  })

  test('returns undefined without the parameter', () => {
    expect(extractMediaTypeVersion(entry('application/json'), parameter)).toBeUndefined()
    expect(extractMediaTypeVersion(entry('application/json', { charset: 'utf-8' }), parameter)).toBeUndefined()
    expect(extractMediaTypeVersion(entry('application/vnd.example.v2+json'), parameter)).toBeUndefined()
  })
})
