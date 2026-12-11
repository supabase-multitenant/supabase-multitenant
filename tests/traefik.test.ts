import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  PRODUCT_NAME,
  PRODUCT_SLUG,
} from '../src/lib/paths'
import { ENV_TRAEFIK_DYNAMIC_PATH } from '../src/lib/paths'
import { buildPanelTraefikConfig, buildProjectTraefikConfig, ensurePanelFileRoute } from '../src/lib/traefik'

describe('buildPanelTraefikConfig', () => {
  it('routes the panel through the stable alias, not the recreated container name', () => {
    const yaml = buildPanelTraefikConfig('panel.example.com')

    expect(yaml).toContain(`    ${PRODUCT_SLUG}:`)
    expect(yaml).toContain(`      service: ${PRODUCT_SLUG}`)
    expect(yaml).toContain(`  services:\n    ${PRODUCT_SLUG}:`)
    expect(yaml).toContain('- url: "http://panel:3000"')
    expect(yaml).toContain(`rule: "Host(\`panel.example.com\`)"`)
    expect(yaml).toContain(PRODUCT_NAME)
  })

  it('does not use the old or underscore brand', () => {
    const yaml = buildPanelTraefikConfig('panel.example.com')

    // Needles constructed dynamically so this file does not contain the
    // forbidden tokens as literals (the repo-wide rebrand scan skips tests,
    // but we keep it clean regardless).
    expect(yaml).not.toContain(['supa', 'panel'].join(''))
    expect(yaml).not.toMatch(/supabase_multitenant/)
    expect(yaml).not.toContain(['Supabase-', 'Multitenant'].join(''))
  })
})

describe('buildProjectTraefikConfig', () => {
  it('routes the project API to its Kong service on the API domain', () => {
    const yaml = buildProjectTraefikConfig({
      projectSlug: 'my-proj',
      domain: 'api.example.com',
      kongPort: 8000,
      studioPort: 3000,
    })

    expect(yaml).toContain('my-proj-api:')
    expect(yaml).toContain('service: my-proj-api')
    expect(yaml).toContain('- url: "http://my-proj-kong:8000"')
    expect(yaml).toContain('rule: "Host(`api.example.com`)"')
  })

  it('adds a Studio router and service when a studio domain is provided', () => {
    const yaml = buildProjectTraefikConfig({
      projectSlug: 'my-proj',
      domain: 'api.example.com',
      studioDomain: 'studio.example.com',
      kongPort: 8000,
      studioPort: 3000,
    })

    expect(yaml).toContain('my-proj-studio:')
    expect(yaml).toContain('service: my-proj-studio')
    expect(yaml).toContain('- url: "http://my-proj-studio:3000"')
    expect(yaml).toContain('rule: "Host(`studio.example.com`)"')
  })

  it('omits routers and services when no domain is configured', () => {
    const yaml = buildProjectTraefikConfig({
      projectSlug: 'my-proj',
      domain: '',
      kongPort: 8000,
      studioPort: 3000,
    })

    expect(yaml).not.toContain('-api:')
    expect(yaml).not.toContain('-studio:')
  })
})

describe('ensurePanelFileRoute', () => {
  let dir: string
  let saved: Record<string, string | undefined>

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'panel-route-'))
    saved = {
      [ENV_TRAEFIK_DYNAMIC_PATH]: process.env[ENV_TRAEFIK_DYNAMIC_PATH],
      AUTH_URL: process.env.AUTH_URL,
    }
    process.env[ENV_TRAEFIK_DYNAMIC_PATH] = dir
    process.env.AUTH_URL = 'https://panel.example.com'
  })

  afterEach(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('writes a file-provider route to the stable alias, above the Docker provider', async () => {
    const file = await ensurePanelFileRoute()
    expect(file).toBe(path.join(dir, 'supabase-multitenant-panel-file.yml'))
    const yaml = await fs.readFile(file!, 'utf8')
    expect(yaml).toContain('rule: Host(`panel.example.com`)')
    expect(yaml).toContain('priority: 200')
    expect(yaml).toContain('- url: "http://panel:3000"')
    expect(yaml).toContain('certResolver: letsencrypt')
  })
})
