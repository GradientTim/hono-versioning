import { describe, expectTypeOf, test } from 'bun:test'

import { hc, type InferResponseType } from 'hono/client'

import { versioning, type VersionErrorInfo } from '~/index'
import { HttpStatus } from '~/constants'

import { createVersionApps } from './helpers'

// These tests are checked by `bun run type-check`; at runtime they only build clients.

describe('uri schema', () => {
  const { v1, v2 } = createVersionApps()
  const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2' })
  const client = hc<typeof app>('http://localhost')

  test('exposes each version under its path', () => {
    expectTypeOf<InferResponseType<typeof client.v1.users.$get>>().toEqualTypeOf<{ version: number }>()
    expectTypeOf<InferResponseType<typeof client.v2.posts.$get>>().toEqualTypeOf<{
      version: number
      posts: string[]
    }>()
  })

  test('exposes the default version at the root', () => {
    expectTypeOf<InferResponseType<typeof client.posts.$get>>().toEqualTypeOf<{
      version: number
      posts: string[]
    }>()
  })

  test('does not expose routes a version lacks', () => {
    // @ts-expect-error v1 has no /posts
    void client.v1.posts
    // @ts-expect-error v2 has no POST /users
    void client.v2.users.$post
    // @ts-expect-error the default version (v2) has no POST /users
    void client.users.$post
  })
})

describe('header schema', () => {
  const { v1, v2 } = createVersionApps()

  test('requires the default header with a registered version', () => {
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type: 'header' } })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ header: { 'X-API-Version': 'v2' } }>().toExtend<Args>()
    expectTypeOf<{ header: { 'X-API-Version': 'v3' } }>().not.toExtend<Args>()
  })

  test('uses a custom header name', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: {
        type: 'header',
        headerName: 'Accept-Version',
        onError: (context) => context.text('bad', HttpStatus.BAD_REQUEST),
      },
    })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ header: { 'Accept-Version': 'v2' } }>().toExtend<Args>()
    expectTypeOf<{ header: { 'X-API-Version': 'v2' } }>().not.toExtend<Args>()
  })
})

describe('query schema', () => {
  const { v1, v2 } = createVersionApps()

  test('requires the default query parameter with a registered version', () => {
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type: 'query' } })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ query: { version: 'v2' } }>().toExtend<Args>()
    expectTypeOf<{ query: { version: 'v3' } }>().not.toExtend<Args>()
  })

  test('uses a custom query name', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'query', queryName: 'api' },
    })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ query: { api: 'v2' } }>().toExtend<Args>()
    expectTypeOf<{ query: { version: 'v2' } }>().not.toExtend<Args>()
  })
})

describe('mediaType schema', () => {
  const { v1, v2 } = createVersionApps()

  describe('vendor', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'mediaType', vendor: 'example' },
    })
    const client = hc<typeof app>('http://localhost')
    type Args = Parameters<typeof client.posts.$get>[0]

    test('serves all versions on the same paths', () => {
      // @ts-expect-error versions are not mounted under their key
      void client.v1
      expectTypeOf<InferResponseType<typeof client.users.$post>>().toEqualTypeOf<{
        version: number
        created: true
      }>()
    })

    test('requires an Accept header with the vendor media type of a registered version', () => {
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v2+json' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v2' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v3+json' } }>().not.toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/vnd.other.v2+json' } }>().not.toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json' } }>().not.toExtend<Args>()
      expectTypeOf<{ header: {} }>().not.toExtend<Args>()
    })

    test('allows other media types around the versioned one', () => {
      expectTypeOf<{ header: { Accept: 'application/json, application/vnd.example.v2+json' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v2+json;q=0.9, */*;q=0.1' } }>().toExtend<Args>()
    })

    test('does not match a version that only starts with a registered one', () => {
      const versions = { v1, v10: v2 }
      const prefixed = versioning({
        versions,
        defaultVersion: 'v1',
        strategy: { type: 'mediaType', vendor: 'example' },
      })
      const prefixedClient = hc<typeof prefixed>('http://localhost')
      type PrefixedArgs = Parameters<typeof prefixedClient.users.$get>[0]

      expectTypeOf<{ header: { Accept: 'application/vnd.example.v10+json' } }>().toExtend<PrefixedArgs>()
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v100+json' } }>().not.toExtend<PrefixedArgs>()
    })
  })

  describe('parameter', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: {
        type: 'mediaType',
        parameter: 'version',
        onError: (context) => context.text('bad', HttpStatus.BAD_REQUEST),
      },
    })
    const client = hc<typeof app>('http://localhost')
    type Args = Parameters<typeof client.posts.$get>[0]

    test('requires an Accept header with the version parameter of a registered version', () => {
      expectTypeOf<{ header: { Accept: 'application/json; version=v2' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json;version=v2' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json; charset=utf-8; version=v2' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json; version=v2, text/html' } }>().toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json; version=v3' } }>().not.toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/json; api=v2' } }>().not.toExtend<Args>()
      expectTypeOf<{ header: { Accept: 'application/vnd.example.v2+json' } }>().not.toExtend<Args>()
    })
  })
})

describe('subdomain schema', () => {
  const { v1, v2 } = createVersionApps()
  const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', strategy: { type: 'subdomain' } })
  // The version is picked through the base URL, e.g. `hc<typeof app>('http://v1.api.example.com')`.
  const client = hc<typeof app>('http://v1.localhost')

  test('serves all versions on the same paths without extra input', () => {
    // @ts-expect-error versions are not mounted under their key
    void client.v1
    expectTypeOf<InferResponseType<typeof client.users.$post>>().toEqualTypeOf<{ version: number; created: true }>()
    expectTypeOf<InferResponseType<typeof client.posts.$get>>().toEqualTypeOf<{ version: number; posts: string[] }>()
    expectTypeOf<undefined>().toExtend<Parameters<typeof client.posts.$get>[0]>()
  })
})

describe('VersionErrorInfo', () => {
  test('narrows strategy to the selector strategy types', () => {
    expectTypeOf<VersionErrorInfo['strategy']>().toEqualTypeOf<'query' | 'header' | 'mediaType' | 'subdomain'>()
  })
})

describe('options', () => {
  test('only accepts registered versions as default', () => {
    const { v1, v2 } = createVersionApps()
    // @ts-expect-error v3 is not registered
    expectTypeOf(() => versioning({ versions: { v1, v2 }, defaultVersion: 'v3' })).toBeFunction()
  })

  test('only accepts registered versions as deprecations', () => {
    const { v1, v2 } = createVersionApps()
    const versions = { v1, v2 }
    const deprecation = { deprecatedAt: true as const }
    expectTypeOf(() => versioning({ versions, defaultVersion: 'v2', deprecations: { v1: deprecation } })).toBeFunction()
    // @ts-expect-error v3 is not registered
    expectTypeOf(() => versioning({ versions, defaultVersion: 'v2', deprecations: { v3: deprecation } })).toBeFunction()
  })
})

describe('aliases', () => {
  const { v1, v2 } = createVersionApps()

  test('only accepts registered versions as alias targets', () => {
    const versions = { v1, v2 }
    // @ts-expect-error v3 is not registered
    expectTypeOf(() => versioning({ versions, defaultVersion: 'v2', aliases: { latest: 'v3' } })).toBeFunction()
  })

  test('exposes each alias under its path with the uri strategy', () => {
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', aliases: { latest: 'v2', stable: 'v1' } })
    const client = hc<typeof app>('http://localhost')

    expectTypeOf<InferResponseType<typeof client.latest.posts.$get>>().toEqualTypeOf<{
      version: number
      posts: string[]
    }>()
    expectTypeOf<InferResponseType<typeof client.stable.users.$get>>().toEqualTypeOf<{ version: number }>()
    expectTypeOf(client.stable.users.$post).toBeFunction()
    // @ts-expect-error stable (v1) has no /posts
    void client.stable.posts
  })

  test('accepts aliases as header values', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { latest: 'v2' },
      strategy: { type: 'header' },
    })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ header: { 'X-API-Version': 'latest' } }>().toExtend<Args>()
    expectTypeOf<{ header: { 'X-API-Version': 'stable' } }>().not.toExtend<Args>()
  })

  test('accepts aliases as query values', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { stable: 'v1' },
      strategy: { type: 'query' },
    })
    const client = hc<typeof app>('http://localhost')

    expectTypeOf<{ query: { version: 'stable' } }>().toExtend<Parameters<typeof client.users.$post>[0]>()
    // The stable alias (v1) has no /posts, so only v2 selects it
    expectTypeOf<{ query: { version: 'stable' } }>().not.toExtend<Parameters<typeof client.posts.$get>[0]>()
  })

  test('accepts aliases in the Accept header', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      aliases: { latest: 'v2' },
      strategy: { type: 'mediaType', vendor: 'example' },
    })
    const client = hc<typeof app>('http://localhost')

    type Args = Parameters<typeof client.posts.$get>[0]
    expectTypeOf<{ header: { Accept: 'application/vnd.example.latest+json' } }>().toExtend<Args>()
    expectTypeOf<{ header: { Accept: 'application/vnd.example.stable+json' } }>().not.toExtend<Args>()
  })
})

describe('discovery', () => {
  const { v1, v2 } = createVersionApps()

  test('is not in the schema when off', () => {
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2' })
    const client = hc<typeof app>('http://localhost')

    // @ts-expect-error discovery is off
    void client.versions
  })

  test('exposes the version list at /versions', () => {
    const app = versioning({ versions: { v1, v2 }, defaultVersion: 'v2', discovery: true })
    const client = hc<typeof app>('http://localhost')

    expectTypeOf<InferResponseType<typeof client.versions.$get>>().toEqualTypeOf<{
      default: string
      versions: {
        version: string
        aliases?: string[]
        deprecatedAt?: string
        sunsetAt?: string
        link?: string
        sunsetLink?: string
      }[]
    }>()
    expectTypeOf<InferResponseType<typeof client.v1.users.$get>>().toEqualTypeOf<{ version: number }>()
  })

  test('uses the custom path and transform output', () => {
    const app = versioning({
      versions: { v1, v2 },
      defaultVersion: 'v2',
      strategy: { type: 'header' },
      discovery: { path: '/meta', transform: (info) => ({ count: info.versions.length }) },
    })
    const client = hc<typeof app>('http://localhost')

    expectTypeOf<InferResponseType<typeof client.meta.$get>>().toEqualTypeOf<{ count: number }>()
    expectTypeOf<undefined>().toExtend<Parameters<typeof client.meta.$get>[0]>()
    // @ts-expect-error the default path is not used
    void client.versions
  })
})
