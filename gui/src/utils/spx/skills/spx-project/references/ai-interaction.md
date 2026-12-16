# AI Interaction

Use AI Interaction when a running spx game needs a decision, such as what a guide should say or where an opponent should
move. The game defines the available commands, checks the AI's choices and controls their effects.

## AI Player

XBuilder makes `ai` available in spx files without an import. Declare an `ai.Player` and register at least one command
with `onCmd` before calling `think`. A Player needs no initialization.

For example, a guide can choose a greeting and an expression together. This sprite needs costumes named `Happy` and
`Neutral`.

```spx
type Greet struct {
    Message string `desc:"A short greeting for the visitor"`
    Smile   bool
}

var guide ai.Player

guide.onCmd Greet, (cmd) => {
    if cmd.Smile {
        setCostume "Happy"
    } else {
        setCostume "Neutral"
    }
    say cmd.Message, 2
    return ai.Break
}

onClick => {
    guide.think "Greet the visitor."
}
```

Put dialogue in a command parameter and display it in the handler.

## Roles and context

Each Player has its own role, commands and interaction history. Use `setRole` for instructions that apply across
interactions. Its optional second argument is a `map[string]any` of role details. Calling `setRole` again replaces the
role and its details.

```spx
var teacher ai.Player

teacher.setRole "Math teacher", { "Style": "Patient", "Subjects": ["Addition", "Subtraction"] }
```

Call `think` with a message of 1 to 280 characters. Its optional second argument is a `map[string]any` containing the
current game state. Include only what the AI needs for this decision, such as the board in the tic-tac-toe example.

## Commands and turns

Register each command with `player.onCmd T, (cmd) => { ... }`. The named struct `T` defines the command name and
parameters. Its handler returns an error value that tells the runtime how to proceed.

- Return `ai.Break` to finish the current `think` successfully
- Return `nil` to report success and let the AI choose another command or finish
- Return any other error to request a correction and explain what went wrong

The AI requests at most one command per turn. It must request one on the first turn and after a failed command. Each
call to `think` allows up to 20 turns. A final turn with no command counts toward this limit.

Design each command around one game decision. One handler can coordinate several effects, as in the greeting example.
Use separate commands when the next decision depends on the previous result.

### Command parameters

- Use ASCII letters, digits and underscores for command and field names, with at most 64 characters per name
- Exported fields are required parameters. Use strings, numbers, booleans, arrays, slices or nested structs
- Use `desc` tags for parameter descriptions and constraints. A `Desc() string` method can describe the command
- Check game rules before changing state. The runtime does not undo changes when a handler returns an error

For example, let the AI choose the length of a step. An invalid distance leaves the sprite in place and gives the AI a
chance to correct the request.

```spx
type Move struct {
    Distance float64 `desc:"Distance in pixels, from 1 to 50"`
}

var npc ai.Player

npc.onCmd Move, (cmd) => {
    if cmd.Distance < 1 || cmd.Distance > 50 {
        return errorf("Choose a distance from 1 to 50 pixels.")
    }
    step cmd.Distance
    return ai.Break
}

onClick => {
    npc.think "Choose how far to move forward."
}
```

### Coordinating sprites

The calling script waits for `think` to finish. Calls on the same Player run one sequence at a time. Use separate
Players for characters that need independent decisions and histories. Coordinate access to shared state in game code.

To move a group in formation, one command can take a slice of positions. Check all positions before moving any sprite.
Use `broadcast` to notify other sprites or `broadcastAndWait` to wait for their scripts to finish. Never call `think` on
the same Player from `onCmd`, `onErr` or a script they wait for. The two calls can end up waiting for each other.

### Interaction errors

Register `onErr` to handle a failed interaction. The handler accepts no arguments or one `error`.

Returning a game error from `onCmd` asks the AI for a correction and does not trigger `onErr` by itself. If the next
turn returns no command, `think` calls the registered `onErr` handler and stops.

## Tic-tac-toe opponent

Let the AI choose one empty square. Keep turn order, win detection and draws in the game code. This example assumes the
stage provides a `board` of type `[3][3]string` with empty strings for open squares. The stage function
`updateBoard(row, col, piece)` applies a move and checks the result. Broadcast `"AI turn"` only when the game is still
in progress and it is O's turn.

```spx
type MakeMove struct {
    Row int `desc:"Row index from 0 to 2"`
    Col int `desc:"Column index from 0 to 2"`
}

var opponent ai.Player

opponent.onCmd MakeMove, (cmd) => {
    if cmd.Row < 0 || cmd.Row > 2 || cmd.Col < 0 || cmd.Col > 2 || board[cmd.Row][cmd.Col] != "" {
        return errorf("Choose an empty square. Current board: %v", board)
    }
    updateBoard(cmd.Row, cmd.Col, "O")
    return ai.Break
}

opponent.onErr (err) => {
    say "I couldn't choose a move."
    printf "AI error: %v", err
}

opponent.setRole "Tic-tac-toe opponent", { "Piece": "O", "Style": "Offensive" }

onMsg "AI turn", => {
    opponent.think "Choose an empty square.", { "Board": board }
}
```

An invalid move requests a correction with the board unchanged. A valid move ends the sequence immediately, so the AI
cannot place a second piece in the same `think`.
