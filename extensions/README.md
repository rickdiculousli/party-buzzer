# Extension games

A game that isn't part of party-buzzer itself lives in a repo of its own, cloned
into a folder here. Git ignores those folders, so nothing in them reaches this
repo.

```sh
git clone <repo> extensions/<any name>
```

Then `npm run build` and `npm start` as usual. The game is in the host's Games
drawer and can be a setlist block. Delete the folder and build again to take it out.

Every folder one level down in the repo that has a `game.ts` is a game, and the folder's
name is its id:

| File | Exports as default | Read by |
| --- | --- | --- |
| `game.ts` | `ExtensionGame`: name, the words on its title card, host options, seats | Everything |
| `server.ts` | `MinigameDefinition`: the rules | The server |
| `client.tsx` | `ExtensionClient`: the phone and board, and its own lobby if it has one | The browser build |
| `review.ts` (optional) | `ExtensionReview`: frozen screens for `npm run test:review` | The review workbench |
| `sound-kit.ts` (optional) | `SoundKit`: `{ specs, manifest }` (export `specs` in `sound-specs.ts` or `sound-kit.ts`, then run `npm run audio:ingest -- --ext extensions/<repo>/<game>` to write `catalog.generated.json`) | `AudioCatalog` via `vite.extensions.ts` |
| `public/` (optional) | Files served from `/`. Put them in a subfolder with the game's name | The build |
| `pages/` (optional) | Test pages, opened by name on the dev server only | `npm run dev` |

- Import party-buzzer's code as `#core/<path>`, such as `#core/shared/protocol.ts`.
- `game.ts` is loaded while `shared/protocol.ts` is still starting, so it and the
  files it imports may take only types from `#core`.
- Add the game's inputs and frames to `ExtensionGames` in `game.ts`, and `MinigameFrame` and the
  rest know them:

  ```ts
  declare module '#core/shared/protocol.ts' {
    interface ExtensionGames { chess: { input: ChessInput; board: ChessBoard; player: ChessPlayer } }
  }
  ```

`npm test`, `npm run test:changed`, `npm run typecheck` and the comment check cover
the games that are here. An extension can't add npm packages.

## Worktrees

To work on a game in a separate checkout, put a worktree of its repo inside a worktree
of party-buzzer:

```sh
git worktree add /full/path/to/wt -b my-change
git -C extensions/<name> worktree add /full/path/to/wt/extensions/<name> -b my-change
```

Then run `npm ci` in the new worktree. Its commits are kept in the main checkout's copy of
the repo, so they outlast the folder; uncommitted changes don't.

If you use T3 Code, it does this for you: it finds the repos in `extensions/` and gives
each new worktree thread its own worktree of them.
