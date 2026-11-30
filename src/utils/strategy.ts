import { type Context, Hono, type MiddlewareHandler } from 'hono'

import type { SelectorVersioningStrategy } from '~/types'
import { defaultVersioningHeaderName, defaultVersioningQueryName } from '~/defaults'
import { MAX_INITIALIZER_HTTP_STATUS_CODE, MIN_INITIALIZER_HTTP_STATUS_CODE } from '~/constants.ts'

export function strategySelectorName(strategy: SelectorVersioningStrategy): string {
  if (strategy.type === 'header') {
    return strategy.headerName ?? defaultVersioningHeaderName
  }
  return strategy.queryName ?? defaultVersioningQueryName
}

export function readStrategyVersion(context: Context, strategy: SelectorVersioningStrategy, name: string) {
  if (strategy.type === 'header') {
    return context.req.header(name)
  }
  return context.req.query(name)
}

export function createHonoAlias(source: Hono): Hono {
  // `route()` wraps each handler with the source's `onError`, so the alias keeps it.
  const mounted = new Hono().route('/', source)
  const alias = new Hono()

  for (const { method, path, handler } of mounted.routes) {
    alias.on(method, path, (context, next) => (handler as MiddlewareHandler)(context, next))
  }

  return alias
}

export function setVaryHttpHeader(response: Response, headerName: string) {
  const varyValue = response.headers.get('Vary')
  if (varyValue !== null) {
    const headerKey = headerName.toLowerCase()
    const values = varyValue.split(',').map((value) => value.trim().toLowerCase())
    if (values.includes('*') || values.includes(headerKey)) {
      // Ignore when the Vary header already accepts any value or the headerName is already present.
      return
    }
    response.headers.set('Vary', `${varyValue}, ${headerName}`)
    return
  }
  response.headers.set('Vary', headerName)
}

export function handleVaryHttpHeader(originResponse: Response, name: string): Response {
  const { status, body } = originResponse

  // Creating a new response with a status code that is not in range of 200..599 would throw an error.
  if (status < MIN_INITIALIZER_HTTP_STATUS_CODE || status > MAX_INITIALIZER_HTTP_STATUS_CODE) {
    return originResponse
  }

  const response = new Response(body, originResponse)

  setVaryHttpHeader(response, name)

  return response
}
