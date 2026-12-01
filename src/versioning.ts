import type { BlankEnv } from 'hono/types'
import type { HonoOptions } from 'hono/hono-base'
import { Hono, type Env } from 'hono'

import {
  assertUriDiscoveryPath,
  buildVersionsInfo,
  deepMerge,
  registerDiscovery,
  resolveAliases,
  resolveDeprecations,
  resolveDiscovery,
  resolveExposeVersion,
} from '~/utils'
import type {
  BuilderVersioningOptions,
  DiscoveryOptions,
  DiscoverySchema,
  InferableVersioningStrategy,
  VersionSchema,
  VersioningStrategy,
} from '~/types'
import { applySelectorStrategy, applyUriStrategy, type StrategySetup } from '~/strategies'
import { defaultVersioningOptions } from '~/defaults'

/**
 * Creates a Hono application that routes requests to registered version-specific applications using the configured versioning strategy.
 *
 * The default version must be present in the provided versions map. If it is not registered, an error is thrown.
 * The same applies to aliases pointing to unregistered versions, to aliases named like a version, and to
 * deprecations of unregistered versions or with `sunsetAt` before `deprecatedAt`, and to a discovery path that
 * doesn't start with `/` or, with the uri strategy, starts with a version key or alias.
 *
 * @param options Versioning configuration containing the registered version applications, the default version, and an optional strategy.
 * @param honoOptions Optional Hono application options used when creating the versioning application.
 * @return A Hono application configured with routes for the registered API versions.
 */
export function versioning<
  TVersions extends Record<string, Hono<any, any, any>>,
  TDefault extends keyof TVersions & string,
  const TType extends VersioningStrategy['type'] = 'uri',
  const TName extends string = never,
  TEnvironment extends Env = BlankEnv,
  const TVendor extends string = never,
  const TAliases extends Record<string, keyof TVersions & string> = {},
  const TDiscovery extends boolean = false,
  const TDiscoveryPath extends string = never,
  TDiscoveryOutput = never,
>(
  options: Omit<BuilderVersioningOptions<TVersions>, 'strategy' | 'aliases' | 'discovery'> & {
    defaultVersion: TDefault
    strategy?: InferableVersioningStrategy<TType, TName, TVendor>
    aliases?: TAliases
    // Path and transform output are separate type parameters, so they're inferred even with an inline `transform`.
    discovery?: TDiscovery | DiscoveryOptions<TDiscoveryPath, TDiscoveryOutput>
  },
  honoOptions: Partial<HonoOptions<TEnvironment>> = {}
): Hono<
  TEnvironment,
  | VersionSchema<TVersions, TDefault, TType, TName, TVendor, TAliases>
  | DiscoverySchema<TDiscovery, TDiscoveryPath, TDiscoveryOutput>,
  '/'
> {
  const versioningApp = new Hono({ ...honoOptions })
  const _options = deepMerge(defaultVersioningOptions, options)

  if (!(_options.defaultVersion in _options.versions)) {
    throw new Error(`Version '${_options.defaultVersion}' cannot be used as default as it is not registered.`)
  }

  const setup: StrategySetup = {
    app: versioningApp,
    versions: Object.entries(_options.versions).map(([version, app]) => ({ version, app })),
    versionKeys: Object.keys(_options.versions),
    aliases: resolveAliases(_options.aliases, _options.versions),
    defaultVersion: _options.defaultVersion,
    defaultVersionApp: _options.versions[_options.defaultVersion],
    redirectDefault: _options.strategy.redirectDefault ?? true,
    exposeVersion: resolveExposeVersion(_options.exposeVersion, _options.strategy),
    deprecations: resolveDeprecations(_options.deprecations, _options.versions),
  }

  applyDiscovery(setup, _options.discovery, _options.strategy)

  switch (_options.strategy.type) {
    case 'uri': {
      applyUriStrategy(setup, _options.strategy)
      break
    }

    case 'query':
    case 'header':
    case 'mediaType':
    case 'subdomain': {
      applySelectorStrategy(setup, _options.strategy)
      break
    }
  }

  return versioningApp
}

/**
 * Registers the discovery endpoint when enabled. Runs before the strategy, so the endpoint is matched first.
 *
 * @param setup The resolved versions, aliases and deprecations.
 * @param option The `discovery` option.
 * @param strategy The configured strategy.
 */
function applyDiscovery(setup: StrategySetup, option: boolean | DiscoveryOptions, strategy: VersioningStrategy) {
  const discovery = resolveDiscovery(option)
  if (!discovery) {
    return
  }
  if (strategy.type === 'uri') {
    assertUriDiscoveryPath(discovery.path, [...setup.versionKeys, ...setup.aliases.map((alias) => alias.alias)])
  }
  const info = buildVersionsInfo(setup)
  registerDiscovery(setup.app, discovery, info)
}
