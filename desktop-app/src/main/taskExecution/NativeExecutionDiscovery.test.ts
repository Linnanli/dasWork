import { describe, expect, it } from 'vitest'
import { NativeExecution } from './NativeExecution'
import { NativeThreadHost } from './NativeThreadHost'

describe('retired legacy execution', () => {
  it('retains recovery without a legacy execution or discovery entry', () => {
    expect(NativeExecution.prototype).not.toHaveProperty('run')
    for (const method of ['turn', 'steer', 'setGoal', 'clearGoal', 'start', 'resume'])
      expect(NativeThreadHost.prototype).not.toHaveProperty(method)
    expect(NativeExecution.prototype.recover).toBeTypeOf('function')
  })
})
