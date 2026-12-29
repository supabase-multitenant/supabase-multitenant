/**
 * The environment a project's `docker compose` runs in.
 *
 * Compose fills every `${NAME}` it finds, in the compose file and in the values of `.env` and
 * `.env.functions`, from the calling process first. Those files hold text a project's members
 * write, so anything in this environment is theirs to read: a function secret written as
 * `${NEXTAUTH_SECRET}` once arrived holding the panel's. It also booted projects on the panel's
 * database password (found live on 2026-10-09).
 *
 * So compose gets an allow list of what the docker client itself needs, and nothing else.
 */
const PASSED = /^(PATH|HOME|USER|TMPDIR|TZ|LANG|LC_[A-Z_]+|XDG_[A-Z_]+|DOCKER_[A-Z_]+|BUILDKIT_[A-Z_]+|COMPOSE_[A-Z_]+|(HTTPS?|NO|ALL)_PROXY|(https?|no|all)_proxy)$/

export function dockerClientEnv(from: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(from).filter(([key]) => PASSED.test(key))) as NodeJS.ProcessEnv
}

/** Use at every compose call site. The project's own `.env` is read by compose from its directory. */
export async function composeEnv(): Promise<NodeJS.ProcessEnv> {
  return dockerClientEnv(process.env)
}
