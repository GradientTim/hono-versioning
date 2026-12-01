/**
 * A registered version as listed by the discovery endpoint.
 *
 * Optional fields are left out when they don't apply, so a version without aliases or deprecation is `{ version }`.
 */
export interface VersionInfo {
  /** The registered version key, e.g. `'v1'`. */
  version: string
  /** Aliases pointing to this version, e.g. `['latest']`. Left out when there are none. */
  aliases?: string[]
  /** When the version was (or will be) deprecated, as an ISO 8601 string. */
  deprecatedAt?: string
  /** When the version stops working, as an ISO 8601 string. */
  sunsetAt?: string
  /** Documentation about the deprecation, e.g. a migration guide. */
  link?: string
  /** Documentation about the sunset policy. */
  sunsetLink?: string
}

/**
 * The body of the discovery endpoint, passed to {@link DiscoveryOptions.transform}.
 */
export interface VersionsInfo {
  /** The default version key. */
  default: string
  /** Every registered version, in the order of the `versions` option. */
  versions: VersionInfo[]
}

/**
 * Fine-grained configuration for {@link VersioningOptions.discovery}.
 *
 * @template TPath The path of the discovery endpoint.
 * @template TOutput The response body returned by `transform`.
 */
export interface DiscoveryOptions<TPath extends string = string, TOutput = unknown> {
  /**
   * The path of the discovery endpoint. Must start with `/`. With the uri strategy, its first segment must not be a
   * version key or alias.
   *
   * @default '/versions'
   */
  path?: TPath

  /**
   * Builds a custom response body from the version list. Called once, when `versioning()` is called.
   * The result is sent as JSON.
   */
  transform?: (info: VersionsInfo) => TOutput
}
