import { describe, expect, it } from 'vitest'
import vercelJsonText from '../vercel.json?raw'

interface VercelConfig {
  rewrites?: { source: string; destination: string }[]
}

describe('vercel deployment config', () => {
  it('rewrites SPA routes to index.html so deep links and refreshes load the app', () => {
    const config = JSON.parse(vercelJsonText) as VercelConfig

    expect(config.rewrites).toContainEqual({
      source: '/(.*)',
      destination: '/index.html',
    })
  })
})
