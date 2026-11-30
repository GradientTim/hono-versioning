import { createHonoAlias } from '~/utils'

import type { StrategySetup } from './types'

/**
 * Mounts every version under its own path segment, e.g. `/v1/...`, `/v2/...`.
 */
export function applyUriStrategy({ app, versions, defaultVersionApp, redirectDefault }: StrategySetup) {
  for (const version of versions) {
    app.route(`/${version.version}`, version.app)
  }

  if (redirectDefault) {
    // The default version is mounted again at `/` through wrapped handlers.
    // Mounting it with `app.route('/', defaultVersionApp)` would reuse the original
    // handlers and their `describeRoute` metadata, so tools like hono-openapi would
    // document every default route twice (`/v1/users` and `/users`).
    app.route('/', createHonoAlias(defaultVersionApp))
  }
}
