/** The parent of a host, with its leading dot: `.213.47.80.26.sslip.io`. */
export function parentDomainOf(hostname: string): string | null {
  const firstDot = hostname.indexOf('.')
  if (firstDot === -1 || firstDot === hostname.length - 1) return null
  return hostname.slice(firstDot)
}

