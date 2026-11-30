import { isIP } from 'node:net'
import type { IncomingMessage, ServerResponse } from 'node:http'

export class Busy extends Error {
  name = 'Busy'
}

export function hostAllowed(header: string | undefined, allowed: true | readonly string[], machine: string): boolean {
  if (allowed === true) return true
  if (!header) return false
  const host = header.trim().toLowerCase()
  const close = host.indexOf(']')
  if (host.startsWith('[') && close < 0) return false
  const name = host.startsWith('[') ? host.slice(1, close) : host.replace(/:\d*$/, '')
  if (isIP(name)) return true
  if (name === 'localhost' || name.endsWith('.localhost') || name === machine.toLowerCase()) return true
  return allowed.some((a) => {
    const x = a.toLowerCase()
    return x === name || (x.startsWith('.') && (x.slice(1) === name || name.endsWith(x)))
  })
}

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => unknown

export function guarded(fn: Handler): Handler {
  return (req, res, next) => {
    void Promise.resolve()
      .then(() => fn(req, res, next))
      .catch((e: Error) => {
        const busy = e instanceof Busy
        if (!res.headersSent) {
          res.statusCode = busy ? 503 : 500
          res.setHeader('content-type', 'application/json')
        }
        if (!res.writableEnded) res.end(JSON.stringify({ error: busy ? 'busy with another change; try again in a moment' : `the dev server failed: ${e.message}` }))
      })
  }
}
