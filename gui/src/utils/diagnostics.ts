/** Never include a callback query, interaction handle or inline resource in diagnostics. */
export function diagnosticPath(url: string, { includeOrigin = false } = {}) {
  try {
    const { protocol, origin, pathname } = new URL(url, location.href)
    if (protocol !== 'http:' && protocol !== 'https:') return '[resource]'
    const path = pathname
      .replace(/\/interactions\/[^/]+/, '/interactions/{interaction}')
      .replace(/\/identity-providers\/[^/]+\/callback$/, '/identity-providers/{provider}/callback')
    return includeOrigin ? origin + path : path
  } catch {
    return '[invalid URL]'
  }
}
