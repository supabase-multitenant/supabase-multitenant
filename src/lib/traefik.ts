import { promises as fs } from 'fs'
import * as path from 'path'

import {
  PANEL_CONTAINER_NAME,
  PRODUCT_NAME,
  PRODUCT_SLUG,
  getTraefikDynamicPath,
} from './paths'

/**
 * Traefik dynamic configuration generator for Supabase Multitenant projects
 * Creates routing rules for each project's custom domain
 */

interface TraefikConfig {
  projectSlug: string
  domain: string        // API domain (Kong)
  studioDomain?: string // Studio domain (optional, separate from API)
  kongPort: number
  studioPort: number
}

/**
 * Build the Traefik routing YAML for a single Supabase project.
 * Pure function: does not touch the filesystem.
 */
export function buildProjectTraefikConfig(config: TraefikConfig): string {
  const { projectSlug, domain, studioDomain, kongPort, studioPort } = config

  // Build routers section based on which domains are configured
  let routersConfig = ''
  let servicesConfig = ''

  // API domain configuration
  if (domain) {
    routersConfig += `
    # Main API router (Kong gateway)
    ${projectSlug}-api:
      rule: "Host(\`${domain}\`)"
      entryPoints:
        - websecure
      service: ${projectSlug}-api
      tls:
        certResolver: letsencrypt
      priority: 10
    
    # HTTP redirect for API
    ${projectSlug}-api-http:
      rule: "Host(\`${domain}\`)"
      entryPoints:
        - web
      middlewares:
        - https-redirect
      service: ${projectSlug}-api
      priority: 5`

    servicesConfig += `
    ${projectSlug}-api:
      loadBalancer:
        servers:
          - url: "http://${projectSlug}-kong:${kongPort}"
        healthCheck:
          path: /health
          interval: 30s
          timeout: 5s`
  }

  // Studio domain configuration
  if (studioDomain) {
    routersConfig += `
    
    # Studio router
    ${projectSlug}-studio:
      rule: "Host(\`${studioDomain}\`)"
      entryPoints:
        - websecure
      service: ${projectSlug}-studio
      tls:
        certResolver: letsencrypt
      priority: 10
    
    # HTTP redirect for Studio
    ${projectSlug}-studio-http:
      rule: "Host(\`${studioDomain}\`)"
      entryPoints:
        - web
      middlewares:
        - https-redirect
      service: ${projectSlug}-studio
      priority: 5`

    servicesConfig += `
    
    ${projectSlug}-studio:
      loadBalancer:
        servers:
          - url: "http://${projectSlug}-studio:${studioPort}"`
  }

  return `# Auto-generated Traefik routing for project: ${projectSlug}
# API Domain: ${domain || 'not configured'}
# Studio Domain: ${studioDomain || 'not configured'}
# Generated at: ${new Date().toISOString()}

http:
  routers:${routersConfig}

  middlewares:
    https-redirect:
      redirectScheme:
        scheme: https
        permanent: true

  services:${servicesConfig}
`
}

/**
 * Generate Traefik routing configuration for a Supabase project
 * Supports separate domains for API (Kong) and Studio
 */
export async function generateProjectTraefikConfig(config: TraefikConfig): Promise<void> {
  const { projectSlug } = config

  const traefikConfig = buildProjectTraefikConfig(config)

  const configPath = path.join(getTraefikDynamicPath(), `${projectSlug}.yml`)

  // Ensure directory exists
  await fs.mkdir(getTraefikDynamicPath(), { recursive: true })

  // Write the config file
  await fs.writeFile(configPath, traefikConfig)

  console.log(`Traefik config generated for project ${projectSlug} at ${configPath}`)
}

/**
 * Update an existing project's Traefik config with a new domain
 */
export async function updateProjectDomain(
  projectSlug: string,
  newDomain: string,
  kongPort: number,
  studioPort: number
): Promise<void> {
  await generateProjectTraefikConfig({
    projectSlug,
    domain: newDomain,
    kongPort,
    studioPort,
  })
}

/**
 * Remove Traefik configuration for a deleted project
 */
export async function removeProjectTraefikConfig(projectSlug: string): Promise<void> {
  const configPath = path.join(getTraefikDynamicPath(), `${projectSlug}.yml`)

  try {
    await fs.unlink(configPath)
    console.log(`Traefik config removed for project ${projectSlug}`)
  } catch (error) {
    // File may not exist if project never had a custom domain
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`Failed to remove Traefik config for ${projectSlug}:`, error)
    }
  }
}

/**
 * Get the ports used by a project's services from environment variables
 */
export function getProjectPorts(envVars: Record<string, string>): { kongPort: number; studioPort: number } {
  return {
    kongPort: parseInt(envVars.KONG_HTTP_PORT || '8000', 10),
    studioPort: parseInt(envVars.STUDIO_PORT || '3000', 10),
  }
}

/**
 * Check if a domain is properly pointed to this server (basic DNS check)
 * Returns true when the domain resolves to an IP that is also this platform's.
 */
export async function verifyDomainDNS(domain: string): Promise<boolean> {
  const result = await verifyDomain(domain)
  return result.status === 'verified'
}

export type DomainStatus = 'none' | 'pending' | 'verified' | 'failed'

export interface DomainCheck {
  status: DomainStatus
  /** What the domain currently resolves to. */
  addresses: string[]
  /** What it should resolve to: the platform's own public addresses. */
  expected: string[]
}

/** The addresses this platform answers on: whatever the panel's host resolves to. */
export async function platformAddresses(): Promise<string[]> {
  const authUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL
  if (!authUrl) return []
  try {
    const host = new URL(authUrl).hostname
    const dns = await import('dns').then((m) => m.promises)
    return await dns.resolve4(host)
  } catch {
    return []
  }
}

/**
 * Resolve a custom domain and compare it with the platform's addresses.
 *
 * `pending` means DNS has not propagated yet (the name does not resolve), `failed` means it
 * resolves somewhere else, and `verified` means at least one address matches. This is what turns
 * the boolean the UI used to show into a state a person can act on (#152).
 */
export async function verifyDomain(domain: string): Promise<DomainCheck> {
  const expected = await platformAddresses()
  let addresses: string[] = []
  try {
    const dns = await import('dns').then((m) => m.promises)
    addresses = await dns.resolve4(domain)
  } catch {
    addresses = []
  }

  if (addresses.length === 0) return { status: 'pending', addresses, expected }
  const matches = addresses.some((address) => expected.includes(address))
  return { status: matches ? 'verified' : 'failed', addresses, expected }
}

export interface CertificateInfo {
  issuer: string
  subject: string
  validTo: string
  authorized: boolean
}

/**
 * The certificate a visitor would actually receive, read from a TLS handshake.
 *
 * Traefik does not expose its ACME state over a local API worth depending on, and the certificate
 * that matters is the one served on 443, so this is measured there. A handshake that fails (no
 * certificate yet, or an intercepting proxy) returns null.
 */
export async function getCertificateInfo(
  domain: string,
  timeoutMs = 4000
): Promise<CertificateInfo | null> {
  const tls = await import('tls')
  return new Promise((resolve) => {
    let done = false
    const finish = (value: CertificateInfo | null) => {
      if (done) return
      done = true
      resolve(value)
      socket.destroy()
    }
    const socket = tls.connect(
      { host: domain, servername: domain, port: 443, timeout: timeoutMs },
      () => {
        try {
          const cert = socket.getPeerCertificate()
          if (!cert || Object.keys(cert).length === 0) return finish(null)
          const issuer = cert.issuer?.O ?? cert.issuer?.CN ?? ''
          const subject = cert.subject?.CN ?? ''
          finish({
            issuer: Array.isArray(issuer) ? issuer.join(', ') : String(issuer),
            subject: String(subject),
            validTo: cert.valid_to ?? '',
            authorized: socket.authorized,
          })
        } catch {
          finish(null)
        }
      }
    )
    socket.on('error', () => finish(null))
    socket.on('timeout', () => finish(null))
  })
}

/**
 * Build the Traefik routing YAML for the Supabase Multitenant panel itself.
 * Pure function: does not touch the filesystem.
 */
export function buildPanelTraefikConfig(domain: string): string {
  return `# Auto-generated Traefik routing for ${PRODUCT_NAME}
# Domain: ${domain}
# Generated at: ${new Date().toISOString()}

http:
  routers:
    # Panel HTTPS router
    ${PRODUCT_SLUG}:
      rule: "Host(\`${domain}\`)"
      entryPoints:
        - websecure
      service: ${PRODUCT_SLUG}
      tls:
        certResolver: letsencrypt
      priority: 100
    
    # Panel HTTP redirect router
    ${PRODUCT_SLUG}-http:
      rule: "Host(\`${domain}\`)"
      entryPoints:
        - web
      middlewares:
        - https-redirect
      service: ${PRODUCT_SLUG}
      priority: 50

  middlewares:
    https-redirect:
      redirectScheme:
        scheme: https
        permanent: true

  services:
    ${PRODUCT_SLUG}:
      loadBalancer:
        servers:
          - url: "http://panel:3000"
`
}

/**
 * Give the panel's own host a FILE-provider route, like Studio already has.
 *
 * Coolify routes the panel through Traefik's Docker provider, which has to re-discover the
 * recreated container after every deploy; until it does, requests hit the catch-all and get 503
 * for one to three minutes. A file-provider router pointing at the stable `panel` network alias
 * (the compose service name, which every new container keeps) takes over immediately, because the
 * alias resolves to whichever container is current. Coolify's own labels are left untouched; this
 * router just wins on priority.
 *
 * Written at panel start and idempotent on purpose: if the dynamic directory is ever emptied, the
 * next boot restores it.
 */
export async function ensurePanelFileRoute(): Promise<string | null> {
  const authUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL
  if (!authUrl) return null
  let host: string
  try {
    host = new URL(authUrl).hostname
  } catch {
    return null
  }

  const name = 'supabase-multitenant-panel-file'
  const config = `# Auto-generated: the panel's own host via the stable \`panel\` alias (#108)
# Priority above the Docker-provider route so a recreated container needs no re-discovery.
http:
  routers:
    ${name}-http:
      rule: Host(\`${host}\`)
      entryPoints: [http]
      service: ${name}
      middlewares: [${name}-redirect]
      priority: 200
    ${name}-https:
      rule: Host(\`${host}\`)
      entryPoints: [https]
      service: ${name}
      tls:
        certResolver: letsencrypt
      priority: 200
  middlewares:
    ${name}-redirect:
      redirectScheme:
        scheme: https
        permanent: true
  services:
    ${name}:
      loadBalancer:
        servers:
          - url: "http://panel:3000"
`
  const configPath = path.join(getTraefikDynamicPath(), `${name}.yml`)
  await fs.mkdir(getTraefikDynamicPath(), { recursive: true })
  await fs.writeFile(configPath, config)
  return configPath
}

/**
 * Generate Traefik routing configuration for the Supabase Multitenant panel
 *//**
 * Generate Traefik routing configuration for the Supabase Multitenant panel
 */
export async function generatePanelTraefikConfig(domain: string): Promise<void> {
  const traefikConfig = buildPanelTraefikConfig(domain)

  const configPath = path.join(getTraefikDynamicPath(), 'panel.yml')

  // Ensure directory exists
  await fs.mkdir(getTraefikDynamicPath(), { recursive: true })

  // Write the config file
  await fs.writeFile(configPath, traefikConfig)

  console.log(`Panel Traefik config generated at ${configPath}`)
}

/**
 * Remove Traefik configuration for the panel domain
 */
export async function removePanelTraefikConfig(): Promise<void> {
  const configPath = path.join(getTraefikDynamicPath(), 'panel.yml')

  try {
    // Write empty config (just a comment)
    const emptyConfig = `# ${PRODUCT_NAME} Panel Routing
# No custom domain configured - access via IP:3000
`
    await fs.writeFile(configPath, emptyConfig)
    console.log(`Panel Traefik config cleared at ${configPath}`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('Failed to remove panel Traefik config:', error)
    }
  }
}
