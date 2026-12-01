import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import { resolveExposeVersion } from '~/utils'
import { versioning } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps } from './helpers'

describe('resolveExposeVersion', () => {
  test('is enabled for default versions only by default', () => {
    expect(resolveExposeVersion(true, { type: 'uri' })).toEqual({
      headerName: 'X-API-Version',
      atDefaultVersion: true,
      atValidVersion: false,
    })
  })

  test('disables both cases with false', () => {
    const resolved = resolveExposeVersion(false, { type: 'uri' })
    expect(resolved.atDefaultVersion).toBe(false)
    expect(resolved.atValidVersion).toBe(false)
  })

  test("reuses the header strategy's header name", () => {
    expect(resolveExposeVersion(true, { type: 'header', headerName: 'Accept-Version' }).headerName).toBe(
      'Accept-Version'
    )
    expect(resolveExposeVersion({}, { type: 'header', headerName: 'Accept-Version' }).headerName).toBe('Accept-Version')
  })

  test('prefers an explicit header name', () => {
    expect(
      resolveExposeVersion({ headerName: 'X-Ver' }, { type: 'header', headerName: 'Accept-Version' }).headerName
    ).toBe('X-Ver')
  })
})

describe('exposeVersion with the uri strategy', () => {
  test('exposes the default version by default', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2' })

    expect((await app.request('/users')).headers.get('X-API-Version')).toBe('v2')
    expect((await app.request('/v1/users')).headers.get('X-API-Version')).toBeNull()
  })

  test('exposes valid versions when enabled', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      exposeVersion: { exposeAtValidVersion: true, headerName: 'X-Ver' },
    })

    expect((await app.request('/v1/users')).headers.get('X-Ver')).toBe('v1')
    expect((await app.request('/v2/users')).headers.get('X-Ver')).toBe('v2')
    expect((await app.request('/users')).headers.get('X-Ver')).toBe('v2')
  })

  test('can turn off the default version', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      exposeVersion: { exposeAtDefaultVersion: false, exposeAtValidVersion: true },
    })

    expect((await app.request('/users')).headers.get('X-API-Version')).toBeNull()
    expect((await app.request('/v1/users')).headers.get('X-API-Version')).toBe('v1')
  })

  test('sends nothing when disabled', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', exposeVersion: false })

    expect((await app.request('/users')).headers.get('X-API-Version')).toBeNull()
  })

  test('copies responses with immutable headers', async () => {
    const v1 = new Hono().get('/old', () => Response.redirect('https://example.com/new', HttpStatus.FOUND))
    const app = versioning({ versions: { v1 }, defaultVersion: 'v1', exposeVersion: { exposeAtValidVersion: true } })

    for (const path of ['/old', '/v1/old']) {
      const response = await app.request(path)
      expect(response.status).toBe(HttpStatus.FOUND)
      expect(response.headers.get('Location')).toBe('https://example.com/new')
      expect(response.headers.get('X-API-Version')).toBe('v1')
    }
  })
})

describe('exposeVersion with selector strategies', () => {
  test('exposes the default version with the header strategy under its header name', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'header', headerName: 'Accept-Version' },
    })

    expect((await app.request('/users')).headers.get('Accept-Version')).toBe('v2')
    expect(
      (await app.request('/users', { headers: { 'Accept-Version': 'v1' } })).headers.get('Accept-Version')
    ).toBeNull()
  })

  test('exposes valid versions when enabled', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'query' },
      exposeVersion: { exposeAtValidVersion: true },
    })

    expect((await app.request('/users?version=v1')).headers.get('X-API-Version')).toBe('v1')
    expect((await app.request('/users')).headers.get('X-API-Version')).toBe('v2')
  })

  test('does not expose a version on error responses', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'query' },
      exposeVersion: { exposeAtValidVersion: true },
    })

    const response = await app.request('/users?version=v9')
    expect(response.status).toBe(HttpStatus.BAD_REQUEST)
    expect(response.headers.get('X-API-Version')).toBeNull()
  })

  test('keeps Vary next to the exposed version', async () => {
    const { v1, v2 } = createVersionApps()
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type: 'header' } })

    const response = await app.request('/users')
    expect(response.headers.get('Vary')).toBe('X-API-Version')
    expect(response.headers.get('X-API-Version')).toBe('v2')
  })
})
