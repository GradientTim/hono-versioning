import type { JSONParsed } from 'hono/utils/types'
import type { MergeSchemaPath } from 'hono/types'
import type { Hono, Schema } from 'hono'

import type { defaultDiscoveryPath, defaultVersioningHeaderName, defaultVersioningQueryName } from '~/defaults'
import type { HttpStatus } from '~/constants'

import type { VersionsInfo } from './discovery'

/**
 * Extracts the schema type associated with a Hono application type.
 *
 * Resolves to the inferred schema parameter when the provided type extends
 * `Hono`; otherwise resolves to `never`.
 *
 * @template TType The type from which to extract the Hono schema.
 */
export type SchemaOf<TType> = TType extends Hono<any, infer TSchema, any> ? TSchema : never

/**
 * The version map extended with every alias, each mapped to the app of the version it points to.
 *
 * Passing it to the schema types makes aliases show up in the typed client like versions,
 * e.g. `client.latest.users.$get()` or `{ header: { 'X-API-Version': 'latest' } }`.
 *
 * @template TVersions Mapping of version keys to Hono applications.
 * @template TAliases Mapping of alias names to version keys.
 */
export type WithAliases<
  TVersions extends Record<string, Hono<any, any, any>>,
  TAliases extends Record<string, keyof TVersions>,
> = TVersions & { [TAlias in keyof TAliases & string]: TVersions[TAliases[TAlias]] }

/**
 * The values that select {@link TKey}: the version key itself and every alias pointing to it.
 *
 * Selector strategies add aliases to the accepted values of their version instead of adding a schema per alias,
 * so every path keeps one schema per version.
 *
 * @template TKey Version key, e.g. `v3`.
 * @template TAliases Mapping of alias names to version keys.
 */
export type VersionValue<TKey extends string, TAliases> =
  | TKey
  | { [TAlias in keyof TAliases & string]: TAliases[TAlias] extends TKey ? TAlias : never }[keyof TAliases & string]

/**
 * Produces a schema type whose operations accept additional version input.
 *
 * For each path and method in the provided schema, this type preserves the
 * original operation definition while merging its `input` type with the
 * supplied version input type. Operations without an `input` field are left
 * unchanged.
 *
 * This is useful for deriving schema definitions that require version-related
 * input data across all operations without modifying the original schema type.
 *
 * @template TSchema Schema to transform.
 * @template TVersionInput Additional version input fields to merge into each operation input.
 */
export type WithVersionInput<TSchema extends Schema, TVersionInput> = {
  [TPath in keyof TSchema]: {
    [TMethod in keyof TSchema[TPath]]: TSchema[TPath][TMethod] extends {
      input: infer TInput
    }
      ? Omit<TSchema[TPath][TMethod], 'input'> & {
          input: TInput & TVersionInput
        }
      : TSchema[TPath][TMethod]
  }
}

/**
 * Describes the input shape used to carry a versioned strategy identifier in either
 * request headers or query parameters.
 *
 * The resolved object shape depends on {@link TType}: when it is `header`, the
 * strategy data is represented as header input; otherwise, it is represented as
 * query input.
 *
 * @template TType Determines whether the strategy data is represented as header input or query input.
 * @template TName Name of the strategy field.
 * @template TVersion Version value associated with the strategy field.
 */
export type StrategyInput<TType, TName extends string, TVersion extends string> = TType extends 'header'
  ? { header: Record<TName, TVersion> }
  : { query: Record<TName, TVersion> }

/**
 * Produces a union of version-specific schemas by applying a selector input to each
 * versioned Hono application schema.
 *
 * The selector input is derived from the configured selector location, selector
 * name, and version key. Each resulting schema is constrained to valid Schema
 * entries.
 *
 * @template TVersions Record of version keys mapped to Hono applications.
 * @template TType Selector location, either "header" or "query".
 * @template TName Name of the header or query parameter used to select a version.
 * @template TAliases Mapping of alias names to version keys, accepted as values next to the version key.
 */
export type SelectorSchema<
  TVersions extends Record<string, Hono<any, any, any>>,
  TType extends 'header' | 'query',
  TName extends string,
  TAliases = {},
> = Extract<
  {
    [TKey in keyof TVersions & string]: WithVersionInput<
      SchemaOf<TVersions[TKey]>,
      StrategyInput<TType, TName, VersionValue<TKey, TAliases>>
    >
  }[keyof TVersions & string],
  Schema
>

/**
 * The schemas of all versions on the same paths, without extra version input.
 *
 * Used when the version is not part of the request input the client builds per call, e.g. the subdomain
 * strategy, where the version is picked once through the client's base URL (`hc('http://v1.api.example.com')`).
 *
 * @template TVersions Record of version keys mapped to Hono applications.
 */
export type SharedPathSchema<TVersions extends Record<string, Hono<any, any, any>>> = Extract<
  {
    [TKey in keyof TVersions & string]: SchemaOf<TVersions[TKey]>
  }[keyof TVersions & string],
  Schema
>

/**
 * Ends the version in an `Accept` value, so `v1` does not match `v10`: the end of the value,
 * a structured syntax suffix (`+json`), a parameter (`;q=0.9`) or the next media type (`, text/html`).
 */
type AcceptVersionBoundary = '' | `+${string}` | `;${string}` | `,${string}`

/**
 * An `Accept` value that contains the vendor media type of {@link TVersion}, e.g.
 * `application/vnd.example.v1+json` or `application/json, application/vnd.example.v1+json;q=0.9`.
 *
 * Other media types may be listed around it, as HTTP allows. The type does not look at `q` weights,
 * so the runtime may still pick another listed version with a higher weight.
 *
 * @template TVendor Vendor name, e.g. `example`.
 * @template TVersion Version key, e.g. `v1`.
 */
export type VendorAccept<
  TVendor extends string,
  TVersion extends string,
> = `${string}application/vnd.${TVendor}.${TVersion}${AcceptVersionBoundary}`

/**
 * An `Accept` value that contains a media type with the version parameter, e.g.
 * `application/json; version=v1` or `text/html, application/json;version=v1`.
 *
 * @template TParameter Parameter name, e.g. `version`.
 * @template TVersion Version key, e.g. `v1`.
 */
export type ParameterAccept<
  TParameter extends string,
  TVersion extends string,
> = `${string};${' ' | ''}${TParameter}=${TVersion}${Exclude<AcceptVersionBoundary, `+${string}`>}`

/**
 * The schemas of all versions on the same paths, each requiring an `Accept` header that selects that version.
 *
 * @template TVersions Record of version keys mapped to Hono applications.
 * @template TFormat Whether the version is read from a vendor media type or a media type parameter.
 * @template TValue The vendor or parameter name.
 * @template TAliases Mapping of alias names to version keys, accepted next to the version key.
 */
export type AcceptSchema<
  TVersions extends Record<string, Hono<any, any, any>>,
  TFormat extends 'vendor' | 'parameter',
  TValue extends string,
  TAliases = {},
> = Extract<
  {
    [TKey in keyof TVersions & string]: WithVersionInput<
      SchemaOf<TVersions[TKey]>,
      {
        header: {
          Accept: TFormat extends 'vendor'
            ? VendorAccept<TValue, VersionValue<TKey, TAliases>>
            : ParameterAccept<TValue, VersionValue<TKey, TAliases>>
        }
      }
    >
  }[keyof TVersions & string],
  Schema
>

/**
 * The schema of the media type strategy: a typed `Accept` header for the configured vendor or parameter.
 *
 * Falls back to {@link SharedPathSchema} when neither could be inferred.
 *
 * @template TVersions Record of version keys mapped to Hono applications.
 * @template TParameter Inferred `parameter` option, `never` when not set.
 * @template TVendor Inferred `vendor` option, `never` when not set.
 * @template TAliases Mapping of alias names to version keys.
 */
export type MediaTypeSchema<
  TVersions extends Record<string, Hono<any, any, any>>,
  TParameter extends string,
  TVendor extends string,
  TAliases = {},
> = [TVendor] extends [never]
  ? [TParameter] extends [never]
    ? SharedPathSchema<TVersions>
    : AcceptSchema<TVersions, 'parameter', TParameter, TAliases>
  : AcceptSchema<TVersions, 'vendor', TVendor, TAliases>

/**
 * Resolves to the provided name type when it is available, otherwise to a fallback name.
 *
 * Uses a non-distributive conditional check so that `never` is treated as an absent name rather than distributing over a union.
 *
 * @template TName - Candidate string literal name. If it is `never`, the fallback is used.
 * @template TFallback - Fallback string literal name used when `TName` is `never`.
 */
export type NameOr<TName extends string, TFallback extends string> = [TName] extends [never] ? TFallback : TName

/**
 * Describes the schema used to resolve and expose versioned Hono applications.
 *
 * The selected schema depends on the configured version selection strategy:
 * - When `TType` is `"header"`, versions are selected from a request header.
 * - When `TType` is `"query"`, versions are selected from a query parameter.
 * - When `TType` is `"mediaType"`, versions are selected from a typed `Accept` header.
 * - When `TType` is `"subdomain"`, all versions share the same paths without extra input.
 * - For the `"uri"` strategy, each version is mounted under its key, the default version at the root.
 *
 * Aliases are accepted as version values by the selector strategies and mounted under their own path by the
 * `"uri"` strategy. The subdomain strategy has no version input, so aliases don't change its schema.
 *
 * If no explicit selector name is provided, the corresponding default name is used
 * for header or query based version selection.
 *
 * @template TVersions Mapping of version identifiers to Hono application instances.
 * @template TDefault Default version key used when no explicit version is selected.
 * @template TType Version selection strategy.
 * @template TName Optional header, query or media type parameter name used to select a version.
 * @template TVendor Optional vendor name of the media type strategy.
 * @template TAliases Optional mapping of alias names to version keys.
 */
export type VersionSchema<
  TVersions extends Record<string, Hono<any, any, any>>,
  TDefault extends keyof TVersions,
  TType extends string,
  TName extends string,
  TVendor extends string = never,
  TAliases extends Record<string, keyof TVersions> = {},
> = TType extends 'header'
  ? SelectorSchema<TVersions, 'header', NameOr<TName, typeof defaultVersioningHeaderName>, TAliases>
  : TType extends 'query'
    ? SelectorSchema<TVersions, 'query', NameOr<TName, typeof defaultVersioningQueryName>, TAliases>
    : TType extends 'mediaType'
      ? MediaTypeSchema<TVersions, TName, TVendor, TAliases>
      : TType extends 'subdomain'
        ? SharedPathSchema<TVersions>
        : VersionedSchema<WithAliases<TVersions, TAliases>, TDefault>

/**
 * Represents the combined route schema for a set of versioned Hono applications.
 *
 * The resulting schema includes each versioned application's schema mounted under
 * its version key as a path prefix, and also includes the default version's schema
 * mounted at the root path.
 *
 * @template TVersions Mapping of version names to Hono applications.
 * @template TDefault Version key whose schema is exposed at the root path.
 */
export type VersionedSchema<TVersions extends Record<string, Hono<any, any, any>>, TDefault extends keyof TVersions> =
  | {
      [TKey in keyof TVersions & string]: MergeSchemaPath<SchemaOf<TVersions[TKey]>, `/${TKey}`>
    }[keyof TVersions & string]
  | MergeSchemaPath<SchemaOf<TVersions[TDefault]>, '/'>

/**
 * The schema of the discovery endpoint, `never` when discovery is off.
 *
 * The endpoint takes no version input with any strategy, as it answers before a version is picked.
 *
 * @template TDiscovery `false` when discovery is off.
 * @template TPath Inferred `path` option, `never` when not set.
 * @template TOutput Inferred return type of `transform`, `never` when not set.
 */
export type DiscoverySchema<TDiscovery extends boolean, TPath extends string, TOutput> = [TDiscovery] extends [false]
  ? never
  : Record<
      NameOr<TPath, typeof defaultDiscoveryPath>,
      {
        $get: {
          input: {}
          output: JSONParsed<[TOutput] extends [never] ? VersionsInfo : TOutput>
          outputFormat: 'json'
          status: typeof HttpStatus.OK
        }
      }
    >
