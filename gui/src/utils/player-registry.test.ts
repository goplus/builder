import { describe, expect, it, vi } from 'vitest'
import { registerPlayer, stopCurrentPlayer } from './player-registry'

describe('player-registry', () => {
  it('clears the active player even when stopHandler does not invoke onStopped', () => {
    const stopSpy = vi.fn()
    const player = registerPlayer(stopSpy)

    player.onStart()
    stopCurrentPlayer()
    stopCurrentPlayer()

    expect(stopSpy).toHaveBeenCalledTimes(1)
  })
})
