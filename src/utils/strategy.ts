import { accepts } from 'hono/accepts'
import { type Context, Hono, type MiddlewareHandler } from 'hono'

import type { MediaTypeVersioningStrategy, SelectorVersioningStrategy, SubDomainVersioningStrategy } from '~/types'
import { defaultVersioningHeaderName, defaultVersioningQueryName } from '~/defaults'
import { MAX_INITIALIZER_HTTP_STATUS_CODE, MIN_INITIALIZER_HTTP_STATUS_CODE } from '~/constants.ts'

export function strategySelectorName(strategy: SelectorVersioningStrategy): string {
  if (strategy.type === 'header') {
    return strategy.headerName ?? defaultVersioningHeaderName
  }
  if (strategy.type === 'query') {
    return strategy.queryName ?? defaultVersioningQueryName
  }
  if (strategy.type === 'mediaType') {
    return 'Accept'
  }
  if (strategy.type === 'subdomain') {
    if (strategy.trustForwardedHost) {
      return 'X-Forwarded-Host'
    }
    return 'Host'
  }
  throw new Error(`Unhandled strategy '${(strategy as SelectorVersioningStrategy).type}' in strategySelectorName.`)
}

export function readStrategyVersion(context: Context, strategy: SelectorVersioningStrategy, name: string) {
  if (strategy.type === 'header') {
    return context.req.header(name)
  }
  if (strategy.type === 'query') {
    return context.req.query(name)
  }
  if (strategy.type === 'mediaType') {
    // `accepts` parses the header (multiple types, params, `q` weights); `match` picks the version.
    const version = accepts(context, {
      header: 'Accept',
      default: '',
      supports: [],
      match: (entries) => matchMediaTypeVersion(entries, strategy),
    })
    return version || undefined
  }
  if (strategy.type === 'subdomain') {
    const hostHeader = context.req.header(name)
    if (hostHeader !== undefined) {
      return extractVersionFromDomain(hostHeader, strategy)
    }
    const url = new URL(context.req.url)
    return extractVersionFromDomain(url.hostname, strategy)
  }
  throw new Error(`Unhandled strategy '${(strategy as SelectorVersioningStrategy).type}' in readStrategyVersion.`)
}

/**
 * Runs `run` (the request handling) and returns its response, or returns a response of its own instead.
 */
export type RequestWrapper = (context: Context, run: () => Promise<Response>) => Promise<Response>

/**
 * Copies the routes of `source` into a new app through wrapped handlers. `wrapper` runs once per request around
 * the matched handlers, so it can replace their response or answer on its own.
 *
 * @param source The app whose routes are copied.
 * @param wrapper Runs once per request around the matched handlers.
 */
export function createHonoAlias(source: Hono, wrapper?: RequestWrapper): Hono {
  // `route()` wraps each handler with the source's `onError`, so the alias keeps it.
  const mounted = new Hono().route('/', source)
  const alias = new Hono()
  // Contexts the wrapper already runs for. The first matched handler encloses the rest through `next`.
  const wrapped = new WeakSet<Context>()

  for (const { method, path, handler } of mounted.routes) {
    alias.on(method, path, wrapAliasHandler(handler as MiddlewareHandler, wrapped, wrapper))
  }

  return alias
}

function wrapAliasHandler(
  handler: MiddlewareHandler,
  wrapped: WeakSet<Context>,
  wrapper?: RequestWrapper
): MiddlewareHandler {
  if (!wrapper) {
    return (context, next) => handler(context, next)
  }

  return (context, next) => {
    if (wrapped.has(context)) {
      return handler(context, next)
    }
    wrapped.add(context)
    return wrapper(context, async () => {
      const result = await handler(context, next)
      if (result instanceof Response) {
        return result
      }
      return context.res
    })
  }
}

export function setVaryHttpHeader(headers: Headers, headerName: string) {
  const varyValue = headers.get('Vary')
  if (varyValue !== null) {
    const headerKey = headerName.toLowerCase()
    const values = varyValue.split(',').map((value) => value.trim().toLowerCase())
    if (values.includes('*') || values.includes(headerKey)) {
      // Ignore when the Vary header already accepts any value or the headerName is already present.
      return
    }
    headers.set('Vary', `${varyValue}, ${headerName}`)
    return
  }
  headers.set('Vary', headerName)
}

/**
 * Runs `mutate` on the response, or on a copy when its headers are immutable.
 *
 * Responses with a status outside 200..599 cannot be copied and are returned unchanged.
 *
 * @param originResponse The response to update.
 * @param mutate Changes the headers.
 */
export function mutateResponseHeaders(originResponse: Response, mutate: (headers: Headers) => void): Response {
  try {
    mutate(originResponse.headers)
    return originResponse
  } catch {
    // Headers are immutable per spec, e.g. `Response.redirect()` or `fetch()` results (Bun does not enforce that).
    // Fall through and set the header on a copy instead.
  }

  const { status, body } = originResponse

  // Creating a new response with a status code that is not in range of 200..599 would throw an error.
  if (status < MIN_INITIALIZER_HTTP_STATUS_CODE || status > MAX_INITIALIZER_HTTP_STATUS_CODE) {
    return originResponse
  }

  const response = new Response(body, originResponse)

  mutate(response.headers)

  return response
}

export function handleVaryHttpHeader(originResponse: Response, name: string): Response {
  return mutateResponseHeaders(originResponse, (headers) => setVaryHttpHeader(headers, name))
}

/** A parsed `Accept` entry. `hono/accepts` does not export the type, so derive it from `match`. */
type AcceptEntry = Parameters<NonNullable<Parameters<typeof accepts>[1]['match']>>[0][number]

/**
 * Returns the version of the highest weighted `Accept` entry that carries one, or `''` when none does.
 * Entries with equal `q` keep their header order (`Array.prototype.sort` is stable).
 *
 * @param entries The parsed `Accept` entries.
 * @param strategy The media type strategy with the vendor or parameter to look for.
 */
function matchMediaTypeVersion(entries: AcceptEntry[], strategy: MediaTypeVersioningStrategy): string {
  const sorted = entries.filter((entry) => entry.q > 0).sort((left, right) => right.q - left.q)
  for (const entry of sorted) {
    const version = extractMediaTypeVersion(entry, strategy)
    if (version !== undefined) {
      return version
    }
  }
  return ''
}

export function extractMediaTypeVersion(entry: AcceptEntry, strategy: MediaTypeVersioningStrategy): string | undefined {
  if (strategy.parameter !== undefined) {
    // Example: `application/json; version=v2`. The media type itself is not checked.
    const key = strategy.parameter.toLowerCase()
    const match = Object.entries(entry.params).find(([name]) => name.toLowerCase() === key)
    return match?.[1] || undefined
  }

  // Example: `application/vnd.example.v2+json` -> `v2`. The `+json` suffix is not checked.
  if (strategy.vendor === undefined) {
    return undefined
  }
  const type = entry.type.toLowerCase()
  const prefix = `application/vnd.${strategy.vendor.toLowerCase()}.`
  if (!type.startsWith(prefix)) {
    return undefined
  }
  return type.slice(prefix.length).split('+')[0] || undefined
}

const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/

export function extractVersionFromDomain(value: string, strategy: SubDomainVersioningStrategy): string | undefined {
  const host = normalizeHost(value)
  if (host.length === 0) {
    return undefined
  }

  if (IPV4_PATTERN.test(host)) {
    return undefined
  }

  if (strategy.baseDomain) {
    const baseDomain = normalizeHost(strategy.baseDomain)
    const suffix = `.${baseDomain}`
    if (baseDomain.length === 0 || !host.endsWith(suffix)) {
      // Host is outside the base domain, or is the base domain itself (no subdomain).
      return undefined
    }
    // The version is the label directly in front of the base domain, e.g. `foo.v1.example.com` -> `v1`.
    const labels = host.slice(0, host.length - suffix.length).split('.')
    return labels.pop() || undefined
  }

  // Without a base domain, assume a registrable `name.tld` and require at least one more label in front.
  const labels = host.split('.')
  if (labels.length < 3) {
    return undefined
  }
  return labels[0] || undefined
}

/**
 * Normalizes a host value: takes the first entry of a comma-separated list (e.g. `X-Forwarded-Host`),
 * strips the port (including IPv6 `[::1]:8080` form), lowercases it and drops a trailing FQDN dot.
 *
 * @param value The raw `Host` or `X-Forwarded-Host` value.
 */
function normalizeHost(value: string): string {
  let host = (value.split(',')[0] ?? '').trim().toLowerCase()

  if (host.startsWith('[')) {
    // IPv6 literal, never a versioned subdomain.
    return ''
  }

  host = host.split(':')[0] ?? ''

  if (host.endsWith('.')) {
    return host.slice(0, host.length - 1)
  }
  return host
}
