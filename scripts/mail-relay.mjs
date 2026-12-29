// The platform's mail relay. Projects get their own password for it; only this process holds the
// platform's mail account. It takes mail on the projects' private networks, checks it against the
// rules the panel wrote, sets the sender and passes it on. See docs/mail-relay.md.
import { readFileSync } from 'node:fs'
import net from 'node:net'
import { pathToFileURL } from 'node:url'
import nodemailer from 'nodemailer'

const MAX_BYTES = 1024 * 1024
const MAX_RECIPIENTS = 10
const DROPPED = /^(from|sender|return-path|bcc|dkim-signature|resent-[a-z-]+)$/i

/** The message with the platform as its sender, and only CRLF line ends. */
export function withSender(raw, address) {
  const text = raw.replace(/\r\n|\r|\n/g, '\r\n')
  const end = text.indexOf('\r\n\r\n')
  const head = end < 0 ? text : text.slice(0, end)
  const body = end < 0 ? '' : text.slice(end + 4)
  const headers = []
  for (const line of head.split('\r\n')) {
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1] += `\r\n${line}`
    else if (line.includes(':')) headers.push(line)
  }
  const nameOf = (header) => header.slice(0, header.indexOf(':')).trim()
  const from = headers.find((h) => nameOf(h).toLowerCase() === 'from') ?? ''
  const value = from.slice(from.indexOf(':') + 1).replace(/\r\n/g, '').trim()
  let name = value.includes('<') ? value.slice(0, value.lastIndexOf('<')).trim() : ''
  if (!/^(=\?[^?\s]+\?[bq]\?[^?\s]*\?=\s*)+$/i.test(name)) {
    name = name.replace(/["\\<>]/g, '')
    if (name) name = `"${name}"`
  }
  const kept = headers.filter((h) => !DROPPED.test(nameOf(h)))
  return [`From: ${name ? `${name} ` : ''}<${address}>`, ...kept, '', body].join('\r\n')
}

export function startRelay({ config, send, port = 2525, now = Date.now }) {
  const sent = new Map()
  const overLimit = (slug, perHour) => {
    const recent = (sent.get(slug) ?? []).filter((at) => now() - at < 3_600_000)
    sent.set(slug, recent)
    return Boolean(perHour) && recent.length >= perHour
  }

  const server = net.createServer((socket) => {
    socket.setTimeout(60_000, () => socket.destroy())
    socket.on('error', () => {})
    let buffer = ''
    let step = 'command'
    let user = ''
    let project = null
    let slug = ''
    let recipients = []
    let data = null
    let failures = 0
    const say = (line) => socket.writable && socket.write(`${line}\r\n`)
    const reset = () => ((recipients = []), (data = null))
    const decode = (text) => Buffer.from(text, 'base64').toString('utf8')

    const signIn = (password) => {
      const entry = config().projects?.[user]
      if (entry?.password && entry.password === password) {
        project = entry
        slug = user
        step = 'command'
        return say('235 signed in')
      }
      step = 'command'
      say('535 wrong name or password')
      if (++failures >= 3) socket.end()
    }

    const deliver = async (raw) => {
      // Read again: the rules may have changed since this connection signed in.
      const entry = config().projects?.[slug]
      if (!entry) return say('554 this project may not send through the platform')
      if (overLimit(slug, entry.perHour)) return say('451 hourly limit of the platform mail reached')
      sent.get(slug).push(now())
      try {
        await send(recipients, raw)
        say('250 accepted')
      } catch (error) {
        console.error(`${slug}: not passed on: ${error.responseCode ?? error.code ?? 'error'}`)
        say('451 could not be passed on')
      }
    }

    const command = (line) => {
      const [verb = ''] = line.split(' ')
      const rest = line.slice(verb.length).trim()
      switch (verb.toUpperCase()) {
        case 'EHLO':
          say('250-smbt-mail')
          return say('250 AUTH LOGIN')
        case 'HELO':
          return say('250 smbt-mail')
        case 'AUTH': {
          const [kind = '', initial] = rest.split(' ')
          if (kind.toUpperCase() !== 'LOGIN') return say('504 only AUTH LOGIN')
          if (initial) {
            user = decode(initial)
            step = 'password'
            return say('334 UGFzc3dvcmQ6')
          }
          step = 'user'
          return say('334 VXNlcm5hbWU6')
        }
        case 'MAIL':
          if (!project) return say('530 sign in first')
          reset()
          return say('250 ok')
        case 'RCPT': {
          if (!project) return say('530 sign in first')
          const address = /<([^<>\s,]+@[^<>\s,]+)>/.exec(rest)?.[1]?.toLowerCase()
          if (!address) return say('501 no address')
          const allowed = config().projects?.[slug]?.recipients
          // As the auth service matches its own list: name+tag@ is name@.
          const member = address.replace(/\+[^@]*@/, '@')
          if (allowed !== '*' && !allowed?.includes(address) && !allowed?.includes(member)) return say('550 this address is not a member of the organization')
          if (recipients.length >= MAX_RECIPIENTS) return say('452 too many recipients')
          recipients.push(address)
          return say('250 ok')
        }
        case 'DATA':
          if (!recipients.length) return say('503 no recipient')
          data = []
          return say('354 end with a line holding a single dot')
        case 'RSET':
          reset()
          return say('250 ok')
        case 'NOOP':
          return say('250 ok')
        case 'QUIT':
          say('221 bye')
          return socket.end()
        default:
          return say('502 not supported')
      }
    }

    // One command at a time, so that a reply never overtakes the one before it.
    let queue = Promise.resolve()
    const take = async (line) => {
      if (data) {
        if (line === '.') {
          const raw = data.join('\r\n')
          const to = recipients
          if (raw.length > MAX_BYTES) say('552 message too large')
          else await deliver(raw)
          recipients = to
          return reset()
        }
        if (data.reduce((n, l) => n + l.length, line.length) > MAX_BYTES) return socket.destroy()
        return void data.push(line.startsWith('.') ? line.slice(1) : line)
      }
      if (step === 'user') {
        user = decode(line)
        step = 'password'
        return void say('334 UGFzc3dvcmQ6')
      }
      if (step === 'password') return void signIn(decode(line))
      command(line)
    }

    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      buffer += chunk
      if (buffer.length > MAX_BYTES) return socket.destroy()
      let at
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).replace(/\r$/, '')
        buffer = buffer.slice(at + 1)
        queue = queue.then(() => take(line)).catch(() => socket.destroy())
      }
    })
    say('220 smbt-mail ESMTP')
  })
  server.maxConnections = 100
  server.listen(port)
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.env.RELAY_CONFIG ?? '/etc/relay/config.json'
  const config = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return { projects: {} }
    }
  }
  const send = (to, raw) => {
    const { host, port, user, pass, from } = config().upstream
    const transport = nodemailer.createTransport({
      host,
      port: Number(port),
      secure: Number(port) === 465,
      requireTLS: [25, 587].includes(Number(port)),
      auth: { user, pass },
    })
    return transport.sendMail({ envelope: { from, to }, raw: withSender(raw, from) })
  }
  startRelay({ config, send })
  console.log('mail relay listening on 2525')
}
