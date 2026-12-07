import { describe, expect, it } from 'vitest'
import { createGame, gameGrid, stepGame } from './generation-game'

function ringGame() {
  const game = createGame('ArrowRight', 5, 5, 0)
  game.paths = new Set([6, 7, 8, 11, 13, 16, 17, 18])
  game.player = { x: 1, y: 1 }
  game.pellets = new Set(game.paths)
  game.eaten = new Map([[6, 0]])
  game.ghosts = [{ x: 3, y: 3, restUntil: 0 }]
  return game
}

describe('generation game', () => {
  it.each([
    [180, 180],
    [360, 360],
    [720, 560]
  ])('fits the maze inside the loading viewport at %i × %i', (width, height) => {
    const grid = gameGrid(width, height)
    expect(grid.columns % 2).toBe(1)
    expect(grid.rows % 2).toBe(1)
    expect(grid.x).toBeGreaterThan(0)
    expect(grid.y).toBeGreaterThan(0)
    expect(grid.x * 2 + (grid.columns - 1) * 20 * grid.scale).toBe(width)
    expect(grid.y * 2 + (grid.rows - 1) * 20 * grid.scale).toBe(height - 32)
  })

  it.each([
    [15, 7],
    [30, 22]
  ])('keeps every pellet reachable without dead ends at %i × %i', (columns, rows) => {
    const game = createGame('ArrowRight', columns, rows, 0)
    const start = game.player.y * game.columns + game.player.x
    const queue = [start]
    const visited = new Set(queue)
    for (let i = 0; i < queue.length; i++) {
      const key = queue[i]
      const adjacent = [key - 1, key + 1, key - game.columns, key + game.columns].filter((next) => game.paths.has(next))
      expect(adjacent.length).toBeGreaterThanOrEqual(2)
      for (const next of adjacent) {
        if (visited.has(next)) continue
        visited.add(next)
        queue.push(next)
      }
    }
    expect(visited).toEqual(game.paths)
    expect(game.pellets.size).toBe(game.paths.size - 1)
    expect(game.walls).not.toBe('')
  })

  it('stops at walls, buffers turns, and records eaten pellets', () => {
    const game = ringGame()
    game.ghosts = []
    stepGame(game, 120)
    game.turn = 'ArrowDown'
    stepGame(game, 240)
    expect(game.player).toEqual({ x: 3, y: 1 })
    stepGame(game, 360)
    expect(game.player).toEqual({ x: 3, y: 2 })
    stepGame(game, 480)
    stepGame(game, 600)
    expect(game.player).toEqual({ x: 3, y: 3 })
    expect(game.eaten.get(18)).toBe(480)
  })

  it.each([false, true])('wins on the last pellet unless caught on that step (collision: %s)', (collision) => {
    const game = ringGame()
    game.eaten = new Map([...game.paths].map((key) => [key, 0]))
    game.eaten.delete(7)
    if (collision) Object.assign(game.ghosts[0], { x: 2, y: 1 })
    stepGame(game, 120)
    expect(game.status).toBe(collision ? 'caught' : 'won')
    expect(game.finishedAt).toBe(120)
    const position = game.player
    stepGame(game, 240)
    expect(game.player).toBe(position)
    expect(game.ticks).toBe(1)
  })

  it('keeps a resting ghost in place before it chases the player', () => {
    const game = ringGame()
    game.direction = game.turn = 'ArrowUp'
    game.ghosts = [{ x: 1, y: 2, restUntil: 300 }]
    stepGame(game, 100)
    stepGame(game, 200)
    expect(game.ghosts[0]).toMatchObject({ x: 1, y: 2 })
    stepGame(game, 300)
    stepGame(game, 400)
    expect(game.ghosts[0]).toMatchObject({ x: 1, y: 1 })
    expect(game.status).toBe('caught')
  })
})
