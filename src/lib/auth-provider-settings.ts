import {
  type ProviderInput,
  type ProviderView,
  providerEnvEntries,
  providerKeys,
  providerViews,
  validateProviderInput,
} from '@/lib/auth-providers'
import { AuthSettingsError, applyAuthSettings } from '@/lib/auth-apply'
import { type AuthUrls, authUrlEntries, authUrls, validateAuthUrls } from '@/lib/auth-urls'
import { prisma } from '@/lib/db'

/**
 * A project's social sign-in providers: read from, and applied to, the project's own environment.
 *
 * Unlike the AI key (which Studio never needs to hold), GoTrue reads its provider secret from its own
 * environment, so the secret has to live in the project's `.env`. It is never returned to a client.
 */

async function projectEnv(projectId: string): Promise<{ slug: string; env: Record<string, string> } | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { slug: true, envVars: { select: { key: true, value: true } } },
  })
  if (!project) return null
  return { slug: project.slug, env: Object.fromEntries(project.envVars.map((e) => [e.key, e.value])) }
}

export async function readProviders(projectId: string): Promise<ProviderView[] | null> {
  const found = await projectEnv(projectId)
  if (!found) return null
  return providerViews(found.env, found.env.API_EXTERNAL_URL ?? '')
}

export type SaveProviderResult =
  | { ok: true; providers: ProviderView[]; recreated: string[] }
  | { ok: false; error: string; status: number }

export async function saveProvider(projectId: string, input: ProviderInput): Promise<SaveProviderResult> {
  const found = await projectEnv(projectId)
  if (!found) return { ok: false, error: 'No such project', status: 404 }

  const keys = providerKeys(input.provider)
  const invalid = validateProviderInput(input, {
    hasSecret: Boolean(found.env[keys.secret]),
    hasClientId: Boolean(found.env[keys.clientId]),
    hasUrl: Boolean(found.env[keys.url]),
  })
  if (invalid) return { ok: false, error: invalid, status: 400 }

  const apiUrl = found.env.API_EXTERNAL_URL
  if (!apiUrl) {
    return { ok: false, error: 'This project has no public API URL yet; deploy it first.', status: 409 }
  }

  const entries = providerEnvEntries(input, apiUrl)

  let recreated: string[]
  try {
    recreated = await applyAuthSettings(projectId, found.slug, entries)
  } catch (error) {
    if (error instanceof AuthSettingsError) return { ok: false, error: error.message, status: 422 }
    throw error
  }

  const providers = providerViews({ ...(await projectEnv(projectId))!.env }, apiUrl)
  return { ok: true, providers, recreated }
}

/** Where the auth service may send people back to after sign-in. */
export async function readAuthUrls(projectId: string): Promise<AuthUrls | null> {
  const found = await projectEnv(projectId)
  if (!found) return null
  return authUrls(found.env)
}

export async function saveAuthUrls(
  projectId: string,
  input: AuthUrls
): Promise<{ ok: true; urls: AuthUrls } | { ok: false; error: string; status: number }> {
  const found = await projectEnv(projectId)
  if (!found) return { ok: false, error: 'No such project', status: 404 }
  const invalid = validateAuthUrls(input)
  if (invalid) return { ok: false, error: invalid, status: 400 }
  const entries = authUrlEntries(input)
  try {
    await applyAuthSettings(projectId, found.slug, entries)
  } catch (error) {
    if (error instanceof AuthSettingsError) return { ok: false, error: error.message, status: 422 }
    throw error
  }
  return { ok: true, urls: authUrls({ ...found.env, ...entries }) }
}
