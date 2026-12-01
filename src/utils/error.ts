import type { VersionErrorReason } from '~/types'

/**
 * Describes why no version app could be selected: nothing was sent, or what was sent isn't registered.
 *
 * @param raw The version value sent with the request, `undefined` when none was sent.
 */
export function versionErrorReason(raw: string | undefined): VersionErrorReason {
  if (raw === undefined) {
    return { reason: 'missing' }
  }
  return { reason: 'unknown', raw }
}
