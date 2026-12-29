import { describe, expect, it } from 'vitest'

import { dockerClientEnv } from '../src/lib/compose-env'

describe('compose environment', () => {
  const panel = {
    PATH: '/usr/bin',
    HOME: '/root',
    DOCKER_HOST: 'unix:///var/run/docker.sock',
    NEXTAUTH_SECRET: 's',
    DATABASE_URL: 's',
    BACKUP_CRON_TOKEN: 's',
    PLATFORM_SMTP_PASS: 's',
    POSTGRES_PASSWORD: 's',
    SERVICE_PASSWORD_POSTGRES: 's',
    SHARED_GATEWAY_BASIC_AUTH: 's',
    SOMETHING_ADDED_LATER: 's',
  } as unknown as NodeJS.ProcessEnv

  it('carries only what the docker client needs', () => {
    expect(Object.keys(dockerClientEnv(panel)).sort()).toEqual(['DOCKER_HOST', 'HOME', 'PATH'])
  })
})

describe('a function secret holding a dollar sign', () => {
  it('is written so that compose keeps it as typed', async () => {
    const { serializeEnvFile } = await import('../src/lib/function-secrets')
    expect(serializeEnvFile({ A: 'pa$word', B: 'plain' })).toBe("A='pa$word'\nB=plain\n")
  })
})
