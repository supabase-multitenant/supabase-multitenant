import { composeEnv } from '@/lib/compose-env'
import { NextRequest, NextResponse } from 'next/server'
import { requirePanelOwner } from '@/lib/access'
import { exec } from 'child_process'
import { promisify } from 'util'

const execAsync = promisify(exec)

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

export async function GET(request: NextRequest) {
  try {
    // Host details are for whoever runs the panel, not for every member.
    const owner = await requirePanelOwner(request)
    if (owner.response) return owner.response

    // Check system prerequisites
    const checks = {
      docker: false,
      dockerCompose: false,
      internetConnection: false,
      dockerRunning: false,
    }
    
    try {
      await execAsync('docker --version')
      checks.docker = true
      
      // Check if Docker daemon is running
      await execAsync('docker info')
      checks.dockerRunning = true
    } catch {
      // Docker not available or not running
    }
    
    try {
      await execAsync('docker compose version', { env: await composeEnv() })
      checks.dockerCompose = true
    } catch {
      // Docker Compose not available
    }
    
    // Multi-layered internet connectivity check
    checks.internetConnection = await checkInternetConnectivity()

    return NextResponse.json({ checks })
  } catch (error) {
    console.error('System check error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}