import { describe, expect, it } from 'vitest'

import {
  GATEWAY_CONTAINER,
  adminMountReady,
  clusterNames,
  gatewayBootstrapConfig,
  gatewayConnectCommand,
  gatewayDisconnectCommand,
  listenerNames,
  tenantNetwork,
  tenantNetworkAlias,
  unionClusterDocuments,
} from '../src/lib/tenant-gateway-apply'

const SLUG = 'birth-check-1791919976310'

/**
 * `docker network connect|disconnect [OPTIONS] NETWORK CONTAINER`.
 *
 * This order was got wrong once and the failure looks like something else entirely:
 * docker reports "No such container: <slug>_default" (it read the network name as the
 * container), and the tenant never reaches the gateway. These assertions exist so the
 * order cannot drift again.
 */
describe('network join commands', () => {
  it('puts the network before the container when connecting', () => {
    const command = gatewayConnectCommand(SLUG)
    expect(command.startsWith('docker network connect')).toBe(true)
    expect(command).toContain(`--alias ${SLUG}-gw`)
    expect(command.indexOf(tenantNetwork(SLUG))).toBeLessThan(command.indexOf(GATEWAY_CONTAINER))
  })

  it('puts the network before the container when disconnecting', () => {
    const command = gatewayDisconnectCommand(SLUG)
    expect(command.startsWith('docker network disconnect')).toBe(true)
    expect(command.indexOf(tenantNetwork(SLUG))).toBeLessThan(command.indexOf(GATEWAY_CONTAINER))
  })

  it('names the network the way compose does', () => {
    expect(tenantNetwork(SLUG)).toBe(`${SLUG}_default`)
    expect(tenantNetworkAlias(SLUG, 'gw')).toBe(`${SLUG}-gw`)
  })
})

describe('gateway bootstrap', () => {
  it('watches the config directory for both cds and lds, so a reload needs no restart', () => {
    const yaml = gatewayBootstrapConfig()
    const watched = yaml.match(/watched_directory: \{ path: \/etc\/envoy \}/g) ?? []
    expect(watched).toHaveLength(2)
    expect(yaml).toContain('path: /etc/envoy/cds.yaml')
    expect(yaml).toContain('path: /etc/envoy/lds.yaml')
    expect(yaml).toContain('resource_api_version: V3')
  })

  it('never gives the admin API a TCP address, so tenant code cannot reach it (#165)', () => {
    const yaml = gatewayBootstrapConfig()
    expect(yaml).toContain('pipe:')
    expect(yaml).toContain('path: /run/envoy-admin/admin.sock')
    expect(yaml).toContain('mode: 0600')
    // The gateway is attached to every tenant network; a TCP admin listener leaks every tenant's
    // keys through /config_dump and lets any tenant stop the gateway with /quitquitquit.
    expect(yaml).not.toMatch(/admin:[\s\S]*socket_address/)
    expect(yaml).not.toContain('port_value: 9901')
    expect(yaml).not.toContain('0.0.0.0')
  })
})

const cluster = (name: string) => `    - '@type': type.googleapis.com/envoy.config.cluster.v3.Cluster
      name: ${name}
      connect_timeout: 5s`

const document = (...names: string[]) => `resources:\n${names.map(cluster).join('\n')}\n`

const listener = (name: string) => `  - '@type': type.googleapis.com/envoy.config.listener.v3.Listener
    name: ${name}
    address: {}`

describe('gateway config ordering', () => {
  it('carries old-only clusters into the transitional document, without duplicating shared ones', () => {
    const union = unionClusterDocuments(
      document('a-auth', 'old-rest'),
      document('a-auth', 'b-auth')
    )
    expect(clusterNames(union).sort()).toEqual(['a-auth', 'b-auth', 'old-rest'])
  })

  it('is a no-op when nothing is being removed', () => {
    const next = document('a-auth')
    expect(unionClusterDocuments(document('a-auth'), next)).toBe(next)
  })

  it('reads the listener names a document asks envoy to run', () => {
    const names = listenerNames(`resources:\n${listener('supabase-one')}\n${listener('supabase-two')}\n`)
    expect(names).toEqual(['supabase-one', 'supabase-two'])
  })
})

describe('admin mount pre-flight (#165)', () => {
  it('accepts a gateway that mounts the admin directory', () => {
    const mounts = JSON.stringify([
      { Source: '/data/shared/gateway/envoy', Destination: '/etc/envoy' },
      { Source: '/data/shared/gateway/admin', Destination: '/run/envoy-admin' },
    ])
    expect(adminMountReady(mounts)).toBe(true)
  })

  it('refuses a gateway without it, so the socket bootstrap can never take the plane down', () => {
    expect(adminMountReady(JSON.stringify([{ Destination: '/etc/envoy' }]))).toBe(false)
    expect(adminMountReady('')).toBe(false)
    expect(adminMountReady('not json')).toBe(false)
  })
})
