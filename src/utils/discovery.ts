import type { Hono } from 'hono'

import type { DiscoveryOptions, VersionInfo, VersionsInfo } from '~/types'
import { defaultDiscoveryPath } from '~/defaults'

import type { ResolvedDeprecation } from './deprecation'
import type { ResolvedAlias } from './aliases'

/**
 * The `discovery` option with its defaults applied.
 */
export interface ResolvedDiscovery {
  path: string
  transform: ((info: VersionsInfo) => unknown) | undefined
}

/**
 * Normalizes the `discovery` option: `false` disables it, `true` uses the defaults, an object overrides them.
 *
 * @param option The `discovery` option.
 * @throws {Error} When the path doesn't start with `/`.
 */
export function resolveDiscovery(option: boolean | DiscoveryOptions): ResolvedDiscovery | undefined {
  if (option === false) {
    return undefined
  }
  if (option === true) {
    return { path: defaultDiscoveryPath, transform: undefined }
  }

  const path = option.path ?? defaultDiscoveryPath
  if (!path.startsWith('/')) {
    throw new Error(`Discovery path '${path}' must start with '/'.`)
  }
  return { path, transform: option.transform }
}

/**
 * Makes sure the discovery endpoint doesn't shadow a version or alias mounted by the uri strategy.
 *
 * @param path The discovery path.
 * @param names The registered version keys and alias names.
 * @throws {Error} When the first segment of the path is a version key or alias.
 */
export function assertUriDiscoveryPath(path: string, names: string[]) {
  const segment = path.split('/')[1] ?? ''
  if (names.includes(segment)) {
    throw new Error(`Discovery path '${path}' cannot be used as it conflicts with version or alias '${segment}'.`)
  }
}

/**
 * The resolved options the version list is built from.
 */
export interface VersionsInfoSource {
  /** The registered version keys, in the order of the `versions` option. */
  versionKeys: string[]
  defaultVersion: string
  aliases: ResolvedAlias[]
  /** The resolved deprecations, keyed by version. */
  deprecations: Map<string, ResolvedDeprecation>
}

/**
 * Lists the registered versions with their aliases and deprecations.
 *
 * @param source The resolved versions, aliases and deprecations.
 */
export function buildVersionsInfo(source: VersionsInfoSource): VersionsInfo {
  const { versionKeys, defaultVersion, aliases, deprecations } = source
  const versions = versionKeys.map((version) => {
    const info: VersionInfo = { version }
    const versionAliases = aliases.filter((alias) => alias.version === version).map((alias) => alias.alias)
    if (versionAliases.length > 0) {
      info.aliases = versionAliases
    }
    const deprecation = deprecations.get(version)
    if (deprecation) {
      Object.assign(info, deprecationInfo(deprecation))
    }
    return info
  })
  return { default: defaultVersion, versions }
}

function deprecationInfo(deprecation: ResolvedDeprecation): Omit<VersionInfo, 'version' | 'aliases'> {
  const info: Omit<VersionInfo, 'version' | 'aliases'> = {}
  if (deprecation.deprecatedAt !== undefined) {
    info.deprecatedAt = deprecation.deprecatedAt.toISOString()
  }
  if (deprecation.sunsetAt !== undefined) {
    info.sunsetAt = deprecation.sunsetAt.toISOString()
  }
  if (deprecation.link !== undefined) {
    info.link = deprecation.link
  }
  if (deprecation.sunsetLink !== undefined) {
    info.sunsetLink = deprecation.sunsetLink
  }
  return info
}

/**
 * Registers the discovery endpoint. The body is built once, so `transform` runs at startup.
 *
 * Must be called before the versions are registered, so the endpoint is matched first.
 *
 * @param app The versioning app.
 * @param discovery The resolved discovery option.
 * @param info The version list.
 */
export function registerDiscovery(app: Hono<any, any, any>, discovery: ResolvedDiscovery, info: VersionsInfo) {
  let body: unknown = info
  if (discovery.transform) {
    body = discovery.transform(info)
  }
  app.get(discovery.path, (context) => context.json(body))
}
