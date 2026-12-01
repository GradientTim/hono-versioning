import type { Context, MiddlewareHandler } from 'hono'

import type { AfterSunsetBehavior, DeprecationHandler, DeprecationOptions } from '~/types'

import { mutateResponseHeaders, type RequestWrapper } from './strategy'

const MILLISECONDS_PER_SECOND = 1000

/**
 * {@link DeprecationOptions} validated, with `deprecatedAt: true` resolved and the header values prepared.
 */
export interface ResolvedDeprecation {
  /** Registered version key, `undefined` for single routes. */
  version: string | undefined
  deprecatedAt: Date | undefined
  sunsetAt: Date | undefined
  link: string | undefined
  sunsetLink: string | undefined
  afterSunset: AfterSunsetBehavior
  onDeprecated: DeprecationHandler | undefined
  /** Headers set when the response doesn't have them yet, e.g. `Deprecation` and `Sunset`. */
  headers: [name: string, value: string][]
  /** `Link` values appended to the response's `Link` header. */
  links: string[]
}

/**
 * Builds the response for a request to a version or route past its sunset date with `afterSunset: 'gone'`.
 */
export type SunsetHandler = (context: Context, sunsetAt: Date) => Response | Promise<Response>

function assertValidDate(date: Date, label: string, field: string) {
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Deprecation of ${label} has an invalid '${field}' date.`)
  }
}

function resolveDeprecatedAt(options: DeprecationOptions, label: string): Date | undefined {
  if (options.deprecatedAt === true) {
    return new Date()
  }
  if (options.deprecatedAt !== undefined) {
    assertValidDate(options.deprecatedAt, label, 'deprecatedAt')
  }
  return options.deprecatedAt
}

function validateSunset(options: DeprecationOptions, label: string) {
  const { deprecatedAt, sunsetAt, afterSunset } = options
  if (sunsetAt === undefined) {
    if (afterSunset === 'gone') {
      throw new Error(`Deprecation of ${label} cannot use afterSunset 'gone' without 'sunsetAt'.`)
    }
    return
  }
  assertValidDate(sunsetAt, label, 'sunsetAt')
  if (deprecatedAt instanceof Date && sunsetAt.getTime() < deprecatedAt.getTime()) {
    throw new Error(`Deprecation of ${label} cannot have 'sunsetAt' before 'deprecatedAt'.`)
  }
}

function linkValue(url: string, rel: string) {
  return `<${url}>; rel="${rel}"`
}

/**
 * Validates `options` and prepares the header values.
 *
 * @param options The deprecation as configured by the user.
 * @param label Names the deprecated version or route in error messages, e.g. `version 'v1'`.
 * @param version The registered version key, `undefined` for single routes.
 * @throws {Error} When neither date is set, a date is invalid, `sunsetAt` is before `deprecatedAt`, or
 * `afterSunset: 'gone'` is used without `sunsetAt`.
 */
export function resolveDeprecation(
  options: DeprecationOptions,
  label: string,
  version: string | undefined = undefined
): ResolvedDeprecation {
  if (options.deprecatedAt === undefined && options.sunsetAt === undefined) {
    throw new Error(`Deprecation of ${label} requires 'deprecatedAt' or 'sunsetAt'.`)
  }
  validateSunset(options, label)

  const deprecatedAt = resolveDeprecatedAt(options, label)
  const { sunsetAt } = options
  const headers: [string, string][] = []
  const links: string[] = []

  if (deprecatedAt !== undefined) {
    headers.push(['Deprecation', `@${Math.floor(deprecatedAt.getTime() / MILLISECONDS_PER_SECOND)}`])
  }
  if (sunsetAt !== undefined) {
    headers.push(['Sunset', sunsetAt.toUTCString()])
  }
  if (options.link !== undefined) {
    links.push(linkValue(options.link, 'deprecation'))
  }
  if (options.sunsetLink !== undefined) {
    links.push(linkValue(options.sunsetLink, 'sunset'))
  }

  return {
    version,
    deprecatedAt,
    sunsetAt,
    link: options.link,
    sunsetLink: options.sunsetLink,
    afterSunset: options.afterSunset ?? 'continue',
    onDeprecated: options.onDeprecated,
    headers,
    links,
  }
}

/**
 * Validates the `deprecations` option against the registered versions.
 *
 * @param deprecations The `deprecations` option, keyed by version.
 * @param versions The registered version apps, keyed by version.
 * @throws {Error} When a key is not a registered version, or {@link resolveDeprecation} rejects an entry.
 */
export function resolveDeprecations(
  deprecations: Record<string, DeprecationOptions | undefined>,
  versions: Record<string, unknown>
): Map<string, ResolvedDeprecation> {
  const resolved = new Map<string, ResolvedDeprecation>()
  for (const [version, options] of Object.entries(deprecations)) {
    if (!Object.hasOwn(versions, version)) {
      throw new Error(`Version '${version}' cannot be deprecated as it is not registered.`)
    }
    if (options !== undefined) {
      resolved.set(version, resolveDeprecation(options, `version '${version}'`, version))
    }
  }
  return resolved
}

/**
 * Sets the deprecation headers the response doesn't have yet and appends the missing `Link` values.
 *
 * @param headers The response headers to update.
 * @param deprecation The deprecation whose headers are set.
 */
export function setDeprecationHeaders(headers: Headers, deprecation: ResolvedDeprecation) {
  for (const [name, value] of deprecation.headers) {
    if (!headers.has(name)) {
      headers.set(name, value)
    }
  }
  for (const link of deprecation.links) {
    const current = headers.get('Link')
    if (current === null) {
      headers.set('Link', link)
    } else if (!current.includes(link)) {
      headers.set('Link', `${current}, ${link}`)
    }
  }
}

/**
 * Prepares the deprecation headers on the context, so they also reach responses built from it when a handler
 * throws (Hono's error handler uses `c.newResponse`) or returns `c.json()` etc.
 *
 * @param context The context of the request.
 * @param deprecation The deprecation whose headers are prepared.
 */
function prepareDeprecationHeaders(context: Context, deprecation: ResolvedDeprecation) {
  for (const [name, value] of deprecation.headers) {
    context.header(name, value)
  }
  for (const link of deprecation.links) {
    context.header('Link', link, { append: true })
  }
}

function withDeprecationHeaders(response: Response, deprecation: ResolvedDeprecation): Response {
  return mutateResponseHeaders(response, (headers) => setDeprecationHeaders(headers, deprecation))
}

function isGone(deprecation: ResolvedDeprecation): deprecation is ResolvedDeprecation & { sunsetAt: Date } {
  return (
    deprecation.afterSunset === 'gone' &&
    deprecation.sunsetAt !== undefined &&
    Date.now() >= deprecation.sunsetAt.getTime()
  )
}

/**
 * Serves requests with the deprecation headers, or answers with `onSunset` once the deprecation is gone.
 *
 * @param deprecation The deprecation of the version or route.
 * @param onSunset Builds the response once the version or route is gone.
 */
export function deprecationWrapper(deprecation: ResolvedDeprecation, onSunset: SunsetHandler): RequestWrapper {
  return async (context, run) => {
    if (isGone(deprecation)) {
      prepareDeprecationHeaders(context, deprecation)
      return withDeprecationHeaders(await onSunset(context, deprecation.sunsetAt), deprecation)
    }

    await deprecation.onDeprecated?.(context, {
      version: deprecation.version,
      deprecatedAt: deprecation.deprecatedAt,
      sunsetAt: deprecation.sunsetAt,
    })

    return withDeprecationHeaders(await run(), deprecation)
  }
}

/**
 * Turns a {@link RequestWrapper} into a Hono middleware.
 *
 * @param wrapper The wrapper to run around the rest of the middleware chain.
 */
export function wrapperMiddleware(wrapper: RequestWrapper): MiddlewareHandler {
  return async (context, next) => {
    let ranNext = false
    const response = await wrapper(context, async () => {
      ranNext = true
      await next()
      return context.res
    })
    if (!ranNext) {
      return response
    }
    // Only reassign on a copy: the `res` setter copies the response again, which throws for statuses outside 200..599.
    if (response !== context.res) {
      context.res = response
    }
    return undefined
  }
}
