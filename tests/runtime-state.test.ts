import { describe, it, expect } from 'vitest'
import { displayStatus, runtimeStates } from '../src/lib/runtime-state'

describe('runtimeStates', () => {
  const lines = [
    'a-1-db|Up 2 hours (healthy)',
    'a-1-rest|Up 2 hours',
    'a-1-auth|Up 2 hours (healthy)',
    'b-2-db|Up 3 days (healthy)',
    'b-2-rest|Up 3 days (unhealthy)',
    'a-1-studio|Exited (143) 3 weeks ago',
    'c-3-db|Exited (0) 2 days ago',
    'a-1-extra-db|Up 1 hour (healthy)',
    'coolify-db|Up 9 days (healthy)',
  ]
  const out = runtimeStates(['a-1', 'b-2', 'c-3', 'ghost-4', 'a-1-extra'], lines)

  it('is running when db and rest are up and nothing is unhealthy', () => {
    expect(out['a-1']).toEqual({ state: 'running', problems: [] })
  })
  it('does not call a deliberately stopped optional service a problem', () => {
    expect(out['a-1'].state).toBe('running')
  })
  it('is degraded, naming the culprit, when something is unhealthy', () => {
    expect(out['b-2'].state).toBe('degraded')
    expect(out['b-2'].problems).toEqual(['b-2-rest'])
  })
  it('is down when the database is not up', () => {
    expect(out['c-3'].state).toBe('down')
  })
  it('is missing when the project has no containers at all (#161 ghost rows)', () => {
    expect(out['ghost-4']).toEqual({ state: 'missing', problems: [] })
  })
  it('gives a container to the longest matching slug', () => {
    expect(out['a-1-extra'].state).toBe('degraded') // db up, no rest
    expect(out['a-1'].problems).toEqual([])
  })
})

describe('displayStatus', () => {
  it('keeps the row status when the runtime agrees or is unknown', () => {
    expect(displayStatus('active', { state: 'running', problems: [] })).toBe('active')
    expect(displayStatus('active', null)).toBe('active')
  })
  it('never lets an active row hide a missing or down project', () => {
    expect(displayStatus('active', { state: 'missing', problems: [] })).toBe('missing')
    expect(displayStatus('active', { state: 'down', problems: ['x-db'] })).toBe('down')
    expect(displayStatus('active', { state: 'degraded', problems: ['x-rest'] })).toBe('degraded')
  })
  it('leaves a paused project paused even though its containers are stopped', () => {
    expect(displayStatus('paused', { state: 'down', problems: ['x-db'] })).toBe('paused')
  })
})
