import type { Hono } from 'hono'

import type { VersioningStrategy } from './strategy'
import type { DiscoveryOptions } from './discovery'
import type { DeprecationOptions } from './deprecation'

/**
 * Configuration shape used by a builder to enable version-aware routing for a set of
 * Hono applications.
 *
 * This type preserves the required versioning configuration while allowing the remaining
 * versioning options to be provided optionally. It is intended for builder APIs that
 * need a complete version map and fallback selection, but may accept additional
 * versioning behavior only when explicitly configured.
 *
 * @template TVersions Map of version identifiers to Hono application instances.
 * @template TRequired Required subset of the versioning configuration.
 * @template TOptional Optional remainder of the versioning configuration.
 */
export type BuilderVersioningOptions<
  TVersions extends Record<string, Hono>,
  TRequired = Pick<VersioningOptions<TVersions>, 'versions' | 'defaultVersion'>,
  TOptional = Omit<VersioningOptions<TVersions>, keyof TRequired>,
> = TRequired & Partial<TOptional>

/**
 * Configuration for registering and resolving multiple Hono application versions.
 *
 * Describes the available version map, the fallback version used when no explicit
 * version is selected, and the strategy responsible for interpreting version
 * identifiers during request handling.
 *
 * @template TVersions Map of version identifiers to Hono application instances.
 */
export interface VersioningOptions<TVersions extends Record<string, Hono>> {
  /**
   * Collection of available version definitions.
   */
  versions: TVersions

  /**
   * The default version key used when no specific version is selected.
   * Must match one of the string keys defined in the available versions map.
   */
  defaultVersion: keyof TVersions & string

  /**
   * Extra names that resolve to a registered version, e.g. `{ latest: 'v3', stable: 'v2' }`.
   *
   * Clients can request an alias wherever they would send a version (`/latest/users`, `X-API-Version: stable`, ...).
   * Alias names must not clash with a version key. The exposed version header always carries the real version key.
   *
   * @default {}
   */
  aliases: Record<string, keyof TVersions & string>

  /**
   * Defines the versioning strategy used to determine how versions are generated,
   * compared, or applied.
   */
  strategy: VersioningStrategy

  /**
   * Sends the version that handled the request as a response header, so clients can tell which version
   * answered (e.g. when the default version served a request without a version).
   *
   * `true` uses the defaults, `false` turns it off, an object customizes the header name and which
   * responses carry it. Error responses (missing or unknown version) never carry it.
   *
   * Browser JavaScript can only read the header when CORS exposes it, e.g.
   * `cors({ exposeHeaders: ['X-API-Version'] })`.
   *
   * @default { exposeAtDefaultVersion: true, exposeAtValidVersion: false }
   */
  exposeVersion: boolean | ExposeVersionOptions

  /**
   * Marks registered versions as deprecated, e.g. `{ v1: { deprecatedAt: new Date('2026-09-01'), sunsetAt: ... } }`.
   *
   * Responses of a deprecated version carry the `Deprecation`, `Sunset` and `Link` headers. Aliases pointing to a
   * deprecated version are deprecated too. Headers a route already set (e.g. through `deprecated()`) are kept.
   *
   * @default {}
   */
  deprecations: Partial<Record<keyof TVersions & string, DeprecationOptions>>

  /**
   * Adds a `GET` endpoint listing the registered versions, the default version, aliases and deprecations, so clients
   * can discover them at runtime.
   *
   * `true` serves `GET /versions`, an object customizes the path and the response body. The endpoint is matched before
   * the versions, so it takes precedence over a route of the default version on the same path.
   *
   * @default false
   */
  discovery: boolean | DiscoveryOptions
}

/**
 * Fine-grained configuration for {@link VersioningOptions.exposeVersion}.
 */
export interface ExposeVersionOptions {
  /**
   * The name of the response header that carries the version.
   *
   * @default the strategy's `headerName` with the header strategy, otherwise `X-API-Version`
   */
  headerName?: string

  /**
   * Whether to expose the version on responses of the default version, i.e. when the request
   * didn't specify a version.
   *
   * @default true
   */
  exposeAtDefaultVersion?: boolean

  /**
   * Whether to expose the version on responses of an explicitly requested, registered version.
   *
   * @default false
   */
  exposeAtValidVersion?: boolean
}
