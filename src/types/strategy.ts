import type { Context } from 'hono'

/**
 * Defines the supported strategies for resolving or exposing an API version.
 *
 * The selected strategy determines where version information is expected to appear
 * in a request, such as in the request URI, query string, header, media type, or
 * subdomain.
 */
export type VersioningStrategyType = 'uri' | 'query' | 'header' | 'mediaType' | 'subdomain'

/**
 * Represents the versioning strategy configuration used by selectors.
 *
 * This type includes all versioning strategy options except URI-based versioning,
 * ensuring selector-specific version resolution is limited to supported strategies.
 */
export type SelectorVersioningStrategyType = Exclude<VersioningStrategyType, 'uri'>

/**
 * Defines the common contract for an API versioning strategy.
 *
 * A versioning strategy determines where version information is expected to be
 * read from, such as the request URI, a query parameter, or a request header.
 * It may also indicate whether requests that omit an explicit version should be
 * redirected to the default version when supported by the implementation.
 */
export interface BaseVersioningStrategy {
  /**
   * Specifies the versioning strategy to apply.
   */
  type: VersioningStrategyType

  /**
   * Indicates whether to use the default redirect behavior when no explicit redirect handling is provided.
   */
  redirectDefault?: boolean
}

/**
 * Describes why a requested version could not be served.
 *
 * No version was provided while default redirection is disabled, the provided version is not registered,
 * or the version is past its sunset date and configured with `afterSunset: 'gone'`.
 */
export type VersionErrorReason =
  | { reason: 'missing' } // No version sent and redirectDefault: false
  | { reason: 'unknown'; raw: string } // Version sent, but not registered
  | { reason: 'sunset'; version: string; sunsetAt: Date } // Version is past its sunset with afterSunset: 'gone'

/**
 * Describes a version negotiation error, including the underlying reason and
 * contextual details about how the requested version was resolved.
 *
 * Used when an API version cannot be matched against the registered versions
 * after reading version information from a supported request source.
 */
export type VersionErrorInfo = VersionErrorReason & {
  strategy: SelectorVersioningStrategyType
  name: string // Header or query name that was read, e.g. 'X-API-Version', 'version', 'Accept', 'Host' or 'X-Forwarded-Host'
  available: string[] // Registered version keys, e.g. ['v1', 'v2']
}

/**
 * Handles errors that occur during version resolution, validation, or negotiation.
 *
 * Implementations receive the current request context and details describing the
 * version-related failure, then produce a response synchronously or asynchronously.
 *
 * @param context The active request context associated with the version error.
 * @param info Details about the version error, including information needed to build an appropriate response.
 * @returns A response to send for the version error, or a promise that resolves to one.
 */
export type VersionErrorHandler = (context: Context, info: VersionErrorInfo) => Response | Promise<Response>

/**
 * Describes a request to a sunset version with the uri strategy. Missing or unknown versions are plain 404s there.
 */
export type UriVersionErrorInfo = Extract<VersionErrorReason, { reason: 'sunset' }> & {
  strategy: 'uri'
  name: 'path'
  available: string[] // Registered version keys, e.g. ['v1', 'v2']
}

/**
 * Handles requests to a sunset version with the uri strategy.
 *
 * @param context The active request context.
 * @param info Details about the sunset version.
 * @returns A response to send, or a promise that resolves to one.
 */
export type UriVersionErrorHandler = (context: Context, info: UriVersionErrorInfo) => Response | Promise<Response>

/**
 * Defines a versioning strategy for selector-based version resolution.
 *
 * Extends the base versioning strategy contract with support for handling
 * version-related errors that may occur while resolving or applying a selector.
 * Implementations determine how selectors are interpreted across versioned
 * resources and how failures are handled during version selection.
 */
export interface BaseSelectorVersioningStrategy extends BaseVersioningStrategy {
  /**
   * Called when the version is missing, unknown or sunset. Defaults to `defaultVersionErrorHandler`, which throws a
   * 400 (410 for sunset versions).
   */
  onError?: VersionErrorHandler
}

/**
 * Defines a versioning strategy that resolves API versions from the request URI.
 *
 * This strategy is used when version information is encoded directly in the
 * path or structure of the URI and is identified by the `uri` strategy type.
 */
export interface UriVersioningStrategy extends BaseVersioningStrategy {
  /**
   * Identifies the strategy as a URI type.
   */
  type: 'uri'

  /**
   * Called when a version past its sunset date with `afterSunset: 'gone'` is requested. Unknown versions are plain
   * 404s with this strategy. Defaults to `defaultVersionErrorHandler`, which throws a 410.
   */
  onError?: UriVersionErrorHandler
}

/**
 * Defines a versioning strategy that resolves version information from a query selector.
 *
 * This strategy is intended for configurations where the selected version is identified
 * through query-based data rather than another selector source. An optional query name
 * may be used by implementations to target a specific query when resolving or applying
 * version-related behavior.
 */
export interface QueryVersioningStrategy extends BaseSelectorVersioningStrategy {
  /**
   * Identifies the strategy as a query type.
   */
  type: 'query'

  /**
   * The query name used to identify the version.
   * @default version
   */
  queryName?: string
}

/**
 * Defines a header-based versioning strategy for resolving the requested API version.
 *
 * This strategy reads version information from an HTTP request header and delegates
 * version selection behavior to the base selector versioning strategy contract.
 */
export interface HeaderVersioningStrategy extends BaseSelectorVersioningStrategy {
  /**
   * Identifies the strategy as a header type.
   */
  type: 'header'

  /**
   * The header name used to identify the version.
   * @default X-API-Version
   */
  headerName?: string
}

/**
 * Represents a vendor-specific media type identifier.
 */
export interface VendorMediaType {
  /**
   * The vendor name, e.g. `example` for `Accept: application/vnd.example.v2+json`.
   */
  vendor: string
  parameter?: never
}

/**
 * Represents a parameter-specific media type identifier.
 */
export interface ParameterMediaType {
  vendor?: never
  /**
   * The media type parameter name, e.g. `version` for `Accept: application/json; version=v2`.
   */
  parameter: string
}

/**
 * Represents a media type that is identified either by a vendor-specific media type
 * or by a media type with additional parameters.
 *
 * Use this type when a value may conform to either supported media type form.
 */
export type VendorOrParameterMediaType = VendorMediaType | ParameterMediaType

/**
 * Defines a versioning strategy that resolves API versions from the request
 * media type.
 *
 * Combines selector-based versioning behavior with media type matching rules
 * based on vendor-specific media types or media type parameters. This strategy
 * is intended for APIs where version negotiation is performed through media
 * negotiation headers rather than through the URL, query string, or a dedicated
 * version header.
 */
export type MediaTypeVersioningStrategy = BaseSelectorVersioningStrategy &
  VendorOrParameterMediaType & {
    type: 'mediaType'
  }

/**
 * Defines a versioning strategy that resolves API versions from the subdomain of the request host.
 *
 * With `baseDomain`, the version is the label directly in front of it, e.g. `v1` in `v1.api.example.com`.
 * Without it, the version is the leftmost label of a host with at least three labels. IP addresses never
 * resolve to a version.
 */
export interface SubDomainVersioningStrategy extends BaseSelectorVersioningStrategy {
  /**
   * Identifies the strategy as a subdomain type.
   */
  type: 'subdomain'

  /**
   * The base domain used as the root host for resolving or constructing domain-related values.
   */
  baseDomain?: string

  /**
   * Determines whether the host value should be trusted from forwarding headers, such as `X-Forwarded-Host`.
   *
   * When disabled or omitted, the direct request host is used instead.
   */
  trustForwardedHost?: boolean
}

/**
 * Defines the supported strategies for resolving an API version from an incoming request selector.
 */
export type SelectorVersioningStrategy =
  | QueryVersioningStrategy
  | HeaderVersioningStrategy
  | MediaTypeVersioningStrategy
  | SubDomainVersioningStrategy

/**
 * Defines the supported strategies for resolving an API version from an incoming request.
 */
export type VersioningStrategy = UriVersioningStrategy | SelectorVersioningStrategy

/**
 * The `strategy` option as `versioning()` accepts it. `type`, the header/query/parameter name and the vendor are
 * separate type parameters so they're inferred as literals even when `onError` is written inline with untyped
 * parameters.
 */
export type InferableVersioningStrategy<
  TType extends VersioningStrategy['type'],
  TName extends string,
  TVendor extends string = never,
> = TType extends 'header'
  ? HeaderVersioningStrategy & { type: TType; headerName?: TName }
  : TType extends 'query'
    ? QueryVersioningStrategy & { type: TType; queryName?: TName }
    : TType extends 'mediaType'
      ? MediaTypeVersioningStrategy & { type: TType; parameter?: TName; vendor?: TVendor }
      : TType extends 'subdomain'
        ? SubDomainVersioningStrategy & { type: TType }
        : UriVersioningStrategy & { type: TType }
