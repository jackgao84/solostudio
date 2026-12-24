/**
 * Closes the body tracker's worker to the outside (version 1.15). Imported before the tracker's own code,
 * so it never runs unsealed. The tracker would send usage figures to its maker: vite-body-tracker.ts takes
 * that out of its code, and this is the second lock.
 */
const scope = self as unknown as Record<string, unknown>

/** Only what the page made itself (`blob:`) can be read. */
const read = self.fetch.bind(self)
scope.fetch = (from: RequestInfo | URL, how?: RequestInit): Promise<Response> => {
  const address = from instanceof Request ? from.url : String(from)
  return address.startsWith('blob:') ? read(from, how) : Promise.reject(new TypeError('sealed'))
}
for (const way of ['XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'Worker', 'BroadcastChannel', 'importScripts']) {
  try {
    Object.defineProperty(self, way, { value: undefined, configurable: false, writable: false })
  } catch {
    // Not there, or can't be taken away: the build has no address in it either.
  }
}

// The tracker tells the console all it does; what matters (it failed) is told to the page.
for (const say of ['log', 'info', 'warn', 'error', 'debug'] as const) console[say] = () => undefined

