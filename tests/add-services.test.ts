import { describe, expect, it } from 'vitest'

import {
  optionalServicesForGroups,
  projectComposeFromTemplate,
  spliceOptionalServices,
} from '../src/lib/add-services'
import { parseCompose } from '../src/lib/slim-compose'

const SLUG = 'acme-1'
const PORT = 40001

const template = [
  'name: supabase',
  'services:',
  '  api-gw:',
  '    container_name: supabase-envoy',
  '    image: envoyproxy/envoy:v1.39.1',
  '  auth:',
  '    container_name: supabase-auth',
  '    depends_on:',
  '      db:',
  '        condition: service_healthy',
  '    environment:',
  '      SUPABASE_URL: http://api-gw:8000',
  '  rest:',
  '    container_name: supabase-rest',
  '  realtime:',
  '    container_name: supabase-realtime',
  '    depends_on:',
  '      db:',
  '        condition: service_healthy',
  '  storage:',
  '    container_name: supabase-storage',
  '    environment:',
  '      IMGPROXY_URL: http://imgproxy:5001',
  '      API: http://api-gw:8000',
  '  functions:',
  '    container_name: supabase-edge-functions',
  '  imgproxy:',
  '    container_name: supabase-imgproxy',
  '  meta:',
  '    container_name: supabase-meta',
  '  studio:',
  '    container_name: supabase-studio',
  '    depends_on:',
  '      meta:',
  '        condition: service_started',
  '  db:',
  '    container_name: supabase-db',
  '  supavisor:',
  '    container_name: supabase-pooler',
  'volumes:',
  '  db-config:',
].join('\n')

const born = (optional: Parameters<typeof projectComposeFromTemplate>[1]['optional']) =>
  projectComposeFromTemplate(template, { slug: SLUG, gatewayPort: PORT, optional })

const names = (compose: string) => parseCompose(compose).services.map((s) => s.name).sort()

describe('adding an optional service to an existing project (#148)', () => {
  it('adds storage to a project born without it, built the way creation builds it', () => {
    const current = born([])
    expect(names(current)).not.toContain('storage')

    const { compose, added } = spliceOptionalServices(current, born(['storage']), ['storage'])
    expect(added).toEqual(['storage'])
    expect(names(compose)).toContain('storage')
    // Same namespacing and gateway rewiring as a project created with storage.
    expect(compose).toContain(`container_name: ${SLUG}-storage`)
    expect(compose).toContain(`http://${SLUG}-gw:${PORT}`)
    expect(compose).not.toContain('http://api-gw:8000')
  })

  it('leaves every existing line alone', () => {
    const current = born([]).replace('image: envoyproxy', 'image: envoyproxy') + '\n'
    const customised = current.replace(`container_name: ${SLUG}-rest`, `container_name: ${SLUG}-rest\n    restart: always`)
    const { compose } = spliceOptionalServices(customised, born(['realtime']), ['realtime'])
    expect(compose).toContain('restart: always')
    for (const s of parseCompose(customised).services) {
      expect(compose).toContain(`  ${s.name}:`)
    }
    expect(compose).toContain('volumes:\n  db-config:')
  })

  it('is a no-op when the service is already there', () => {
    const current = born(['storage'])
    const { compose, added } = spliceOptionalServices(current, born(['storage']), ['storage'])
    expect(added).toEqual([])
    expect(compose).toBe(current)
  })

  it('adds several at once and only the missing ones', () => {
    const current = born(['realtime'])
    const { added, compose } = spliceOptionalServices(
      current,
      born(['realtime', 'storage', 'functions']),
      ['realtime', 'storage', 'functions']
    )
    expect(added).toEqual(['storage', 'functions'])
    expect(names(compose)).toEqual(expect.arrayContaining(['realtime', 'storage', 'functions']))
    expect(compose.match(/^ {2}realtime:$/gm)).toHaveLength(1)
  })

  it('maps groups to optional services, ignoring core and dashboard', () => {
    expect(optionalServicesForGroups(['core', 'storage', 'dashboard', 'realtime'])).toEqual([
      'realtime',
      'storage',
    ])
  })
})
