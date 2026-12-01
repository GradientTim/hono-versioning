import type { Context } from 'hono'

import {
  exposeVersionHeader,
  handleVaryHttpHeader,
  optionalExecutionContext,
  readStrategyVersion,
  registerRoutes,
  strategySelectorName,
  versionErrorReason,
} from '~/utils'
import type { SelectorVersioningStrategy } from '~/types'
import { defaultVersionErrorHandler } from '~/defaults'

import type { StrategySetup } from './types'

/**
 * Serves all versions on the same paths and picks one per request from a header, query parameter,
 * `Accept` media type or subdomain.
 */
export function applySelectorStrategy(setup: StrategySetup, strategy: SelectorVersioningStrategy) {
  const { app, versions, versionKeys, aliases, defaultVersion, defaultVersionApp, redirectDefault, exposeVersion } =
    setup
  const versionApps = new Map(versions.map((version) => [version.version, version.app]))
  const aliasVersions = new Map(aliases.map((alias) => [alias.alias, alias.version]))
  const onError = strategy.onError ?? defaultVersionErrorHandler
  const name = strategySelectorName(strategy)
  // Header and Accept values are not part of the cache key, so responses must vary on them.
  // Query and subdomain versions are part of the URL, which caches already key on.
  const varies = strategy.type === 'header' || strategy.type === 'mediaType'

  // Picks the app for the requested version, falling back to the default version when none was sent.
  const selectVersion = (raw: string | undefined) => {
    if (raw !== undefined) {
      // Aliases resolve to their version, so the exposed header names the version that answered.
      const version = aliasVersions.get(raw) ?? raw
      return { versionApp: versionApps.get(version), version, exposed: exposeVersion.atValidVersion }
    }
    if (redirectDefault) {
      return { versionApp: defaultVersionApp, version: defaultVersion, exposed: exposeVersion.atDefaultVersion }
    }
    return { versionApp: undefined, version: raw, exposed: false }
  }

  const dispatch = async (context: Context) => {
    const raw = readStrategyVersion(context, strategy, name)

    const { versionApp, version, exposed } = selectVersion(raw)

    if (!versionApp) {
      const reason = versionErrorReason(raw)
      if (varies) {
        // Prepared on the context so it also reaches responses built from it when `onError` throws
        // (Hono's error handler uses `c.newResponse`, which merges these headers) or returns `c.json()` etc.
        context.header('Vary', name, { append: true })
      }
      let errorResponse = await onError(context, {
        ...reason,
        strategy: strategy.type,
        name,
        available: versionKeys,
      })
      if (varies) {
        errorResponse = handleVaryHttpHeader(errorResponse, name)
      }
      return errorResponse
    }

    let appResponse = await versionApp.fetch(context.req.raw, context.env, optionalExecutionContext(context))
    if (varies) {
      appResponse = handleVaryHttpHeader(appResponse, name)
    }
    if (exposed && version) {
      appResponse = exposeVersionHeader(appResponse, exposeVersion.headerName, version)
    }

    return appResponse
  }

  registerRoutes(
    app,
    versions.map((version) => version.app),
    dispatch
  )

  // Anything else still goes to the selected version, so its own notFound/middleware applies.
  app.notFound(dispatch)
}
