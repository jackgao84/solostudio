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
/** Every other way a worker has to reach another address, by the start of its name: a newer kind is caught too. */
const WAYS_OUT = /^(XMLHttp|WebSocket|EventSource|WebTransport|Worker$|SharedWorker|BroadcastChannel|importScripts|caches$|FontFace|RTC)/
for (let o: object | null = self; o; o = Object.getPrototypeOf(o) as object | null) {
  for (const name of Object.getOwnPropertyNames(o)) {
    if (!WAYS_OUT.test(name)) continue
    try {
      Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false })
    } catch {
      // Can't be taken away: there is no address left in the tracker's code either.
    }
  }
}

// The tracker tells the console all it does; what matters (it failed) is told to the page.
for (const say of ['log', 'info', 'warn', 'error', 'debug'] as const) console[say] = () => undefined
