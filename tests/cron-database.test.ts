import { describe, expect, it } from 'vitest'

import { hasCronDatabase, withCronDatabase } from '../src/lib/cron-database'

const COMPOSE = `  db:
    command:
      [
        "postgres",
        "-c",
        "config_file=/etc/postgresql/postgresql.conf",
        "-c",
        "log_min_messages=fatal"
      ]
`

describe('the database pg_cron runs in', () => {
  it('is named on the command line, once', () => {
    const on = withCronDatabase(COMPOSE)
    expect(on).toContain('"config_file=/etc/postgresql/postgresql.conf",\n        "-c",\n        "cron.database_name=supabase_multitenant",\n        "-c",')
    expect(withCronDatabase(on)).toBe(on)
    expect(on).toContain('"pg_net.database_name=supabase_multitenant",')
    const older = on.replace('        "-c",\n        "pg_net.database_name=supabase_multitenant",\n', '')
    expect(hasCronDatabase(older)).toBe(false)
    expect(withCronDatabase(older).match(/cron\.database_name/g)).toHaveLength(1)
    expect(hasCronDatabase(COMPOSE)).toBe(false)
  })

  it('refuses a command it does not recognise', () => {
    expect(() => withCronDatabase('services:\n')).toThrow()
  })
})
