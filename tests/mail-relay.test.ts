import net from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'

// A plain script: the relay container runs it without a build step.
import { startRelay, withSender } from '../scripts/mail-relay.mjs'
import { relayEntry } from '../src/lib/mail-relay'

const b64 = (text: string) => Buffer.from(text).toString('base64')
let server: net.Server | undefined
afterEach(() => void server?.close())

async function dialogue(projects: Record<string, unknown>, lines: string[], sent: unknown[][] = []) {
  server = startRelay({ config: () => ({ projects }), send: async (...args: unknown[]) => void sent.push(args), port: 0 }) as net.Server
  await new Promise((done) => server!.once('listening', done))
  const socket = net.connect((server!.address() as net.AddressInfo).port, '127.0.0.1')
  let replies = ''
  socket.on('data', (chunk) => (replies += chunk))
  socket.write(lines.map((line) => `${line}\r\n`).join(''))
  await new Promise((done) => socket.on('close', done))
  return replies.split('\r\n').filter(Boolean).map((line) => line.slice(0, 3))
}

const projects = { p1: { password: 'pw', recipients: ['member@o.test'], perHour: 2 } }
const signIn = ['EHLO x', 'AUTH LOGIN', b64('p1'), b64('pw')]
const mail = (to: string) => ['MAIL FROM:<anyone@else.test>', `RCPT TO:<${to}>`, 'DATA', 'From: A <a@else.test>', 'Subject: s', '', 'hello', '.']

describe('the mail relay', () => {
  it('passes mail to a member and refuses the third in an hour', async () => {
    const sent: unknown[][] = []
    const replies = await dialogue(projects, [...signIn, ...mail('member@o.test'), ...mail('member@o.test'), ...mail('member@o.test'), 'QUIT'], sent)
    expect(sent).toHaveLength(2)
    expect(sent[0][0]).toEqual(['member@o.test'])
    expect(replies.filter((code) => code === '451')).toHaveLength(1)
  })

  it('takes a tagged address of a member, as the auth service does', async () => {
    expect(await dialogue(projects, [...signIn, ...mail('member+t@o.test'), 'QUIT'])).not.toContain('550')
  })

  it('refuses a stranger, a wrong password and mail without signing in', async () => {
    expect(await dialogue(projects, [...signIn, 'MAIL FROM:<a@b.test>', 'RCPT TO:<stranger@else.test>', 'QUIT'])).toContain('550')
    server?.close()
    expect(await dialogue(projects, ['AUTH LOGIN', b64('p1'), b64('wrong'), 'MAIL FROM:<a@b.test>', 'QUIT'])).toEqual(expect.arrayContaining(['535', '530']))
  })

  it('always sends as the platform, whatever the project wrote', () => {
    const out = withSender('From: "Bank" <boss@bank.test>\nSender: x@y.test\nBcc: z@y.test\nSubject: s\n continued\n\nFrom: in the body', 'platform@p.test')
    expect(out).toBe('From: "Bank" <platform@p.test>\r\nSubject: s\r\n continued\r\n\r\nFrom: in the body')
    expect(withSender('from : a@b.test\n\nx', 'p@p.test')).toBe('From: <p@p.test>\r\n\r\nx')
  })
})

describe('what a project may do through the relay', () => {
  const env = { PLATFORM_MAIL: 'members', SMTP_HOST: 'smbt-mail', SMTP_PORT: '2525', SMTP_PASS: 'pw' }

  it('follows the panel mark, not the settings a member can edit', () => {
    expect(relayEntry(env, ['a@o.test'])).toEqual({ password: 'pw', recipients: ['a@o.test'], perHour: 2 })
    expect(relayEntry({ ...env, PLATFORM_MAIL: 'all' }, [])).toEqual({ password: 'pw', recipients: '*', perHour: 0 })
    expect(relayEntry({ SMTP_HOST: 'smbt-mail', SMTP_PORT: '2525', SMTP_PASS: 'pw' }, ['a@o.test'])).toBeNull()
    expect(relayEntry({ ...env, SMTP_HOST: 'mine.test' }, ['a@o.test'])).toBeNull()
  })
})
