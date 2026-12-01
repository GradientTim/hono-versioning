# @gradienttim/hono-versioning

Type-safe API versioning for [Hono](https://hono.dev), with URI, header, query, media type and subdomain strategies.

- **Five strategies**: `/v1/users`, `X-API-Version: v1`, `?version=v1`, `Accept: application/vnd.example.v1+json` or
  `v1.api.example.com`
- **Fully typed**: the RPC client ([`hc`](https://hono.dev/docs/guides/rpc#client)) knows every version and its routes
- **Plain Hono apps**: each version is a normal `Hono` instance with its own middleware, `onError` and `notFound`
- **Runs anywhere Hono runs**: Bun, Deno, Node.js, Cloudflare Workers and other edge runtimes

📖 **[Documentation][docs]**

## Install

```sh
bun add @gradienttim/hono-versioning hono
# or: npm install @gradienttim/hono-versioning hono
```

## Usage

```ts
import { Hono } from 'hono'
import { versioning } from '@gradienttim/hono-versioning'

const v1 = new Hono().get('/users', (c) => c.json([{ name: 'Ada' }]))
const v2 = new Hono().get('/users', (c) => c.json({ data: [{ name: 'Ada' }] }))

const app = versioning({
  versions: { v1, v2 },
  defaultVersion: 'v2',
})

// GET /v1/users -> v1
// GET /v2/users -> v2
// GET /users    -> v2 (default version)

export default app
```

Pick the version from somewhere other than the path:

```ts
const versions = { v1, v2 }

versioning({ versions, defaultVersion: 'v2', strategy: { type: 'header' } }) // X-API-Version: v1
versioning({ versions, defaultVersion: 'v2', strategy: { type: 'query' } }) // ?version=v1
versioning({ versions, defaultVersion: 'v2', strategy: { type: 'mediaType', vendor: 'example' } }) // Accept: application/vnd.example.v1+json
versioning({ versions, defaultVersion: 'v2', strategy: { type: 'mediaType', parameter: 'version' } }) // Accept: application/json; version=v1
versioning({ versions, defaultVersion: 'v2', strategy: { type: 'subdomain', baseDomain: 'api.example.com' } }) // v1.api.example.com
```

These strategies serve every version on the same paths. When no version is sent, the default version answers.
The header and media type strategies add `Vary: X-API-Version` or `Vary: Accept` so caches keep one response per
version. The media type strategy reads `Accept` lists with `q` weights, e.g.
`application/json, application/vnd.example.v1+json;q=0.9`.

The typed client follows the strategy: with `mediaType` it requires an `Accept` header for a registered version, with
`subdomain` the version comes from the client's base URL (`hc('http://v1.api.example.com')`).

Custom header and query names, error handling, disabling the default version, proxies (`trustForwardedHost`) and the
typed client are covered in the [documentation][docs]. Runnable examples are in [`examples/`](./examples).

## Migration

Your existing app becomes the first version. Routes, middleware, `onError` and `notFound` stay as they are; only
the top-level app changes.

<details>
<summary><strong>Without options</strong></summary>

```ts
// Before
const app = new Hono().get('/users', (c) => c.json([{ name: 'Ada' }]))

export default app
```

```ts
// After
const v1 = new Hono().get('/users', (c) => c.json([{ name: 'Ada' }]))

const app = versioning({
  versions: { v1 },
  defaultVersion: 'v1', // existing clients calling /users keep working
})

export default app
```

</details>

<details>
<summary><strong>With options</strong></summary>

Options you passed to `new Hono()` move to the second argument of `versioning()`, which creates the top-level app:

```ts
// Before
const app = new Hono({ strict: false }).get('/users', (c) => c.json([{ name: 'Ada' }]))
```

```ts
// After
const v1 = new Hono({ strict: false }).get('/users', (c) => c.json([{ name: 'Ada' }]))

const app = versioning(
  { versions: { v1 }, defaultVersion: 'v1' },
  { strict: false } // same options as `new Hono(...)`
)
```

Keep the options on the version apps too if their own routing depends on them (e.g. `strict`).

</details>

## License

[MIT](./LICENSE)

[docs]: https://docs.gradienttim.dev/hono-versioning
