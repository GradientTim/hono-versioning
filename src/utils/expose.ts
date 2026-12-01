import type { ExposeVersionOptions, VersioningStrategy } from '~/types'
import {
  defaultExposeAtDefaultVersion,
  defaultExposeAtValidVersion,
  defaultExposeVersionHeaderName,
  defaultVersioningHeaderName,
} from '~/defaults'

import { mutateResponseHeaders } from './strategy'

/**
 * `exposeVersion` with every default applied. Disabled exposure has both flags set to `false`.
 */
export interface ResolvedExposeVersion {
  headerName: string
  atDefaultVersion: boolean
  atValidVersion: boolean
}

/**
 * Normalizes the `exposeVersion` option: `true` uses the defaults, `false` disables it, an object overrides them.
 *
 * Without an explicit `headerName`, the header strategy's request header name is reused, otherwise `X-API-Version`.
 *
 * @param option The `exposeVersion` option.
 * @param strategy The configured strategy, whose header name is reused for the header strategy.
 */
export function resolveExposeVersion(
  option: boolean | ExposeVersionOptions,
  strategy: VersioningStrategy
): ResolvedExposeVersion {
  let headerName = defaultExposeVersionHeaderName
  if (strategy.type === 'header') {
    headerName = strategy.headerName ?? defaultVersioningHeaderName
  }

  if (option === false) {
    return { headerName, atDefaultVersion: false, atValidVersion: false }
  }

  if (option === true) {
    return { headerName, atDefaultVersion: defaultExposeAtDefaultVersion, atValidVersion: defaultExposeAtValidVersion }
  }

  return {
    headerName: option.headerName ?? headerName,
    atDefaultVersion: option.exposeAtDefaultVersion ?? defaultExposeAtDefaultVersion,
    atValidVersion: option.exposeAtValidVersion ?? defaultExposeAtValidVersion,
  }
}

/**
 * Sets the version header on the response, copying it first when its headers are immutable.
 *
 * @param response The response to add the header to.
 * @param headerName The name of the response header.
 * @param version The version key to send.
 */
export function exposeVersionHeader(response: Response, headerName: string, version: string): Response {
  return mutateResponseHeaders(response, (headers) => headers.set(headerName, version))
}
