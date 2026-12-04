import { describe, expect, it, vi } from 'vitest'

import { PrimaryRuntimeCapabilityPolicy } from './PrimaryRuntimeCapabilityPolicy'

describe('PrimaryRuntimeCapabilityPolicy', () => {
  it('publishes the loader independently and enables instructions after skill synchronization', async () => {
    const policy = new PrimaryRuntimeCapabilityPolicy(true)
    expect(await policy.snapshot()).toMatchObject({
      loaderPublished: true,
      workspaceInstructionsEnabled: false,
      presentationsEligible: false
    })

    const state = policy.update({
      diagnostic: {
        status: 'ready',
        issues: []
      },
      runtimePluginsSynchronized: true
    })
    expect(state).toMatchObject({
      workspaceInstructionsEnabled: true,
      presentationsEligible: true,
      runtimePluginsSynchronized: true
    })
  })

  it('uses the Main-owned app-server gate for loader publication and invalidates it on demand', async () => {
    let enabled = false
    const invalidate = vi.fn()
    const policy = new PrimaryRuntimeCapabilityPolicy({
      productFeatureEnabled: true,
      loaderFeatureGate: {
        isEnabled: async () => enabled,
        invalidate
      }
    })
    policy.update({
      diagnostic: {
        status: 'ready',
        issues: []
      },
      runtimePluginsSynchronized: true
    })

    await expect(policy.snapshot()).resolves.toMatchObject({
      loaderPublished: false,
      workspaceInstructionsEnabled: false,
      presentationsEligible: true
    })

    enabled = true
    policy.invalidateLoaderFeatureCache()
    await expect(policy.snapshot()).resolves.toMatchObject({
      loaderPublished: true,
      workspaceInstructionsEnabled: true
    })
    expect(invalidate).toHaveBeenCalledOnce()
  })

  it('keeps loader and preview available while Skill synchronization is pending', async () => {
    const policy = new PrimaryRuntimeCapabilityPolicy(true)
    policy.update({
      diagnostic: {
        status: 'ready',
        issues: []
      },
      runtimePluginsSynchronized: false
    })

    await expect(policy.snapshot()).resolves.toMatchObject({
      loaderPublished: true,
      workspaceInstructionsEnabled: false,
      presentationsEligible: true
    })

    policy.update({
      diagnostic: {
        status: 'ready',
        issues: []
      },
      runtimePluginsSynchronized: true
    })

    await expect(policy.snapshot()).resolves.toMatchObject({
      loaderPublished: true,
      workspaceInstructionsEnabled: true,
      presentationsEligible: true
    })
  })
})
