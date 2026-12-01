import type { Context } from 'hono'

/**
 * What happens to requests of a version or route after its `sunsetAt` date has passed.
 *
 * - `continue`: keep serving it with the deprecation headers.
 * - `gone`: answer with `410 Gone`.
 */
export type AfterSunsetBehavior = 'continue' | 'gone'

/**
 * Marks a version (`versioning({ deprecations })`) or a single route (`deprecated()`) as deprecated.
 *
 * Responses carry the `Deprecation` ([RFC 9745](https://www.rfc-editor.org/rfc/rfc9745)) and `Sunset`
 * ([RFC 8594](https://www.rfc-editor.org/rfc/rfc8594)) headers, plus `Link` entries for the given links.
 * At least one of `deprecatedAt` and `sunsetAt` is required.
 */
export interface DeprecationOptions {
  /**
   * When the version or route was (or will be) deprecated. Sent as `Deprecation: @<unix seconds>`.
   *
   * `true` marks it as deprecated without a known date: the time `versioning()` or `deprecated()` was called is sent,
   * as RFC 9745 only allows dates.
   */
  deprecatedAt?: Date | true

  /**
   * When the version or route stops working. Sent as `Sunset: <HTTP-date>`. Must not be before `deprecatedAt`.
   */
  sunsetAt?: Date

  /**
   * Documentation about the deprecation, e.g. a migration guide. Sent as `Link: <url>; rel="deprecation"`.
   */
  link?: string

  /**
   * Documentation about the sunset policy. Sent as `Link: <url>; rel="sunset"`.
   */
  sunsetLink?: string

  /**
   * What happens after `sunsetAt`. `gone` requires `sunsetAt`.
   *
   * With `versioning()`, `gone` calls the strategy's `onError` with `reason: 'sunset'` (a `410 Gone` by default).
   * With `deprecated()`, it throws an `HTTPException` with status `410`.
   *
   * @default 'continue'
   */
  afterSunset?: AfterSunsetBehavior

  /**
   * Called for every request to the deprecated version or route that is still served, e.g. to log who still uses it.
   * It runs before the request is handled. Not called once the version or route is gone.
   */
  onDeprecated?: DeprecationHandler
}

/**
 * Details passed to {@link DeprecationOptions.onDeprecated}.
 */
export interface DeprecationInfo {
  /** The registered version key, `undefined` for routes marked with `deprecated()`. */
  version: string | undefined
  /** The resolved deprecation date, `undefined` when only `sunsetAt` is set. */
  deprecatedAt: Date | undefined
  sunsetAt: Date | undefined
}

/**
 * Called for requests to a deprecated version or route.
 *
 * @param context The context of the request.
 * @param info The deprecation that applies to the request.
 */
export type DeprecationHandler = (context: Context, info: DeprecationInfo) => void | Promise<void>
