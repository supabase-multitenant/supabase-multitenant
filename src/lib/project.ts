import { withProjectLock } from '@/lib/project-lock'
import { promises as fs } from 'fs'
import * as path from 'path'
import { exec } from 'child_process'
import { promisify } from 'util'
import { prisma } from './db'
import { writeSecretFile } from './secret-file'
import { storageEnvVars } from './storage-env'
import { studioNameEnv } from './studio-names'
import { planEnvWrite } from './env-update'
import crypto from 'node:crypto'
import { PLATFORM_MAIL_KEY, holdsPlatformAccount, mustDropPlatformPassword, platformMailSettings, platformSmtpEnv, relaySmtpEnv, smtpMigration } from './platform-smtp'
import { leaveMailRelay, syncMailRelay } from './mail-relay'
import { platformMailAddresses, reconcilePlatformMail } from './platform-mail'
import { wireAuthSettings } from './auth-settings-fields'
import { mergeEnvFile } from './env-file'
import { removeProjectTraefikConfig } from './traefik'
import { getCoreBasePath, getProjectsBasePath } from './paths'
import { composeEnv } from './compose-env'
import { ensureTenantPostgresPassword } from './tenant-db-auth'
import { withResourceLimits } from './resource-limits'
import { ensureDatabaseGrants, ensurePublicSchemaGrants } from './tenant-schema-grants'
import { slimProjectCompose, PER_PROJECT_OPTIONAL, type OptionalService } from './slim-compose'
import { serializeEnabledGroups, ENABLED_SERVICES_KEY } from './service-groups'
import { slotFromEnv, tenantSlot } from './tenant-gateway'
import {
  RETAINED_SHARED_SERVICES,
  allocateSlotForNewProject,
  platformBaseDomainOrThrow,
  projectEnvMap,
  registerTenantOnGateway,
  removeTenantRouterFile,
  tenantEnvVars,
  unregisterTenantFromGateway,
  writeTenantRouterFile,
} from './tenant-provisioning'
import { applySecuritySettings } from './new-project-apply'
import {
  SECURITY_PENDING_KEY,
  databasePasswordError,
  securityEnv,
  type SecurityOptions,
} from './new-project-options'
import {
  FUNCTIONS_ENV_FILE,
  ensureFunctionsEnvFile,
  ensureStudioAiEnv,
  namespaceContainerNames,
} from './compose'
import { serializeEnvFile, validateFunctionSecrets } from './function-secrets'
import { generateJwtSecret, mintProjectKeys } from './supabase-jwt'
import { enableKeyLines, newApiKeys } from './api-keys'
import { withCronDatabase } from './cron-database'
import { freeName } from './host-claims'
import { ensureAuthProviderEnv } from './auth-providers'
import { NEW_PROJECT_AUTH_ENV, newProjectAuth } from './new-project-auth'
import { projectDomainOf } from './project-domain'

const execAsync = promisify(exec)

// Helper functions for generating secure defaults
function generateRandomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

// Project API keys are minted in `supabase-jwt.ts`, where they are signed with the project's JWT
// secret and covered by tests. The previous inline helper produced a placeholder signature
// (`generateRandomString(43) // Mock signature`) that no service could verify, which made the Data
// API unusable for every project the panel created.

// Pre-flight checks for Docker deployment
async function checkDockerPrerequisites() {
  const checks = {
    docker: false,
    dockerCompose: false,
    internetConnection: false,
  }

  try {
    await execAsync('docker --version')
    checks.docker = true
  } catch {
    // Docker not available
  }

  try {
    await execAsync('docker compose version')
    checks.dockerCompose = true
  } catch {
    // Docker Compose not available
  }

  // Multi-layered internet connectivity check
  checks.internetConnection = await checkInternetConnectivity()

  return checks
}

// Improved internet connectivity check using multiple methods
async function checkInternetConnectivity(): Promise<boolean> {
  // Method 1: HTTP connectivity test to multiple reliable endpoints
  const httpEndpoints = [
    'https://www.google.com',
    'https://1.1.1.1', // Cloudflare DNS
    'https://8.8.8.8', // Google DNS
  ]

  for (const endpoint of httpEndpoints) {
    try {
      // Use curl for HTTP connectivity test with short timeout
      await execAsync(`curl -s --max-time 10 --head ${endpoint}`, { timeout: 15000 })
      return true // If any endpoint succeeds, we have internet
    } catch {
      // Try next endpoint
      continue
    }
  }

  // Method 2: DNS resolution test
  try {
    await execAsync('nslookup google.com', { timeout: 10000 })
    return true
  } catch {
    // DNS resolution failed
  }

  // Method 3: Ping test (as fallback)
  try {
    const pingCommand = process.platform === 'win32'
      ? 'ping -n 1 8.8.8.8'
      : 'ping -c 1 8.8.8.8'
    await execAsync(pingCommand, { timeout: 10000 })
    return true
  } catch {
    // Ping failed
  }

  // Method 4: Docker registry connectivity (original method as last resort)
  try {
    await execAsync('docker pull alpine:latest', {
      timeout: 30000,
      maxBuffer: 1024 * 1024 * 5 // 5MB buffer for Docker pull
    })
    return true
  } catch {
    // All methods failed
  }

  return false
}

export async function initializeSupabaseCore() {
  const coreDir = getCoreBasePath()
  const projectsDir = getProjectsBasePath()

  try {
    // Check if directories already exist
    const coreExists = await fs.access(coreDir).then(() => true).catch(() => false)
    const projectsExists = await fs.access(projectsDir).then(() => true).catch(() => false)

    // Create supabase-projects directory if it doesn't exist
    if (!projectsExists) {
      await fs.mkdir(projectsDir, { recursive: true })
    }

    // Clone repository if supabase-core doesn't exist
    if (!coreExists) {
      const repoUrl = process.env.SUPABASE_CORE_REPO_URL || 'https://github.com/supabase/supabase'

      // Use shallow clone for faster download.
      // Clone to the ABSOLUTE core path (DATA_PATH/core in production) so it
      // matches where createProject() reads /data/core/docker from. Cloning to
      // a bare relative name would land in the container CWD and never be found.
      await fs.mkdir(path.dirname(coreDir), { recursive: true })
      await execAsync(`git clone --depth 1 ${repoUrl} "${coreDir}"`)
    }

    return { success: true }
  } catch (error) {
    console.error('Failed to initialize Supabase core:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export async function createProject(
  name: string,
  userId: string,
  description?: string,
  options: {
    organizationId?: string | null
    region?: string
    databasePassword?: string
    security?: SecurityOptions
    /**
     * Optional services (storage, realtime, functions) to keep from the start.
     *
     * A project's compose is slimmed at creation (ADR-0003 phase 2): any of these not asked for
     * here is physically removed from the file and there is currently no path to add a removed
     * service back later (#162) — the `/services` on/off toggle only starts or stops a service
     * that is still *present* in the compose. So this is the only point where a project can end up
     * with storage/realtime/functions at all; omit it and those stay permanently unavailable.
     */
    enabledServices?: string[]
  } = {},
) {
  try {
    const requestedRaw = [...new Set(options.enabledServices ?? [])]
    const unknownOptional = requestedRaw.filter((s) => !PER_PROJECT_OPTIONAL.includes(s as OptionalService))
    if (unknownOptional.length > 0) {
      return {
        success: false,
        error: `Unknown service(s): ${unknownOptional.join(', ')}. Known: ${PER_PROJECT_OPTIONAL.join(', ')}`,
      }
    }
    const requestedOptional = requestedRaw as OptionalService[]
    const passwordError = options.databasePassword ? databasePasswordError(options.databasePassword) : null
    if (passwordError) return { success: false, error: passwordError }
    // Generate unique slug
    const timestamp = Date.now()
    // Two projects of one name must not share an address: the later one gets `name-2`.
    const project = await withProjectLock('new-project', async () => {
      const existing = await prisma.project.findMany({ select: { slug: true } })
      const slug = `${freeName(name.toLowerCase().replace(/[^a-z0-9]/g, '-'), existing.map((p) => p.slug))}-${timestamp}`
      return prisma.project.create({
        data: {
          name,
          slug,
          description,
          ownerId: userId,
          organizationId: options.organizationId ?? null,
          region: options.region ?? null,
        },
      })
    })
    const slug = project.slug

    // Create project directory
    const projectDir = path.join(getProjectsBasePath(), slug)
    const coreDockerDir = path.join(getCoreBasePath(), 'docker')

    // Copy docker folder from supabase-core
    await fs.mkdir(projectDir, { recursive: true })

    // Use cross-platform copy command
    const isWindows = process.platform === 'win32'
    const copyCommand = isWindows
      ? `xcopy "${coreDockerDir}" "${path.join(projectDir, 'docker')}" /E /I /H /K`
      : `cp -r "${coreDockerDir}" "${projectDir}/"`

    await execAsync(copyCommand)

    // Customize docker-compose.yml with unique container names
    const dockerComposeFile = path.join(projectDir, 'docker', 'docker-compose.yml')
    let dockerComposeContent = await fs.readFile(dockerComposeFile, 'utf8')

    // Namespace every container to this project. A missed container keeps a global
    // name and lets a second project collide with (or hijack) this one's service —
    // exactly what happened to the API gateway (`supabase-envoy`, issue #104).
    // namespaceContainerNames() maps generically and *throws* rather than emit a
    // stack containing a shared container name.
    dockerComposeContent = namespaceContainerNames(dockerComposeContent, slug)

    // Wire the edge-runtime to this project's edge-function secrets file. The
    // functions service otherwise only reads a fixed env allowlist, so user
    // secrets never reach Deno.env.get(). See ensureFunctionsEnvFile().
    dockerComposeContent = ensureFunctionsEnvFile(dockerComposeContent)

    // The studio service must be able to read its AI provider from the environment, or the
    // panel's AI settings would be written to .env and never reach the container.
    dockerComposeContent = ensureStudioAiEnv(dockerComposeContent)

    // Update the compose project name to be unique
    dockerComposeContent = dockerComposeContent.replace(
      /^name: supabase$/m,
      `name: ${slug}`
    )

    // Born on the shared plane, not as a second copy of the platform.
    //
    // The upstream template brings up eleven containers because it assumes it is the
    // only stack on the machine. Here the gateway is `smbt-shared-gateway` and
    // supavisor/realtime/storage/functions are opt-in, so a new project is a database
    // plus its own API. `studio`, `meta` and `imgproxy` are still per project — they
    // are the shared-plane work that has not landed (ADR-0003), named rather than
    // assumed so hoisting them later is a one-line change here.
    const slot = await allocateSlotForNewProject()
    const baseDomain = platformBaseDomainOrThrow()
    const slimmed = slimProjectCompose(dockerComposeContent, {
      slug,
      gatewayPort: slot.listenerPort,
      keepExtra: [...RETAINED_SHARED_SERVICES],
      optional: requestedOptional,
    })
    dockerComposeContent = withResourceLimits(slimmed.compose)
    try {
      dockerComposeContent = withCronDatabase(dockerComposeContent)
    } catch (error) {
      console.warn(`Project ${slug} starts without scheduled jobs:`, error)
    }
    // Every sign-in provider variable, and the callback address of custom providers, from the start.
    dockerComposeContent = ensureAuthProviderEnv(dockerComposeContent)
    dockerComposeContent = newProjectAuth(dockerComposeContent)
    // The platform's mail account reaches members only, until the project has its own.
    const platformSmtp = platformSmtpEnv()
    const platformMailAtBirth: Record<string, string> = {}
    if (platformSmtp) {
      Object.assign(platformMailAtBirth, relaySmtpEnv(slug, crypto.randomBytes(24).toString('hex'), platformSmtp))
      const addresses = await platformMailAddresses(options.organizationId, userId)
      for (const [key, value] of Object.entries(platformMailSettings(platformMailAtBirth, addresses))) {
        if (value !== null) platformMailAtBirth[key] = value
      }
      dockerComposeContent = wireAuthSettings(dockerComposeContent, platformMailAtBirth)
    }
    // Born with both kinds of key, as on Cloud. A core too old for them still makes a project.
    let bornWithNewKeys = true
    try {
      dockerComposeContent = enableKeyLines(dockerComposeContent)
    } catch (error) {
      bornWithNewKeys = false
      console.warn(`Project ${slug} starts with legacy keys only:`, error)
    }
    console.log(
      `Project ${slug}: gateway slot ${slot.slot} (listener ${slot.listenerPort} -> published ${slot.publishedPort}); ` +
        `kept ${slimmed.kept.join(', ')}; removed ${slimmed.removed.join(', ')}`
    )

    // Write the modified docker-compose.yml back
    await fs.writeFile(dockerComposeFile, dockerComposeContent)

    // The env_file above must exist or `docker compose up` fails; start empty.
    await writeSecretFile(path.join(projectDir, 'docker', FUNCTIONS_ENV_FILE), '')

    // Generate unique default port values to prevent conflicts
    const basePort = 8000 + (timestamp % 10000) // Use last 4 digits of timestamp for uniqueness

    // The JWT secret must exist BEFORE the keys, because the keys are signed with it and every
    // service verifies them against it. Generating the two independently is what left every project
    // with unusable API keys.
    const jwtSecret = generateJwtSecret()
    const { anonKey, serviceRoleKey } = mintProjectKeys(jwtSecret, {
      now: Math.floor(timestamp / 1000),
    })

    const defaultEnvVars = {
      // What's actually in the compose file right now (see requestedOptional above) — kept in
      // sync so the panel's own services toggle reflects reality rather than assuming defaults.
      [ENABLED_SERVICES_KEY]: serializeEnabledGroups(requestedOptional),

      // The tenant id, and the bucket prefix the file backend needs so its object keys stay
      // relative. Both were missing once, and every upload failed with "must be a relative path"
      // (#163); see storageEnvVars for the exact source line in the storage image.
      ...storageEnvVars(slug),

      ...NEW_PROJECT_AUTH_ENV,

      // Secrets - generated random values
      POSTGRES_PASSWORD: options.databasePassword || generateRandomString(32),
      JWT_SECRET: jwtSecret,
      ANON_KEY: anonKey,
      SERVICE_ROLE_KEY: serviceRoleKey,
      ...(bornWithNewKeys ? newApiKeys(jwtSecret) : {}),
      DASHBOARD_USERNAME: 'supabase',
      DASHBOARD_PASSWORD: generateRandomString(16),
      SECRET_KEY_BASE: generateRandomString(64),
      VAULT_ENC_KEY: generateRandomString(32),

      // Unique ports to prevent conflicts between projects
      POSTGRES_PORT: (basePort + 2000).toString(),
      POOLER_PROXY_PORT_TRANSACTION: (basePort + 3000).toString(),
      KONG_HTTP_PORT: basePort.toString(),
      KONG_HTTPS_PORT: (basePort + 443).toString(),
      ANALYTICS_PORT: (basePort + 1000).toString(),

      // Database
      POSTGRES_HOST: 'db',
      // Every per-service DSN in the compose interpolates ${POSTGRES_DB}, and a tenant's database is
      // named supabase_multitenant. Leaving this as 'postgres' pointed auth, rest, storage, realtime
      // and functions at a different database than the one the project was provisioned into.
      POSTGRES_DB: 'supabase_multitenant',

      // Other defaults
      POOLER_DEFAULT_POOL_SIZE: '20',
      POOLER_MAX_CLIENT_CONN: '100',
      POOLER_TENANT_ID: `project-${timestamp}`,
      POOLER_DB_POOL_SIZE: '5',
      // API schemas, plus what the first deploy still has to apply to the database.
      ...securityEnv(options.security),
      SITE_URL: `http://localhost:${basePort}`,
      ADDITIONAL_REDIRECT_URLS: '',
      JWT_EXPIRY: '3600',
      DISABLE_SIGNUP: 'false',
      API_EXTERNAL_URL: `http://localhost:${basePort}`,
      MAILER_URLPATHS_CONFIRMATION: '/auth/v1/verify',
      MAILER_URLPATHS_INVITE: '/auth/v1/verify',
      MAILER_URLPATHS_RECOVERY: '/auth/v1/verify',
      MAILER_URLPATHS_EMAIL_CHANGE: '/auth/v1/verify',
      ENABLE_EMAIL_SIGNUP: 'true',
      ENABLE_EMAIL_AUTOCONFIRM: 'false',
      SMTP_ADMIN_EMAIL: 'admin@example.com',
      SMTP_HOST: 'supabase-mail',
      SMTP_PORT: '2500',
      SMTP_USER: 'fake_mail_user',
      SMTP_PASS: 'fake_mail_password',
      SMTP_SENDER_NAME: 'fake_sender',
      ENABLE_ANONYMOUS_USERS: 'false',
      ENABLE_PHONE_SIGNUP: 'true',
      ENABLE_PHONE_AUTOCONFIRM: 'true',
      ...studioNameEnv(
        name,
        options.organizationId
          ? (await prisma.organization.findUnique({ where: { id: options.organizationId }, select: { name: true } }))?.name
          : null
      ),
      STUDIO_PORT: (basePort + 100).toString(),
      SUPABASE_PUBLIC_URL: `http://localhost:${basePort}`,
      IMGPROXY_ENABLE_WEBP_DETECTION: 'true',
      OPENAI_API_KEY: '',
      FUNCTIONS_VERIFY_JWT: 'false',
      LOGFLARE_PUBLIC_ACCESS_TOKEN: generateRandomString(64),
      LOGFLARE_PRIVATE_ACCESS_TOKEN: generateRandomString(64),
      DOCKER_SOCKET_LOCATION: '/var/run/docker.sock',
      GOOGLE_PROJECT_ID: 'GOOGLE_PROJECT_ID',
      GOOGLE_PROJECT_NUMBER: 'GOOGLE_PROJECT_NUMBER',

      // Reachability on the shared plane: the tenant's slot and listener/published
      // ports, the hosts it answers on, and the public URLs auth and Studio hand out.
      // These are the difference between a project that exists and one that works.
      ...tenantEnvVars(slug, slot, baseDomain),

      // Real outgoing mail, through the relay, when the platform has an SMTP account.
      ...platformMailAtBirth,
    }

    // Write initial .env file with unique defaults
    const envFilePath = path.join(projectDir, 'docker', '.env')
    const envContent = Object.entries(defaultEnvVars)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n')

    await writeSecretFile(envFilePath, envContent)

    // Save environment variables to database
    for (const [key, value] of Object.entries(defaultEnvVars)) {
      await prisma.projectEnvVar.create({
        data: {
          projectId: project.id,
          key,
          value,
        },
      })
    }

    // Its hosts exist from now on, so the routers are written before the containers
    // are: deploy() re-writes them idempotently, which makes a failure here a warning
    // rather than a project that was created but never became reachable.
    try {
      const routerFile = await writeTenantRouterFile({ slug, slot, baseDomain })
      console.log(`Wrote router ${routerFile} (${tenantEnvVars(slug, slot, baseDomain).GW_STUDIO_HOST})`)
    } catch (routerError) {
      console.warn(`Could not write the Traefik router file for ${slug}:`, routerError)
    }

    // Its containers and its record exist now, so the relay can take its mail.
    await syncMailRelay()

    return { success: true, project }
  } catch (error) {
    console.error('Failed to create project:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

/**
 * Write environment variables for a project.
 *
 * A caller that sends a partial set (key rotation, a migration) gets a merge: those keys are
 * updated and nothing else changes. Only a full-set editor save passes `removeMissing`, which
 * deletes database keys the body left out. Without this distinction a three-key rotation removed
 * the other fifty-nine variables, including the database host (#153 follow-up).
 */
async function updateProjectEnvVarsLocked(
  projectId: string,
  envVars: Record<string, string>,
  options: { removeMissing?: boolean } = {}
) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    })

    if (!project) {
      throw new Error('Project not found')
    }

    // Only a full-set editor save may remove: anything it dropped from the body is an explicit
    // removal. A partial writer (rotation) never removes keys it did not mention.
    const before = options.removeMissing
      ? await prisma.projectEnvVar.findMany({ where: { projectId }, select: { key: true } })
      : []
    const mail = await prisma.projectEnvVar.findMany({ where: { projectId, key: { startsWith: 'SMTP_' } } })
    const after = { ...Object.fromEntries(mail.map((row) => [row.key, row.value])), ...envVars }
    if (mustDropPlatformPassword(after, platformSmtpEnv())) envVars = { ...envVars, SMTP_PASS: '' }
    const plan = planEnvWrite(before.map((row) => row.key), envVars, options.removeMissing)

    if (plan.removals.length > 0) {
      await prisma.projectEnvVar.deleteMany({
        where: { projectId, key: { in: plan.removals } },
      })
    }

    for (const [key, value] of Object.entries(plan.upserts)) {
      await prisma.projectEnvVar.upsert({
        where: {
          projectId_key: {
            projectId,
            key,
          },
        },
        update: { value },
        create: {
          projectId,
          key,
          value,
        },
      })
    }

    // Merge into the file rather than replacing it: keys written straight to `.env` by repairs
    // and migrations (GLOBAL_S3_BUCKET, platform SMTP, provider credentials) are not in the
    // editor's body and must survive an edit (#163).
    const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')
    const envFilePath = path.join(projectDir, '.env')
    await mergeEnvFile(envFilePath, plan.fileEntries)
    // A project that moved to its own server loses the relay at once.
    if (Object.keys(envVars).some((key) => key.startsWith('SMTP_'))) await syncMailRelay()

    return { success: true }
  } catch (error) {
    console.error('Failed to update project env vars:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

/**
 * Replace a project's edge-function secrets.
 *
 * `secrets` is the full desired set: rows not present are removed. Writes the
 * per-project docker/.env.functions the edge-runtime reads via env_file, and
 * backfills that env_file entry into the compose for projects created before this
 * feature. Secrets take effect on the next deploy.
 */
async function updateFunctionSecretsLocked(projectId: string, secrets: Record<string, string>) {
  try {
    validateFunctionSecrets(secrets)

    const project = await prisma.project.findUnique({ where: { id: projectId } })
    if (!project) {
      throw new Error('Project not found')
    }

    const keys = Object.keys(secrets)

    // Full-replace: drop removed keys, then upsert the rest. When nothing is
    // submitted, drop everything for the project.
    await prisma.projectFunctionSecret.deleteMany({
      where: keys.length ? { projectId, key: { notIn: keys } } : { projectId },
    })
    for (const [key, value] of Object.entries(secrets)) {
      await prisma.projectFunctionSecret.upsert({
        where: { projectId_key: { projectId, key } },
        update: { value },
        create: { projectId, key, value },
      })
    }

    // Write the secrets file the edge-runtime loads.
    const dockerDir = path.join(getProjectsBasePath(), project.slug, 'docker')
    await writeSecretFile(path.join(dockerDir, FUNCTIONS_ENV_FILE), serializeEnvFile(secrets))

    // Backfill the env_file wiring for stacks generated before this feature.
    const composeFile = path.join(dockerDir, 'docker-compose.yml')
    const compose = await fs.readFile(composeFile, 'utf8')
    const wired = ensureFunctionsEnvFile(compose)
    if (wired !== compose) {
      await fs.writeFile(composeFile, wired)
    }

    return { success: true }
  } catch (error) {
    console.error('Failed to update project function secrets:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

async function deployProjectLocked(projectId: string) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    })

    if (!project) {
      throw new Error('Project not found')
    }

    const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')

    // A project still on the fake mailer picks up real mail on redeploy, and one that holds the
    // platform's own account gives it up for the relay.
    try {
      const envPath = path.join(projectDir, '.env')
      const file = Object.fromEntries(
        [...(await fs.readFile(envPath, 'utf8')).matchAll(/^(SMTP_[A-Z_]+|PLATFORM_MAIL)=(.*)$/gm)].map((m) => [m[1], m[2].trim()])
      )
      const platform = platformSmtpEnv()
      const relay = platform && relaySmtpEnv(project.slug, crypto.randomBytes(24).toString('hex'), platform)
      let change = smtpMigration(file.SMTP_HOST, relay)
      // A project that gets platform mail now gets it with the limit.
      if (change) change = { ...change, [PLATFORM_MAIL_KEY]: 'members' }
      else if (relay && holdsPlatformAccount(file, platform)) {
        change = { ...relay, [PLATFORM_MAIL_KEY]: file.PLATFORM_MAIL ? 'members' : 'all' }
      }
      if (change) {
        await mergeEnvFile(envPath, change)
        for (const [key, value] of Object.entries(change)) {
          await prisma.projectEnvVar.upsert({
            where: { projectId_key: { projectId: project.id, key } },
            update: { value },
            create: { projectId: project.id, key, value },
          })
        }
        console.log(`Project ${project.slug}: now sends mail through the platform relay`)
      }
    } catch (smtpError) {
      console.warn(`Could not set up platform mail for ${project.slug}:`, smtpError)
    }
    // Not caught: a project must not start with platform mail and no limit.
    await reconcilePlatformMail(project.id)

    // Run pre-flight checks
    console.log('Running pre-flight checks...')
    const checks = await checkDockerPrerequisites()

    if (!checks.docker) {
      throw new Error('Docker is not installed or not running. Please install Docker Desktop and ensure it is started before deploying.')
    }

    if (!checks.dockerCompose) {
      throw new Error('Docker Compose is not available. Please ensure Docker Desktop includes Docker Compose or install it separately.')
    }

    // Try to run Docker commands with better error handling
    try {
      // Only pull images if we have internet connectivity
      if (checks.internetConnection) {
        console.log('Attempting to pull latest Docker images...')
        try {
          await execAsync('docker compose pull', {
            cwd: projectDir,
            env: await composeEnv(),
            timeout: 300000, // 5 minute timeout
            maxBuffer: 1024 * 1024 * 10 // 10MB buffer
          })
        } catch (pullError) {
          console.warn('Failed to pull some images, will try to use existing/cached images:', pullError)
          // Continue with deployment even if pull fails
        }
      } else {
        console.warn('No internet connectivity detected, using cached Docker images')
      }

      // Start the services
      console.log('Starting Supabase services...')
      await execAsync('docker compose up -d --remove-orphans', {
        cwd: projectDir,
        env: await composeEnv(),
        timeout: 300000, // 5 minute timeout
        maxBuffer: 1024 * 1024 * 10 // 10MB buffer
      })

    } catch (composeError) {
      // If the main docker compose command fails, provide better error message
      const errorMessage = composeError instanceof Error ? composeError.message : 'Unknown Docker error'

      if (errorMessage.includes('maxBuffer length exceeded')) {
        throw new Error('Docker deployment generated too much output. This usually means the deployment is working but Docker is downloading many large images. Please wait a few more minutes and check Docker Desktop to see if containers are starting. You can also try running "docker compose up -d" manually in the project directory.')
      } else if (errorMessage.includes('no such host') || errorMessage.includes('dial tcp')) {
        throw new Error('Network connectivity issue: Unable to reach Docker registry. This might be due to:\n\n1. Internet connection issues\n2. Corporate firewall blocking Docker registry\n3. DNS resolution problems\n\nSolution: Try running "docker pull supabase/postgres" manually to test connectivity, or work with your IT team to allow access to Docker Hub.')
      } else if (errorMessage.includes('permission denied')) {
        throw new Error('Docker permission denied. Please ensure:\n\n1. Docker Desktop is running\n2. Your user is in the "docker" group (Linux/Mac)\n3. You have administrator privileges (Windows)')
      } else if (errorMessage.includes('not found')) {
        throw new Error('Docker or Docker Compose not found. Please install Docker Desktop from https://docker.com/products/docker-desktop')
      } else if (errorMessage.includes('image') && errorMessage.includes('not found')) {
        throw new Error('Required Docker images not found. Please ensure you have internet connectivity and try again, or manually pull images with "docker compose pull"')
      } else {
        throw new Error(`Docker deployment failed: ${errorMessage}`)
      }
    }

    // Verify that containers are running
    try {
      const { stdout } = await execAsync('docker compose ps --format json', {
        cwd: projectDir,
        env: await composeEnv(),
        maxBuffer: 1024 * 1024 * 2 // 2MB buffer for container status
      })
      const containers = JSON.parse(`[${stdout.trim().split('\n').join(',')}]`)
      const runningContainers = containers.filter((c: { State: string }) => c.State === 'running')
      console.log(`Deployment successful: ${runningContainers.length} containers running`)
    } catch {
      console.warn('Could not verify container status, but deployment may have succeeded')
    }

    // Before the project is reachable through the gateway: the New Project security choices.
    if (await applySecuritySettings(project.slug, await projectEnvMap(project.slug))) {
      await mergeEnvFile(path.join(projectDir, '.env'), { [SECURITY_PENDING_KEY]: 'false' })
      await prisma.projectEnvVar.updateMany({
        where: { projectId: project.id, key: SECURITY_PENDING_KEY },
        data: { value: 'false' },
      })
    }

    // Update project status
    await prisma.project.update({
      where: { id: projectId },
      data: { status: 'active' },
    })

    await syncMailRelay()

    // The containers exist now, so the tenant can be joined to the shared gateway and
    // its hosts re-asserted. A gateway problem is not a failed deploy — the stack is
    // running, and re-deploying retries this step — so it warns instead of throwing.
    try {
      const env = await projectEnvMap(project.slug)
      const slotNumber = slotFromEnv(env)
      if (slotNumber === null) {
        console.warn(
          `Project ${project.slug} has no GATEWAY_SLOT (created before the shared gateway); ` +
            'it stays unreachable until the slot backfill runs'
        )
      } else {
        const slot = tenantSlot(slotNumber)
        const baseDomain = projectDomainOf(env, platformBaseDomainOrThrow())
        await writeTenantRouterFile({
          slug: project.slug,
          slot,
          baseDomain,
          customApiDomain: project.domain,
          customStudioDomain: project.studioDomain,
        })
        const synced = await registerTenantOnGateway(project.slug)
        // The cluster's `postgres` password can drift from the project's configuration — the cluster
        // keeps the one it was initialised with while the `.env` is rewritten — and then every Studio
        // page that reads the database fails ("password authentication failed for user \"postgres\"")
        // while Auth and REST keep working, because they authenticate with their own roles. Reconcile
        // here, where a deploy already has the containers up and the configuration in hand.
        try {
          const dbAuth = await ensureTenantPostgresPassword(project.slug, env.POSTGRES_PASSWORD ?? '')
          if (dbAuth.status !== 'ok') {
            console.log(`Tenant database credentials (${project.slug}): ${dbAuth.status} — ${dbAuth.detail}`)
          }
        } catch (dbAuthError) {
          console.warn('Could not reconcile the tenant database password:', dbAuthError)
        }
        // Same place, same reasoning: a project must be born able to hold tables. Studio's meta
        // service writes to `public` as `postgres`, so a project whose `public` schema never
        // received the standard grants answers `permission denied for schema public` in the table
        // editor — with no way for the customer to fix it from there.
        try {
          const grants = await ensurePublicSchemaGrants(project.slug)
          if (grants.repaired) console.log(`Public schema grants for ${project.slug}: ${grants.detail}`)
          await ensureDatabaseGrants(project.slug)
        } catch (grantsError) {
          console.warn('Could not reconcile the public schema grants:', grantsError)
        }
        try {
          const { addToPooler, poolerEnabled } = await import('./pooler')
          if (await poolerEnabled()) await addToPooler(project.slug)
        } catch (poolerError) {
          console.warn('Could not register the project on the pooler:', poolerError)
        }
        const ports = Object.entries(synced.ports)
          .map(([tenantSlug, port]) => `${tenantSlug}:${port}`)
          .join(', ')
        console.log(
          `Shared gateway synced — ${synced.tenants} tenant(s) on ${ports}` +
            (synced.skipped.length > 0 ? `; skipped ${synced.skipped.join(', ')}` : '')
        )
      }
    } catch (gatewayError) {
      console.warn('Shared-gateway registration failed (stack is up; re-deploy to retry):', gatewayError)
    }

    return { success: true }
  } catch (error) {
    console.error('Failed to deploy project:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

async function pauseProjectLocked(projectId: string) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    })

    if (!project) {
      throw new Error('Project not found')
    }

    const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')

    // Stop Docker containers
    await execAsync('docker compose stop', { cwd: projectDir, env: await composeEnv() })

    // Update project status
    await prisma.project.update({
      where: { id: projectId },
      data: { status: 'paused' },
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to pause project:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

async function resumeProjectLocked(projectId: string) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    })

    if (!project) {
      throw new Error('Project not found')
    }

    const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')

    // `docker compose start`, not `up -d`. Pausing used `stop`, which leaves the containers (and
    // so their volumes, networks and ports) in place, so resuming is a start of existing
    // containers rather than a recreate — seconds instead of a redeploy. If a container was
    // removed while paused, fall back to `up -d`.
    try {
      await execAsync('docker compose start', { cwd: projectDir, env: await composeEnv() })
    } catch (startError) {
      console.warn('compose start failed, falling back to up -d:', startError)
      await execAsync('docker compose up -d --remove-orphans', {
        cwd: projectDir,
        env: await composeEnv(),
        timeout: 300000,
        maxBuffer: 1024 * 1024 * 5,
      })
    }

    await prisma.project.update({
      where: { id: projectId },
      data: { status: 'active' },
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to resume project:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

async function deleteProjectLocked(projectId: string) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    })

    if (!project) {
      throw new Error('Project not found')
    }

    const projectDir = path.join(getProjectsBasePath(), project.slug)
    const dockerDir = path.join(projectDir, 'docker')

    // The pooler's relay is attached to the project's network, which could then not be removed.
    try {
      const { removeFromPooler } = await import('./pooler')
      await removeFromPooler(project.slug)
    } catch (error) {
      console.warn(`Could not remove ${project.slug} from the pooler:`, error)
    }

    // The log receiver sits in the database's network and is not part of the compose project.
    try {
      const { disablePitr, pitrProjects } = await import('./wal')
      if ((await pitrProjects()).includes(project.slug)) await disablePitr(project.slug)
    } catch (error) {
      console.warn(`Could not switch off point-in-time recovery for ${project.slug}:`, error)
    }

    await leaveMailRelay(project.slug)

    // Step 1: Stop and remove Docker containers
    try {
      console.log(`Stopping Docker containers for project ${project.slug}...`)
      await execAsync('docker compose down --volumes --remove-orphans', {
        cwd: dockerDir,
        env: await composeEnv(),
        timeout: 120000, // 2 minutes timeout
        maxBuffer: 1024 * 1024 * 5 // 5MB buffer
      })
    } catch (dockerError) {
      console.warn('Failed to stop Docker containers (they may not be running):', dockerError)
      // Continue with deletion even if Docker cleanup fails
    }

    // Step 1.5: Remove Traefik configuration — both the shared-plane router file and
    // the legacy per-project one, so a removed project cannot keep answering a host.
    try {
      console.log(`Removing Traefik config for project ${project.slug}...`)
      const env = await projectEnvMap(project.slug).catch(() => ({}) as Record<string, string>)
      const hosts = [env.GW_API_HOST, env.GW_STUDIO_HOST].filter(Boolean) as string[]
      await removeTenantRouterFile(project.slug, hosts)
      await removeProjectTraefikConfig(project.slug)
    } catch (traefikError) {
      console.warn('Failed to remove Traefik config:', traefikError)
    }

    // Step 2: Remove project directory
    try {
      console.log(`Removing project directory: ${projectDir}`)
      const isWindows = process.platform === 'win32'
      const removeCommand = isWindows
        ? `rmdir /s /q "${projectDir}"`
        : `rm -rf "${projectDir}"`

      await execAsync(removeCommand, { timeout: 60000 })
    } catch (fsError) {
      console.warn('Failed to remove project directory:', fsError)
      // Continue with database cleanup even if filesystem cleanup fails
    }

    // Step 3: Clean up database records
    try {
      // Delete project environment variables
      await prisma.projectEnvVar.deleteMany({
        where: { projectId },
      })

      // Delete the project itself
      // Kept apart from the project row, so they do not go with it by themselves.
      await prisma.panelSettings.deleteMany({ where: { OR: [{ key: { startsWith: `mail:${projectId}:` } }, { key: { startsWith: `ai:${projectId}:` } }] } })
      await prisma.project.delete({
        where: { id: projectId },
      })
    } catch (dbError) {
      console.error('Failed to clean up database records:', dbError)
      throw new Error('Failed to remove project from database')
    }

    // The relay's rules come from the database, so they are rewritten once the row is gone.
    await syncMailRelay()

    console.log(`Project ${project.slug} deleted successfully`)

    // Drop the tenant from the shared gateway. The rewrite is derived from the
    // database, so it has to happen *after* the row is gone — run it earlier and the
    // deleted project would be written straight back into the gateway config.
    try {
      await unregisterTenantFromGateway(project.slug)
    } catch (gatewayError) {
      console.warn('Could not update the shared gateway after deletion:', gatewayError)
    }

    return { success: true }
  } catch (error) {
    console.error('Failed to delete project:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export function updateProjectEnvVars(...args: Parameters<typeof updateProjectEnvVarsLocked>): ReturnType<typeof updateProjectEnvVarsLocked> {
  return withProjectLock(args[0], () => updateProjectEnvVarsLocked(...args)) as ReturnType<typeof updateProjectEnvVarsLocked>
}

export function updateFunctionSecrets(...args: Parameters<typeof updateFunctionSecretsLocked>): ReturnType<typeof updateFunctionSecretsLocked> {
  return withProjectLock(args[0], () => updateFunctionSecretsLocked(...args)) as ReturnType<typeof updateFunctionSecretsLocked>
}

export function deployProject(...args: Parameters<typeof deployProjectLocked>): ReturnType<typeof deployProjectLocked> {
  return withProjectLock(args[0], () => deployProjectLocked(...args)) as ReturnType<typeof deployProjectLocked>
}

export function pauseProject(...args: Parameters<typeof pauseProjectLocked>): ReturnType<typeof pauseProjectLocked> {
  return withProjectLock(args[0], () => pauseProjectLocked(...args)) as ReturnType<typeof pauseProjectLocked>
}

export function resumeProject(...args: Parameters<typeof resumeProjectLocked>): ReturnType<typeof resumeProjectLocked> {
  return withProjectLock(args[0], () => resumeProjectLocked(...args)) as ReturnType<typeof resumeProjectLocked>
}

export function deleteProject(...args: Parameters<typeof deleteProjectLocked>): ReturnType<typeof deleteProjectLocked> {
  return withProjectLock(args[0], () => deleteProjectLocked(...args)) as ReturnType<typeof deleteProjectLocked>
}
