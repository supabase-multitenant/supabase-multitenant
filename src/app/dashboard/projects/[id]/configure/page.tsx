'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AiAssistantSettings } from '@/components/ai-assistant-settings'
import { AuthProvidersSettings } from '@/components/auth-providers-settings'
import { ApiKeysSettings } from '@/components/api-keys-settings'
import { SchedulerSettings } from '@/components/scheduler-settings'
import { MailTemplatesSettings } from '@/components/mail-templates-settings'
import { AuthOptionsSettings } from '@/components/auth-options-settings'
import { AuthUrlsSettings } from '@/components/auth-urls-settings'
import { CustomProvidersSettings } from '@/components/custom-providers-settings'

interface ConfigureProjectPageProps {
  params: Promise<{
    id: string
  }>
}

export default function ConfigureProjectPage({ params }: ConfigureProjectPageProps) {
  // What the form last loaded or saved; null until the project has stored settings.
  const saved = useRef<Record<string, string> | null>(null)

  const [envVars, setEnvVars] = useState({
    // Secrets
    POSTGRES_PASSWORD: 'your-super-secret-and-long-postgres-password',
    JWT_SECRET: 'your-super-secret-jwt-token-with-at-least-32-characters-long',
    ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyAgCiAgICAicm9sZSI6ICJhbm9uIiwKICAgICJpc3MiOiAic3VwYWJhc2UtZGVtbyIsCiAgICAiaWF0IjogMTY0MTc2OTIwMCwKICAgICJleHAiOiAxNzk5NTM1NjAwCn0.dc_X5iR_VP_qT0zsiyj_I_OZ2T9FtRU2BBNWN8Bu4GE',
    SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyAgCiAgICAicm9sZSI6ICJzZXJ2aWNlX3JvbGUiLAogICAgImlzcyI6ICJzdXBhYmFzZS1kZW1vIiwKICAgICJpYXQiOiAxNjQxNzY5MjAwLAogICAgImV4cCI6IDE3OTk1MzU2MDAKfQ.DaYlNEoUrrEn2Ig7tqibS-PHK5vgusbcbo7X36XVt4Q',
    DASHBOARD_USERNAME: 'supabase',
    DASHBOARD_PASSWORD: 'this_password_is_insecure_and_should_be_updated',
    SECRET_KEY_BASE: 'UpNVntn3cDxHJpq99YMc1T1AQgQpc8kfYTuRgBiYa15BLrx8etQoXz3gZv1/u2oq',
    VAULT_ENC_KEY: 'your-encryption-key-32-chars-min',

    // Database
    POSTGRES_HOST: 'db',
    POSTGRES_DB: 'postgres',
    POSTGRES_PORT: '5432',

    // Supavisor
    POOLER_PROXY_PORT_TRANSACTION: '6543',
    POOLER_DEFAULT_POOL_SIZE: '20',
    POOLER_MAX_CLIENT_CONN: '100',
    POOLER_TENANT_ID: 'your-tenant-id',
    POOLER_DB_POOL_SIZE: '5',

    // Kong
    KONG_HTTP_PORT: '8000',
    KONG_HTTPS_PORT: '8443',

    // Analytics
    ANALYTICS_PORT: '4000',

    // PostgREST
    PGRST_DB_SCHEMAS: 'public,storage,graphql_public',

    // Auth
    SITE_URL: 'http://localhost:3000',
    ADDITIONAL_REDIRECT_URLS: '',
    JWT_EXPIRY: '3600',
    DISABLE_SIGNUP: 'false',
    API_EXTERNAL_URL: 'http://localhost:8000',

    // Mailer
    MAILER_URLPATHS_CONFIRMATION: '/auth/v1/verify',
    MAILER_URLPATHS_INVITE: '/auth/v1/verify',
    MAILER_URLPATHS_RECOVERY: '/auth/v1/verify',
    MAILER_URLPATHS_EMAIL_CHANGE: '/auth/v1/verify',

    // Email auth
    ENABLE_EMAIL_SIGNUP: 'true',
    ENABLE_EMAIL_AUTOCONFIRM: 'false',
    SMTP_ADMIN_EMAIL: 'admin@example.com',
    SMTP_HOST: 'supabase-mail',
    SMTP_PORT: '2500',
    SMTP_USER: 'fake_mail_user',
    SMTP_PASS: '',
    SMTP_SENDER_NAME: 'fake_sender',
    ENABLE_ANONYMOUS_USERS: 'false',

    // Phone auth
    ENABLE_PHONE_SIGNUP: 'true',
    ENABLE_PHONE_AUTOCONFIRM: 'true',

    // Studio
    STUDIO_DEFAULT_ORGANIZATION: 'Default Organization',
    STUDIO_DEFAULT_PROJECT: 'Default Project',
    STUDIO_PORT: '3000',
    SUPABASE_PUBLIC_URL: 'http://localhost:8000',

    // ImgProxy
    IMGPROXY_ENABLE_WEBP_DETECTION: 'true',

    // Functions
    FUNCTIONS_VERIFY_JWT: 'false',

    // Logs
    LOGFLARE_PUBLIC_ACCESS_TOKEN: 'your-super-secret-and-long-logflare-key-public',
    LOGFLARE_PRIVATE_ACCESS_TOKEN: 'your-super-secret-and-long-logflare-key-private',
    DOCKER_SOCKET_LOCATION: '/var/run/docker.sock',

    // Google Cloud
    GOOGLE_PROJECT_ID: 'GOOGLE_PROJECT_ID',
    GOOGLE_PROJECT_NUMBER: 'GOOGLE_PROJECT_NUMBER'
  })
  const [loading, setLoading] = useState(false)
  const [deploying, setDeploying] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [projectId, setProjectId] = useState<string>('')
  const [systemChecks, setSystemChecks] = useState<{
    docker: boolean;
    dockerCompose: boolean;
    dockerRunning: boolean;
    internetConnection: boolean;
  } | null>(null)
  const [checkingSystem, setCheckingSystem] = useState(false)

  // Domain configuration state
  const [domain, setDomain] = useState('')
  const [domainVerified, setDomainVerified] = useState(false)
  const [domainStatus, setDomainStatus] = useState<'none' | 'pending' | 'verified' | 'failed'>('none')
  const [expectedAddresses, setExpectedAddresses] = useState<string[]>([])
  const [certificate, setCertificate] = useState<{ issuer: string; validTo: string } | null>(null)
  const [studioDomain, setStudioDomain] = useState('')
  const [studioDomainVerified, setStudioDomainVerified] = useState(false)
  const [domainLoading, setDomainLoading] = useState(false)
  const [domainError, setDomainError] = useState('')
  const [domainSuccess, setDomainSuccess] = useState('')

  // Edge-function secrets: dynamic key/value pairs exposed only to this project's
  // edge functions (separate from the infra env vars above).
  const [functionSecrets, setFunctionSecrets] = useState<{ key: string; value: string }[]>([])
  const [secretsLoading, setSecretsLoading] = useState(false)
  const [secretsError, setSecretsError] = useState('')
  const [secretsSuccess, setSecretsSuccess] = useState('')

  const router = useRouter()

  useEffect(() => {
    params.then(({ id }) => setProjectId(id))
  }, [params])

  // Load existing environment variables when projectId is available
  useEffect(() => {
    if (!projectId) return

    const loadEnvVars = async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/env`)
        if (response.ok) {
          const data = await response.json()
          if (data.envVars && Object.keys(data.envVars).length > 0) {
            // Update state with existing environment variables
            setEnvVars(prev => {
              const next = { ...prev, ...data.envVars }
              saved.current = next
              return next
            })
          }
        }
      } catch (error) {
        console.error('Failed to load environment variables:', error)
      }
    }

    loadEnvVars()
  }, [projectId])

  // Load domain configuration when projectId is available
  useEffect(() => {
    if (!projectId) return

    const loadDomain = async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/domain`)
        if (response.ok) {
          const data = await response.json()
          if (data.domain) {
            setDomain(data.domain)
            setDomainVerified(data.verified)
            setDomainStatus(data.status ?? 'pending')
            setExpectedAddresses(data.dns?.expected ?? [])
            setCertificate(data.certificate ?? null)
          }
          if (data.studioDomain) {
            setStudioDomain(data.studioDomain)
            setStudioDomainVerified(data.studioVerified)
          }
        }
      } catch (error) {
        console.error('Failed to load domain configuration:', error)
      }
    }

    loadDomain()
  }, [projectId])

  // Load edge-function secrets when projectId is available
  useEffect(() => {
    if (!projectId) return

    const loadFunctionSecrets = async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/functions/env`)
        if (response.ok) {
          const data = await response.json()
          const entries = Object.entries(data.envVars || {}).map(([key, value]) => ({
            key,
            value: value as string,
          }))
          setFunctionSecrets(entries)
        }
      } catch (error) {
        console.error('Failed to load edge-function secrets:', error)
      }
    }

    loadFunctionSecrets()
  }, [projectId])

  const handleSaveFunctionSecrets = async () => {
    setSecretsLoading(true)
    setSecretsError('')
    setSecretsSuccess('')

    // Collapse rows into a { KEY: value } object; skip rows without a key.
    const payload: Record<string, string> = {}
    for (const { key, value } of functionSecrets) {
      const trimmed = key.trim()
      if (trimmed) payload[trimmed] = value
    }

    try {
      const response = await fetch(`/api/projects/${projectId}/functions/env`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (response.ok) {
        setSecretsSuccess('Edge-function secrets saved. Redeploy the project to apply them.')
      } else {
        const data = await response.json()
        setSecretsError(data.error || 'Failed to save edge-function secrets')
      }
    } catch {
      setSecretsError('An error occurred. Please try again.')
    } finally {
      setSecretsLoading(false)
    }
  }

  const [generateError, setGenerateError] = useState('')

  // Made on the server: the API keys have to be signed with the new JWT secret.
  const handleGenerateSecrets = async () => {
    setGenerateError('')
    const response = await fetch(`/api/projects/${projectId}/secrets/generate`, { method: 'POST' })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return setGenerateError(data.error ?? `Could not generate secrets (${response.status})`)
    setEnvVars(prev => ({ ...prev, ...data.secrets }))
  }

  const handleInputChange = (key: string, value: string) => {
    setEnvVars(prev => ({
      ...prev,
      [key]: value
    }))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const createInputHandler = (key: string) => (e: any) => {
    handleInputChange(key, e.target.value)
  }

  const handleSaveDomain = async () => {
    if (!domain.trim() && !studioDomain.trim()) {
      setDomainError('Please enter at least one domain')
      return
    }

    setDomainLoading(true)
    setDomainError('')
    setDomainSuccess('')

    try {
      const response = await fetch(`/api/projects/${projectId}/domain`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          domain: domain.trim() || null,
          studioDomain: studioDomain.trim() || null
        }),
      })

      const data = await response.json()

      if (response.ok) {
        setDomainVerified(data.verified)
        setDomainStatus(data.status ?? 'pending')
        setExpectedAddresses(data.expected ?? [])
        setCertificate(data.certificate ?? null)
        setStudioDomainVerified(data.studioVerified)
        setDomainSuccess(data.message)

        // The server has pointed the project's public URLs at the domain; show them, and keep the
        // form's baseline in step so Save does not send the old ones back.
        if (domain.trim() && data.verified) {
          const apiUrl = `https://${domain.trim()}`
          const urls = { API_EXTERNAL_URL: apiUrl, SUPABASE_PUBLIC_URL: apiUrl }
          setEnvVars(prev => ({ ...prev, ...urls }))
          if (saved.current) saved.current = { ...saved.current, ...urls }
        }
      } else {
        setDomainError(data.error || 'Failed to save domain')
      }
    } catch {
      setDomainError('An error occurred. Please try again.')
    } finally {
      setDomainLoading(false)
    }
  }

  const applyDomainToUrls = () => {
    if (!domain.trim()) {
      setDomainError('API domain is required to apply to URL fields')
      return
    }
    const apiUrl = `https://${domain.trim()}`
    setEnvVars(prev => ({
      ...prev,
      API_EXTERNAL_URL: apiUrl,
      SUPABASE_PUBLIC_URL: apiUrl,
    }))
    setSuccess('URL fields updated. Don\'t forget to save configuration!')
  }

  const handleRemoveDomain = async () => {
    setDomainLoading(true)
    setDomainError('')
    setDomainSuccess('')

    try {
      const response = await fetch(`/api/projects/${projectId}/domain`, {
        method: 'DELETE',
      })

      if (response.ok) {
        setDomain('')
        setDomainVerified(false)
        setStudioDomain('')
        setStudioDomainVerified(false)
        setDomainSuccess('Domains removed successfully')
      } else {
        const data = await response.json()
        setDomainError(data.error || 'Failed to remove domains')
      }
    } catch {
      setDomainError('An error occurred. Please try again.')
    } finally {
      setDomainLoading(false)
    }
  }

  const handleSystemCheck = async () => {
    setCheckingSystem(true)
    setError('')

    try {
      const response = await fetch('/api/system/check')
      if (response.ok) {
        const data = await response.json()
        setSystemChecks(data.checks)
      } else {
        setError('Failed to check system prerequisites')
      }
    } catch {
      setError('Failed to check system prerequisites')
    } finally {
      setCheckingSystem(false)
    }
  }

  const handleSaveConfiguration = async (): Promise<boolean> => {
    setLoading(true)
    setError('')
    setSuccess('')

    try {
      const response = await fetch(`/api/projects/${projectId}/env`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        // Only what was changed on this form, so a tab opened earlier does not undo later changes.
        // A project with nothing stored yet gets the whole form.
        body: JSON.stringify(
          saved.current
            ? Object.fromEntries(Object.entries(envVars).filter(([key, value]) => value !== saved.current?.[key]))
            : envVars
        ),
      })

      if (response.ok) {
        saved.current = { ...envVars }
        setSuccess('Configuration saved successfully!')
        return true
      } else {
        const data = await response.json()
        setError(data.error || 'Failed to save configuration')
      }
    } catch {
      setError('An error occurred. Please try again.')
    } finally {
      setLoading(false)
    }
    return false
  }

  const handleDeployProject = async () => {
    setDeploying(true)
    setError('')
    // What is on the form is what gets deployed.
    if (!(await handleSaveConfiguration())) return setDeploying(false)

    try {
      const response = await fetch(`/api/projects/${projectId}/deploy`, {
        method: 'POST',
      })

      if (response.ok) {
        setSuccess('Project deployed successfully!')
        setTimeout(() => {
          router.push('/dashboard')
        }, 2000)
      } else {
        const data = await response.json()
        setError(data.error || 'Failed to deploy project')
      }
    } catch {
      setError('An error occurred during deployment.')
    } finally {
      setDeploying(false)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <Image
              src="/supabase-multitenant-logo-transparent.png"
              alt="Supabase Multitenant"
              width={150}
              height={150}
              className="object-contain"
            />
          </div>
          <Link href="/dashboard">
            <Button variant="outline">Back to Dashboard</Button>
          </Link>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <div className="mb-8">
            <h2 className="text-3xl font-bold mb-2">Configure Project Environment</h2>
            <p className="text-muted-foreground">
              Configure all environment variables for your Supabase project. All fields are pre-filled with default values from the official Supabase template.
            </p>
          </div>

          {success && (
            <div className="mb-6 bg-green-500/10 border border-green-500/20 text-green-500 px-4 py-3 rounded">
              {success}
            </div>
          )}

          {error && (
            <div className="mb-6 bg-red-500/10 border border-red-500/20 text-red-500 px-4 py-3 rounded">
              {error}
            </div>
          )}

          <div className="bg-blue-500/10 border border-blue-500/20 text-blue-500 px-4 py-3 rounded mb-6">
            <p className="text-sm">
              <strong>Important:</strong> The form below is pre-filled with default values from the Supabase configuration template.
              You MUST change the default passwords, secrets, and keys before deploying to production for security reasons.
            </p>
          </div>

          <div className="space-y-6">
            {/* Domain Configuration Section */}
            <Card>
              <CardHeader>
                <CardTitle>🌐 Custom Domain Configuration</CardTitle>
                <CardDescription>
                  Configure custom domains for your Supabase API and Studio. Traefik will automatically provision SSL certificates via Let&apos;s Encrypt.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {domainSuccess && (
                    <div className="bg-green-500/10 border border-green-500/20 text-green-500 px-4 py-3 rounded text-sm">
                      {domainSuccess}
                    </div>
                  )}

                  {domainError && (
                    <div className="bg-red-500/10 border border-red-500/20 text-red-500 px-4 py-3 rounded text-sm">
                      {domainError}
                    </div>
                  )}

                  <div className="bg-blue-500/10 border border-blue-500/20 text-blue-400 px-4 py-3 rounded">
                    <h4 className="font-medium mb-2">How Custom Domains Work</h4>
                    <ol className="text-sm space-y-1 list-decimal list-inside">
                      <li>Point each domain&apos;s DNS A record to this server&apos;s IP address</li>
                      <li>Enter your domains below (API and Studio can be different)</li>
                      <li>Traefik will automatically provision SSL certificates for each</li>
                    </ol>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* API Domain */}
                    <div className="space-y-2">
                      <Label htmlFor="api_domain">API Domain (Kong)</Label>
                      <div className="flex gap-2">
                        <Input
                          id="api_domain"
                          type="text"
                          placeholder="api.example.com"
                          value={domain}
                          onChange={(e) => setDomain(e.target.value)}
                        />
                        {domain && (
                          <div className={`flex items-center px-3 py-2 rounded text-xs font-medium ${domainVerified
                            ? 'bg-green-500/10 text-green-500 border border-green-500/20'
                            : 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
                            }`}>
                            {domainStatus === 'verified' ? '✓' : domainStatus === 'failed' ? '✗' : '⏳'}
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Domain for Supabase API endpoints (PostgREST, Auth, Storage, etc.)
                      </p>
                    </div>

                    {/* Studio Domain */}
                    <div className="space-y-2">
                      <Label htmlFor="studio_domain">Studio Domain</Label>
                      <div className="flex gap-2">
                        <Input
                          id="studio_domain"
                          type="text"
                          placeholder="studio.example.com"
                          value={studioDomain}
                          onChange={(e) => setStudioDomain(e.target.value)}
                        />
                        {studioDomain && (
                          <div className={`flex items-center px-3 py-2 rounded text-xs font-medium ${studioDomainVerified
                            ? 'bg-green-500/10 text-green-500 border border-green-500/20'
                            : 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
                            }`}>
                            {studioDomainVerified ? '✓' : '⏳'}
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Domain for Supabase Studio dashboard (can be any domain you choose)
                      </p>
                    </div>
                  </div>

                  {/* Generated URLs Preview */}
                  {(domain || studioDomain) && (
                    <div className="space-y-2">
                      <Label>Your URLs</Label>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                        {domain && (
                          <div className="flex items-center gap-2 p-2 bg-gray-800/50 rounded">
                            <span className="text-muted-foreground">API:</span>
                            <code className="text-green-400">https://{domain}</code>
                          </div>
                        )}
                        {studioDomain && (
                          <div className="flex items-center gap-2 p-2 bg-gray-800/50 rounded">
                            <span className="text-muted-foreground">Studio:</span>
                            <code className="text-green-400">https://{studioDomain}</code>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-3">
                    <Button
                      onClick={handleSaveDomain}
                      disabled={domainLoading || (!domain.trim() && !studioDomain.trim())}
                      variant="outline"
                    >
                      {domainLoading ? 'Saving...' : 'Save Domain'}
                    </Button>
                    {domain && (
                      <Button
                        onClick={handleRemoveDomain}
                        disabled={domainLoading}
                        variant="destructive"
                      >
                        Remove Domain
                      </Button>
                    )}
                  </div>

                  {!domainVerified && domain && (
                    <div className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-400 px-4 py-3 rounded text-sm">
                      <strong>{domainStatus === 'failed' ? 'DNS points elsewhere:' : 'DNS not visible yet:'}</strong>{' '}
                      point an A record for <span className="font-mono">{domain}</span> at{' '}
                      <span className="font-mono">{expectedAddresses.join(', ') || 'this server\'s public IP'}</span>.
                      Reload this page once the record propagates; it turns verified on its own.
                    </div>
                  )}

                  {domainVerified && certificate && (
                    <div className="bg-green-500/10 border border-green-500/20 text-green-300 px-4 py-3 rounded text-sm">
                      <strong>Certificate:</strong> issued by {certificate.issuer}, valid until{' '}
                      {new Date(certificate.validTo).toLocaleDateString()}.
                    </div>
                  )}

                  {domain && (
                    <div className="bg-green-500/10 border border-green-500/20 text-green-300 px-4 py-3 rounded text-sm">
                      <strong>Tip:</strong> When you save the domain, the URL fields below (Site URL, API External URL, Supabase Public URL) are automatically updated to use your custom domain.
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Secrets Section */}
            <Card>
              <CardHeader>
                <CardTitle>🔐 Secrets (Critical - Must Change for Production)</CardTitle>
                <CardDescription>
                  These are the most critical security settings. Generate new secure values for production use.
                </CardDescription>
                <Button
                  onClick={handleGenerateSecrets}
                  variant="outline"
                  type="button"
                >
                  Generate New Secure Secrets
                </Button>
                {generateError && <p className="text-sm text-red-500">{generateError}</p>}
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="postgres_password">PostgreSQL Password</Label>
                    <Input
                      id="postgres_password"
                      type="password"
                      value={envVars.POSTGRES_PASSWORD}
                      onChange={createInputHandler('POSTGRES_PASSWORD')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="jwt_secret">JWT Secret</Label>
                    <Input
                      id="jwt_secret"
                      type="password"
                      value={envVars.JWT_SECRET}
                      onChange={createInputHandler('JWT_SECRET')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dashboard_username">Dashboard Username</Label>
                    <Input
                      id="dashboard_username"
                      type="text"
                      value={envVars.DASHBOARD_USERNAME}
                      onChange={createInputHandler('DASHBOARD_USERNAME')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dashboard_password">Dashboard Password</Label>
                    <Input
                      id="dashboard_password"
                      type="password"
                      value={envVars.DASHBOARD_PASSWORD}
                      onChange={createInputHandler('DASHBOARD_PASSWORD')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="secret_key_base">Secret Key Base</Label>
                    <Input
                      id="secret_key_base"
                      type="password"
                      value={envVars.SECRET_KEY_BASE}
                      onChange={createInputHandler('SECRET_KEY_BASE')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="vault_enc_key">Vault Encryption Key</Label>
                    <Input
                      id="vault_enc_key"
                      type="password"
                      value={envVars.VAULT_ENC_KEY}
                      onChange={createInputHandler('VAULT_ENC_KEY')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* JWT Keys Section */}
            <Card>
              <CardHeader>
                <CardTitle>🔑 JWT Keys</CardTitle>
                <CardDescription>
                  JSON Web Token keys for authentication. The default keys are for demo purposes only.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="anon_key">Anonymous Key (Public)</Label>
                    <Input
                      id="anon_key"
                      type="text"
                      value={envVars.ANON_KEY}
                      onChange={createInputHandler('ANON_KEY')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="service_role_key">Service Role Key (Secret)</Label>
                    <Input
                      id="service_role_key"
                      type="password"
                      value={envVars.SERVICE_ROLE_KEY}
                      onChange={createInputHandler('SERVICE_ROLE_KEY')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Database Section */}
            <Card>
              <CardHeader>
                <CardTitle>🗄️ Database Configuration</CardTitle>
                <CardDescription>
                  PostgreSQL database connection settings.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="postgres_host">PostgreSQL Host</Label>
                    <Input
                      id="postgres_host"
                      type="text"
                      value={envVars.POSTGRES_HOST}
                      onChange={createInputHandler('POSTGRES_HOST')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="postgres_db">Database Name</Label>
                    <Input
                      id="postgres_db"
                      type="text"
                      value={envVars.POSTGRES_DB}
                      onChange={createInputHandler('POSTGRES_DB')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="postgres_port">PostgreSQL Port</Label>
                    <Input
                      id="postgres_port"
                      type="text"
                      value={envVars.POSTGRES_PORT}
                      onChange={createInputHandler('POSTGRES_PORT')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Auth Settings Section */}
            <Card>
              <CardHeader>
                <CardTitle>🔐 Authentication Settings</CardTitle>
                <CardDescription>
                  Configure authentication behavior and URLs.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="site_url">Site URL</Label>
                    <Input
                      id="site_url"
                      type="text"
                      value={envVars.SITE_URL}
                      onChange={createInputHandler('SITE_URL')}
                      placeholder="https://your-app.com"
                    />
                    <p className="text-xs text-muted-foreground">
                      Your frontend app URL (where users are redirected after auth). This may differ from the API domain.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="api_external_url">API External URL</Label>
                    <Input
                      id="api_external_url"
                      type="text"
                      value={envVars.API_EXTERNAL_URL}
                      onChange={createInputHandler('API_EXTERNAL_URL')}
                      placeholder="https://your-domain.com"
                    />
                    <p className="text-xs text-muted-foreground">
                      Public URL for Supabase API (Kong). {domain && <span className="text-green-400">Auto-filled from custom domain.</span>}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="jwt_expiry">JWT Expiry (seconds)</Label>
                    <Input
                      id="jwt_expiry"
                      type="text"
                      value={envVars.JWT_EXPIRY}
                      onChange={createInputHandler('JWT_EXPIRY')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="disable_signup">Disable Signup</Label>
                    <Input
                      id="disable_signup"
                      type="text"
                      value={envVars.DISABLE_SIGNUP}
                      onChange={createInputHandler('DISABLE_SIGNUP')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Email Settings Section */}
            <Card>
              <CardHeader>
                <CardTitle>📧 Email Configuration</CardTitle>
                <CardDescription>
                  SMTP settings for authentication emails.
                </CardDescription>
                {(envVars as Record<string, string>).PLATFORM_MAIL === 'members' && (
                  <p className="text-sm text-amber-600 dark:text-amber-400">
                    This project uses the platform&apos;s mail server. Mail goes only to members of your organization,
                    at most 2 an hour. Enter your own SMTP server, save and deploy to lift both limits.
                  </p>
                )}
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="smtp_admin_email">Admin Email</Label>
                    <Input
                      id="smtp_admin_email"
                      type="email"
                      value={envVars.SMTP_ADMIN_EMAIL}
                      onChange={createInputHandler('SMTP_ADMIN_EMAIL')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_host">SMTP Host</Label>
                    <Input
                      id="smtp_host"
                      type="text"
                      value={envVars.SMTP_HOST}
                      onChange={createInputHandler('SMTP_HOST')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_port">SMTP Port</Label>
                    <Input
                      id="smtp_port"
                      type="text"
                      value={envVars.SMTP_PORT}
                      onChange={createInputHandler('SMTP_PORT')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_user">SMTP User</Label>
                    <Input
                      id="smtp_user"
                      type="text"
                      value={envVars.SMTP_USER}
                      onChange={createInputHandler('SMTP_USER')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_pass">SMTP Password</Label>
                    <Input
                      id="smtp_pass"
                      type="password"
                      value={envVars.SMTP_PASS}
                      placeholder="Leave empty to keep the current one"
                      autoComplete="new-password"
                      onChange={createInputHandler('SMTP_PASS')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="smtp_sender_name">SMTP Sender Name</Label>
                    <Input
                      id="smtp_sender_name"
                      type="text"
                      value={envVars.SMTP_SENDER_NAME}
                      onChange={createInputHandler('SMTP_SENDER_NAME')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Studio Settings Section */}
            <Card>
              <CardHeader>
                <CardTitle>🎨 Studio Configuration</CardTitle>
                <CardDescription>
                  Supabase Studio dashboard settings.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="studio_default_organization">Default Organization</Label>
                    <Input
                      id="studio_default_organization"
                      type="text"
                      value={envVars.STUDIO_DEFAULT_ORGANIZATION}
                      onChange={createInputHandler('STUDIO_DEFAULT_ORGANIZATION')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="studio_default_project">Default Project</Label>
                    <Input
                      id="studio_default_project"
                      type="text"
                      value={envVars.STUDIO_DEFAULT_PROJECT}
                      onChange={createInputHandler('STUDIO_DEFAULT_PROJECT')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="studio_port">Studio Port</Label>
                    <Input
                      id="studio_port"
                      type="text"
                      value={envVars.STUDIO_PORT}
                      onChange={createInputHandler('STUDIO_PORT')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="supabase_public_url">Supabase Public URL</Label>
                    <Input
                      id="supabase_public_url"
                      type="text"
                      value={envVars.SUPABASE_PUBLIC_URL}
                      onChange={createInputHandler('SUPABASE_PUBLIC_URL')}
                      placeholder="https://api.example.com"
                    />
                    <p className="text-xs text-muted-foreground">
                      URL that Studio uses to connect to the API (should be your <strong>API domain</strong>, not Studio domain). {domain && <span className="text-green-400">Auto-filled from API domain.</span>}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* AI Assistant Section */}
            {projectId && <AiAssistantSettings projectId={projectId} />}
            {projectId && <ApiKeysSettings projectId={projectId} />}
            {projectId && <AuthOptionsSettings projectId={projectId} />}
            {projectId && <MailTemplatesSettings projectId={projectId} />}
            {projectId && <SchedulerSettings projectId={projectId} />}
            {projectId && <AuthUrlsSettings projectId={projectId} />}
            {projectId && <AuthProvidersSettings projectId={projectId} />}
            {projectId && <CustomProvidersSettings projectId={projectId} />}

            {/* Advanced Settings Section */}
            <Card>
              <CardHeader>
                <CardTitle>⚙️ Advanced Settings</CardTitle>
                <CardDescription>
                  Optional advanced configuration settings.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="kong_http_port">Kong HTTP Port</Label>
                    <Input
                      id="kong_http_port"
                      type="text"
                      value={envVars.KONG_HTTP_PORT}
                      onChange={createInputHandler('KONG_HTTP_PORT')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="analytics_port">Analytics Port</Label>
                    <Input
                      id="analytics_port"
                      type="text"
                      value={envVars.ANALYTICS_PORT}
                      onChange={createInputHandler('ANALYTICS_PORT')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pgrst_db_schemas">PostgREST DB Schemas</Label>
                    <Input
                      id="pgrst_db_schemas"
                      type="text"
                      value={envVars.PGRST_DB_SCHEMAS}
                      onChange={createInputHandler('PGRST_DB_SCHEMAS')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="functions_verify_jwt">Functions Verify JWT</Label>
                    <Input
                      id="functions_verify_jwt"
                      type="text"
                      value={envVars.FUNCTIONS_VERIFY_JWT}
                      onChange={createInputHandler('FUNCTIONS_VERIFY_JWT')}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Edge Function Secrets Section */}
            <Card>
              <CardHeader>
                <CardTitle>⚡ Edge Function Secrets</CardTitle>
                <CardDescription>
                  Secrets exposed only to this project&apos;s edge functions via <code>Deno.env.get()</code>.
                  They are isolated from other projects and kept separate from the infrastructure
                  variables above. Redeploy the project after saving to apply changes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {secretsSuccess && (
                    <div className="bg-green-500/10 border border-green-500/20 text-green-500 px-4 py-3 rounded text-sm">
                      {secretsSuccess}
                    </div>
                  )}
                  {secretsError && (
                    <div className="bg-red-500/10 border border-red-500/20 text-red-500 px-4 py-3 rounded text-sm">
                      {secretsError}
                    </div>
                  )}

                  {functionSecrets.length === 0 && (
                    <p className="text-sm text-muted-foreground">No edge-function secrets yet.</p>
                  )}

                  {functionSecrets.map((secret, index) => (
                    <div key={index} className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <Input
                          type="text"
                          placeholder="SECRET_NAME"
                          value={secret.key}
                          onChange={(e) =>
                            setFunctionSecrets((prev) =>
                              prev.map((s, i) => (i === index ? { ...s, key: e.target.value } : s))
                            )
                          }
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <Input
                          type="password"
                          placeholder="value"
                          value={secret.value}
                          onChange={(e) =>
                            setFunctionSecrets((prev) =>
                              prev.map((s, i) => (i === index ? { ...s, value: e.target.value } : s))
                            )
                          }
                        />
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        onClick={() =>
                          setFunctionSecrets((prev) => prev.filter((_, i) => i !== index))
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  ))}

                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setFunctionSecrets((prev) => [...prev, { key: '', value: '' }])
                      }
                    >
                      Add Secret
                    </Button>
                    <Button
                      type="button"
                      onClick={handleSaveFunctionSecrets}
                      disabled={secretsLoading}
                    >
                      {secretsLoading ? 'Saving...' : 'Save Secrets'}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Deployment</CardTitle>
                <CardDescription>
                  Save your configuration and deploy the Supabase instance with Docker
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex gap-4">
                    <Button
                      onClick={() => void handleSaveConfiguration()}
                      disabled={loading}
                      variant="outline"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                      </svg>
                      {loading ? 'Saving...' : 'Save Configuration'}
                    </Button>

                    <Button
                      onClick={handleSystemCheck}
                      disabled={checkingSystem}
                      variant="secondary"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      {checkingSystem ? 'Checking...' : 'Check System'}
                    </Button>

                    <Button
                      onClick={handleDeployProject}
                      disabled={deploying || loading}
                    >
                      {deploying ? (
                        <div className="flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                          Deploying...
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10" />
                          </svg>
                          Deploy Project
                        </div>
                      )}
                    </Button>
                  </div>

                  {systemChecks && (
                    <div className="bg-card border rounded-lg p-4">
                      <h4 className="font-medium mb-2">System Prerequisites</h4>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div className={`flex items-center gap-2 ${systemChecks.docker ? 'text-green-600' : 'text-red-600'}`}>
                          <span>{systemChecks.docker ? '✅' : '❌'}</span>
                          Docker Installed
                        </div>
                        <div className={`flex items-center gap-2 ${systemChecks.dockerRunning ? 'text-green-600' : 'text-red-600'}`}>
                          <span>{systemChecks.dockerRunning ? '✅' : '❌'}</span>
                          Docker Running
                        </div>
                        <div className={`flex items-center gap-2 ${systemChecks.dockerCompose ? 'text-green-600' : 'text-red-600'}`}>
                          <span>{systemChecks.dockerCompose ? '✅' : '❌'}</span>
                          Docker Compose Available
                        </div>
                        <div className={`flex items-center gap-2 ${systemChecks.internetConnection ? 'text-green-600' : 'text-yellow-600'}`}>
                          <span>{systemChecks.internetConnection ? '✅' : '⚠️'}</span>
                          Internet Connection
                        </div>
                      </div>
                      {(!systemChecks.docker || !systemChecks.dockerRunning || !systemChecks.dockerCompose) && (
                        <div className="mt-2 p-2 bg-red-500/10 border border-red-500/20 text-red-600 text-sm rounded">
                          Please install Docker Desktop and ensure it&apos;s running before deploying.
                        </div>
                      )}
                      {!systemChecks.internetConnection && (
                        <div className="mt-2 p-2 bg-yellow-500/10 border border-yellow-500/20 text-yellow-600 text-sm rounded">
                          No internet connection detected. Deployment will use cached Docker images if available.
                        </div>
                      )}
                    </div>
                  )}

                  {!success && (
                    <p className="text-sm text-muted-foreground">
                      Save configuration first before deploying
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
}