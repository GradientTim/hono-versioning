import { HTTPException } from 'hono/http-exception'
import type { MiddlewareHandler } from 'hono'

import { deprecationWrapper, resolveDeprecation, wrapperMiddleware } from '~/utils'
import type { DeprecationOptions } from '~/types'
import { HttpStatus } from '~/constants'

/**
 * Marks a single route as deprecated. Its responses carry the `Deprecation`, `Sunset` and `Link` headers.
 *
 * With `afterSunset: 'gone'`, requests after `sunsetAt` throw an `HTTPException` with status `410`, which the
 * app's `onError` can turn into a custom response.
 *
 * @example
 * ```ts
 * const v2 = new Hono()
 *   .get('/users/search', deprecated({ deprecatedAt: true, link: 'https://docs.example.com/search' }), searchUsers)
 * ```
 *
 * @param options When the route was deprecated, when it stops working and where to read about it.
 * @throws {Error} When neither date is set, a date is invalid, `sunsetAt` is before `deprecatedAt`, or
 * `afterSunset: 'gone'` is used without `sunsetAt`.
 */
export function deprecated(options: DeprecationOptions): MiddlewareHandler {
  const deprecation = resolveDeprecation(options, 'route')

  return wrapperMiddleware(
    deprecationWrapper(deprecation, (_context, sunsetAt) => {
      throw new HTTPException(HttpStatus.GONE, { message: `This endpoint was sunset on ${sunsetAt.toUTCString()}` })
    })
  )
}
