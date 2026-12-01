import type { Hono } from 'hono'

/**
 * A version alias with its target resolved, e.g. `latest` -> `v3`.
 */
export interface ResolvedAlias {
  /** Alias name, e.g. `'latest'`. */
  alias: string
  /** Registered version key the alias points to, e.g. `'v3'`. */
  version: string
  app: Hono<any, any, any>
}

/**
 * Validates the `aliases` option against the registered versions and resolves each alias to its version app.
 *
 * @param aliases The `aliases` option, mapping alias names to version keys.
 * @param versions The registered version apps, keyed by version.
 * @throws {Error} When an alias has the same name as a version or points to a version that is not registered.
 */
export function resolveAliases(
  aliases: Record<string, string>,
  versions: Record<string, Hono<any, any, any>>
): ResolvedAlias[] {
  return Object.entries(aliases).map(([alias, version]) => {
    if (Object.hasOwn(versions, alias)) {
      throw new Error(`Alias '${alias}' cannot be used as it has the same name as a registered version.`)
    }
    const app = versions[version]
    if (!Object.hasOwn(versions, version) || app === undefined) {
      throw new Error(`Alias '${alias}' cannot point to version '${version}' as it is not registered.`)
    }
    return { alias, version, app }
  })
}
