import { describe, expect, it } from 'vitest'
import { usePrototype } from './use-prototype'

describe('account demo journeys', () => {
  it('requires the origin to adopt an assisted result before authorizing', () => {
    const demo = usePrototype()
    demo.startProvider('github')
    expect(demo.state.screen).toBe('launch')
    demo.showAssistant()
    demo.state.enteredCode = demo.state.code
    demo.pair()
    demo.finishProvider('bound')
    expect(demo.state.account).toBeNull()
    demo.checkResult()
    expect(demo.state.screen).toBe('result')
    demo.useResult()
    expect(demo.state.account).toBe('jia')
    expect(demo.state.screen).toBe('consent')
    demo.finish(true)
    expect(demo.state.screen).toBe('destination')
    expect(demo.state.outcome).toBe('allowed')
  })

  it('keeps target verification, binding and application authorization separate', () => {
    const demo = usePrototype()
    demo.startProvider('wechat')
    demo.finishProvider('unbound')
    demo.bindExisting()
    demo.startProvider('github')
    expect(demo.state.providerResult).toBe('bound')
    demo.showAssistant()
    demo.state.enteredCode = demo.state.code
    demo.pair()
    demo.finishProvider('bound')
    demo.checkResult()
    demo.useResult()
    expect(demo.state.screen).toBe('link')
    expect(demo.state.committed).toBe('')
    demo.confirmLink()
    expect(demo.state.screen).toBe('consent')
    demo.finish(false)
    expect(demo.state.outcome).toBe('denied')
    expect(demo.state.committed).toBe('账号绑定已完成。')
  })

  it('expires repeated wrong codes and lets the origin retry with a new attempt', () => {
    const demo = usePrototype()
    demo.startProvider('github')
    const oldCode = demo.state.code
    const oldGeneration = demo.state.generation
    demo.showAssistant()
    demo.state.enteredCode = 'WRONG'
    demo.pair()
    demo.pair()
    demo.pair()
    expect(demo.state.attempt).toBe('expired')
    demo.state.enteredCode = oldCode
    demo.pair()
    expect(demo.state.dialogVisible).toBe(false)
    demo.retry()
    expect(demo.state.generation).toBeGreaterThan(oldGeneration)
    expect(demo.state.code).not.toBe(oldCode)
    expect(demo.state.attemptsRemaining).toBe(3)
    expect(demo.state.screen).toBe('launch')
    demo.state.enteredCode = oldCode
    demo.pair()
    expect(demo.state.attempt).toBe('pending')
    expect(demo.state.dialogVisible).toBe(false)
  })

  it('discards an abandoned helper when starting a local provider', () => {
    const demo = usePrototype()
    demo.startProvider('github')
    demo.showAssistant()
    demo.back()
    demo.startProvider('wechat')
    expect(demo.state.assistant).toBeNull()
    expect(demo.state.role).toBe('origin')
    demo.finishProvider('bound')
    expect(demo.state.screen).toBe('consent')
  })

  it('uses the login password form after leaving fixed-account verification', () => {
    const demo = usePrototype()
    demo.selectReference('F02-19')
    demo.navigate('login')
    demo.openPassword()
    expect(demo.state.fixedTarget).toBe(false)
    demo.submitPassword()
    expect(demo.state.passwordError).not.toBe('')
    demo.state.passwordUsername = 'demo'
    demo.state.password = 'error'
    demo.submitPassword()
    expect(demo.state.screen).toBe('password')
    demo.state.password = 'demo'
    demo.submitPassword()
    expect(demo.state.screen).toBe('consent')
    expect(demo.state.password).toBe('')
  })

  it('restores authorization without repeating a completed binding', () => {
    const demo = usePrototype()
    demo.selectReference('F09-03')
    const committed = demo.state.committed
    demo.restoreCaller()
    expect(demo.state.screen).toBe('consent')
    expect(demo.state.lostCaller).toBe(false)
    demo.finish(true)
    expect(demo.state.committed).toBe(committed)
    expect(demo.state.screen).toBe('destination')
  })
})
