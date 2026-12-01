import type { MiddlewareHandler } from 'hono'

import { createHonoAlias, exposeVersionHeader } from '~/utils'

import type { StrategySetup } from './types'

/**
 * Mounts every version under its own path segment, e.g. `/v1/...`, `/v2/...`.
 */
export function applyUriStrategy({
  app,
  versions,
  aliases,
  defaultVersion,
  defaultVersionApp,
  redirectDefault,
  exposeVersion,
}: StrategySetup) {
  const { headerName, atDefaultVersion, atValidVersion } = exposeVersion

  for (const version of versions) {
    if (atValidVersion) {
      // Registered before the routes, so it wraps them. The original handlers stay untouched for `describeRoute`.
      app.use(`/${version.version}/*`, exposeVersionMiddleware(headerName, version.version))
    }
    app.route(`/${version.version}`, version.app)
  }

  for (const alias of aliases) {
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
    let onResponse = undefined
    if (atDefaultVersion) {
      onResponse = (response: Response) => exposeVersionHeader(response, headerName, defaultVersion)
    }
    app.route('/', createHonoAlias(defaultVersionApp, onResponse))
  }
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
