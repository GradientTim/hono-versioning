// Extract version: the internal helper the subdomain strategy uses to read a version from a host value.
//
// It is not part of the public API, but calling it directly is handy to check how a host will be resolved.
// `undefined` means "no version", which falls back to the default version (or `onError` with `missing`).
//
// $ bun ./examples/subdomain/extract-version.ts
// > Without baseDomain
// >   example.com                    undefined
// >   v1.example.com                 v1
// >   localhost:3000                 undefined
// > With baseDomain 'example.org'
// >   example.org                    undefined
// >   v1.example.org                 v1
// >   v1.example.com                 undefined
// >   beta.v2.example.org            v2

import { extractVersionFromDomain } from '~/utils'
import type { SubDomainVersioningStrategy } from '~/types'

const HOST_COLUMN_WIDTH = 30

const withoutBaseDomain: SubDomainVersioningStrategy = { type: 'subdomain' }
const withBaseDomain: SubDomainVersioningStrategy = { type: 'subdomain', baseDomain: 'example.org' }

function show(host: string, strategy: SubDomainVersioningStrategy) {
  console.log('>  ', host.padEnd(HOST_COLUMN_WIDTH), extractVersionFromDomain(host, strategy))
}

console.log('> Without baseDomain')
for (const host of ['example.com', 'v1.example.com', 'localhost:3000']) {
  show(host, withoutBaseDomain)
}

console.log(`> With baseDomain '${withBaseDomain.baseDomain}'`)
for (const host of ['example.org', 'v1.example.org', 'v1.example.com', 'beta.v2.example.org']) {
  show(host, withBaseDomain)
}
