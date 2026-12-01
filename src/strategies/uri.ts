import type { MiddlewareHandler } from 'hono'

import {
  createHonoAlias,
  deprecationWrapper,
  exposeVersionHeader,
  type RequestWrapper,
  type SunsetHandler,
  wrapperMiddleware,
} from '~/utils'
import type { UriVersionErrorHandler, UriVersioningStrategy } from '~/types'
import { defaultVersionErrorHandler } from '~/defaults'

import type { StrategySetup } from './types'

/**
 * Mounts every version under its own path segment, e.g. `/v1/...`, `/v2/...`.
 *
 * @param setup The resolved versions, aliases, deprecations and app to mount the versions on.
 * @param strategy The uri strategy, whose `onError` answers requests to sunset versions.
 */
export function applyUriStrategy(setup: StrategySetup, strategy: UriVersioningStrategy) {
  const { app, versions, aliases, defaultVersion, defaultVersionApp, redirectDefault, exposeVersion } = setup
  const { headerName, atValidVersion } = exposeVersion
  const deprecate = uriDeprecationWrapper(setup, strategy.onError ?? defaultVersionErrorHandler)

  for (const version of versions) {
    // Middleware is registered before the routes, so it wraps them. The original handlers stay untouched for
    // `describeRoute`. Deprecation goes first, so a gone version doesn't expose its version header.
    const deprecation = deprecate(version.version)
    if (deprecation) {
      app.use(`/${version.version}/*`, wrapperMiddleware(deprecation))
    }
    if (atValidVersion) {
      app.use(`/${version.version}/*`, exposeVersionMiddleware(headerName, version.version))
    }
    app.route(`/${version.version}`, version.app)
  }

  for (const alias of aliases) {
    const deprecation = deprecate(alias.version)
    if (deprecation) {
      app.use(`/${alias.alias}/*`, wrapperMiddleware(deprecation))
    }
    if (atValidVersion) {
      app.use(`/${alias.alias}/*`, exposeVersionMiddleware(headerName, alias.version))
    }
    // Mounted through wrapped handlers for the same reason as the default version below: tools reading
    // `describeRoute` would otherwise document every aliased route twice, e.g. `/v3/users` and `/latest/users`.
    app.route(`/${alias.alias}`, createHonoAlias(alias.app))
  }

  if (redirectDefault) {
    // The default version is mounted again at `/` through wrapped handlers.
    // Mounting it with `app.route('/', defaultVersionApp)` would reuse the original handlers and their metadata.
    // Tools reading `describeRoute` (e.g. hono-openapi) would then document every default route twice.
    // Example: `/v1/users` and `/users`.
    app.route('/', createHonoAlias(defaultVersionApp, defaultVersionWrapper(setup, deprecate(defaultVersion))))
  }
}

/**
 * Returns the deprecation wrapper of a version, or `undefined` when it is not deprecated.
 *
 * @param setup The resolved deprecations and registered version keys.
 * @param onError Builds the response for requests to sunset versions.
 */
function uriDeprecationWrapper(setup: StrategySetup, onError: UriVersionErrorHandler) {
  const { deprecations, versionKeys } = setup
  const wrappers = new Map<string, RequestWrapper>()
  for (const [version, deprecation] of deprecations) {
    wrappers.set(version, deprecationWrapper(deprecation, sunsetHandler(version, versionKeys, onError)))
  }
  return (version: string) => wrappers.get(version)
}

function sunsetHandler(version: string, available: string[], onError: UriVersionErrorHandler): SunsetHandler {
  return (context, sunsetAt) =>
    onError(context, { reason: 'sunset', version, sunsetAt, strategy: 'uri', name: 'path', available })
}

/**
 * Chains the deprecation (outer) and the exposed version header (inner) of the default version at `/`.
 *
 * @param setup The resolved exposeVersion option and default version key.
 * @param deprecation The deprecation wrapper of the default version, `undefined` when it is not deprecated.
 */
function defaultVersionWrapper(
  setup: StrategySetup,
  deprecation: RequestWrapper | undefined
): RequestWrapper | undefined {
  const { exposeVersion, defaultVersion } = setup
  let expose: RequestWrapper | undefined = undefined
  if (exposeVersion.atDefaultVersion) {
    expose = async (_context, run) => exposeVersionHeader(await run(), exposeVersion.headerName, defaultVersion)
  }
  if (!deprecation) {
    return expose
  }
  if (!expose) {
    return deprecation
  }
  const inner = expose
  return (context, run) => deprecation(context, () => inner(context, run))
}

function exposeVersionMiddleware(headerName: string, version: string): MiddlewareHandler {
  return async (context, next) => {
    await next()
    const response = exposeVersionHeader(context.res, headerName, version)
    // Only reassign on a copy: the `res` setter copies the response again, which throws for statuses outside 200..599.
    if (response !== context.res) {
      context.res = response
    }
  }
}
