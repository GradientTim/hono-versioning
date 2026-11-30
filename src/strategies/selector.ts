import type { Context } from 'hono'

import {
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
 * Serves all versions on the same paths and picks one per request from a header or query parameter.
 */
export function applySelectorStrategy(setup: StrategySetup, strategy: SelectorVersioningStrategy) {
  const { app, versions, versionKeys, defaultVersionApp, redirectDefault } = setup
  const versionApps = new Map(versions.map((version) => [version.version, version.app]))
  const onError = strategy.onError ?? defaultVersionErrorHandler
  const name = strategySelectorName(strategy)

  const dispatch = async (context: Context) => {
    const raw = readStrategyVersion(context, strategy, name)

    let versionApp = undefined
    if (raw !== undefined) {
      versionApp = versionApps.get(raw)
    } else if (redirectDefault) {
      versionApp = defaultVersionApp
    }

    if (!versionApp) {
      const reason = versionErrorReason(raw)
      if (strategy.type === 'header') {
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
      if (strategy.type === 'header') {
        errorResponse = handleVaryHttpHeader(errorResponse, name)
      }
      return errorResponse
    }

    let appResponse = await versionApp.fetch(context.req.raw, context.env, optionalExecutionContext(context))
    if (strategy.type === 'header') {
      appResponse = handleVaryHttpHeader(appResponse, name)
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
