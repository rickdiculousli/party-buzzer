import { useState } from 'preact/hooks'
import { ChoiceField, GameSettings, NumberField, OptionField, ToggleField } from './GameSettings.tsx'
import { SetlistPanel } from './SetlistPanel.tsx'
import { REFUSAL_TEXT, colorForPlayer, packLabel } from './ui.ts'
import { MINIGAME_INFO } from './minigame-info.ts'
import { refuses, type Refusal } from '../shared/legality.ts'
import { MINIGAME_OPTIONS } from '../shared/protocol.ts'
import type { HostAction, MinigameId, ScoreKey, State } from '../shared/protocol.ts'

type Act = (a: HostAction) => void
type Fire = (a: string, data?: unknown) => void

export function HostGames({ state, act, fire, play }: { state: State; act: Act; fire: Fire; play: () => void }) {
  const setlist = !!state.setlist

  const howRefusal = refuses(state, { a: 'setSetlist', blocks: [] })

  const packBlocked = state.round.phase !== 'IDLE'
  const mode = state.games.find((g) => g.id === state.game.id)?.name

  return (
    <>
      {howRefusal && <p class="host__busy" role="status">{REFUSAL_TEXT[howRefusal]}</p>}
      <section class="host__how">
        <span class="field__label">How the night runs</span>
        <div class="host__pick">
          <button
            class="btn"
            aria-pressed={!setlist}
            disabled={!!howRefusal}
            onClick={() => act({ a: 'setSetlist', blocks: [] })}
          >
            Direct play
          </button>
          <button
            class="btn"
            aria-pressed={!!setlist}
            disabled={!!howRefusal}
            onClick={() =>
              setlist ||
              act({
                a: 'setSetlist',
                blocks: [
                  {
                    game: state.game.id,
                    options: state.game.options,
                    count: 5,
                    pack: state.reading?.pack ?? state.packs[0],
                  },
                ],
              })
            }
          >
            Setlist
          </button>
        </div>
        <p class="muted">
          {setlist
            ? 'Run a sequence of quiz and minigame blocks. Switching to Direct play clears the setlist.'
            : 'Pick games and advance manually.'}
        </p>
      </section>

      {setlist && <SetlistPanel state={state} act={act} fire={fire} said={howRefusal} />}

      <details name="game" class="host__manage host__game" open={!setlist && !state.minigame}>
        <summary>
          Quiz · {setlist ? 'reading' : `${mode} · ${state.reading?.pack ? packLabel(state, state.reading.pack) : 'no pack'}`}
        </summary>
        {!setlist && <GameSettings state={state} act={act} said={howRefusal} />}
        {!setlist && state.packs.length > 0 && (
          <section>
            <ChoiceField
              label="Pack"
              value={state.reading?.pack ?? ''}
              choices={[
                { value: '', label: 'Choose a pack…' },
                ...state.packs.map((p) => ({ value: p, label: packLabel(state, p) })),
              ]}
              disabled={packBlocked}
              onChange={(name) => name && fire('selectPack', name)}
            />
            {packBlocked && howRefusal !== 'not-idle' && <p class="muted">{REFUSAL_TEXT['not-idle']}</p>}
          </section>
        )}
        <Reading state={state} act={act} fire={fire} />
      </details>

      {!setlist && (Object.keys(MINIGAME_INFO) as MinigameId[]).map((id) => (
        <details key={id} name="game" class="host__manage host__game" open={state.minigame?.id === id}>
          <summary>{MINIGAME_INFO[id].name}{state.minigame?.id === id && ` · ${state.minigame.phase}`}</summary>
          <Launcher state={state} id={id} act={act} play={play} said={howRefusal} />
        </details>
      ))}
    </>
  )
}

function Launcher({ state, id, act, play, said }: { state: State; id: MinigameId; act: Act; play: () => void; said: Refusal | null }) {
  const [options, setOptions] = useState<Record<string, unknown>>({})
  const refusal = refuses(state, { a: 'prepareMinigame', id, options })
  return (
    <section>
      {MINIGAME_INFO[id].timed || <p class="muted">No time limit — plays to completion.</p>}
      {MINIGAME_OPTIONS[id].map((spec) => (
        <OptionField
          key={spec.key}
          spec={spec}
          value={options[spec.key]}
          disabled={false}
          onChange={(v) => setOptions({ ...options, [spec.key]: v })}
        />
      ))}
      <button
        class="btn desk-open"
        disabled={!!refusal}
        onClick={() => {
          act({ a: 'prepareMinigame', id, options })
          play()
        }}
      >
        {state.minigame?.id === id ? 'Restart' : 'Open'} {MINIGAME_INFO[id].name}
      </button>
      {refusal && refusal !== said && <p class="muted">{REFUSAL_TEXT[refusal]}</p>}
    </section>
  )
}

function Reading({ state, act, fire }: { state: State; act: Act; fire: Fire }) {
  const autoplay = (patch: Partial<typeof state.autoplay>) => act({ ...state.autoplay, ...patch, a: 'setAutoplay' })
  return (
    <section>
      <p class="eyebrow">Reading</p>
      <ToggleField
        label="Mirror question text to phones"
        hint="Phones see the words as they are read"
        checked={state.mirrorFragments}
        onChange={(on) => act({ a: 'setMirror', on })}
      />

      {state.packs.length > 0 && (
        <>
          <NumberField
            label="Answer window"
            hint="Seconds (0 = manual time-up)"
            value={state.answerWindowSec}
            min={0}
            max={120}
            onChange={(sec) => act({ a: 'setAnswerWindow', sec })}
          />
          <NumberField
            label="Choice time"
            hint="Seconds to answer choice and closest questions"
            value={state.choiceSec}
            min={5}
            max={120}
            onChange={(sec) => act({ a: 'setChoiceTime', sec })}
          />
          <NumberField
            label="Reveal time"
            hint="Seconds for a picture to sharpen; an early buzz pays up to double"
            value={state.revealSec}
            min={3}
            max={60}
            onChange={(sec) => act({ a: 'setRevealTime', sec })}
          />
          <ToggleField
            label="Autoplay"
            hint="Advances automatically between questions"
            checked={state.autoplay.on}
            onChange={(on) => autoplay({ on })}
          />

          {state.autoplay.on && (
            <>
              <NumberField
                label="Answer hold"
                hint="Seconds before arming the next question"
                value={state.autoplay.nextSec}
                min={0}
                max={60}
                step={0.5}
                onChange={(nextSec) => autoplay({ nextSec })}
              />
              <NumberField
                label="Buzz timeout"
                hint="Seconds after reading before showing the answer"
                value={state.autoplay.buzzSec}
                min={0}
                max={60}
                step={0.5}
                onChange={(buzzSec) => autoplay({ buzzSec })}
              />
              <NumberField
                label="Rebound pause"
                hint="Seconds after a wrong answer before resuming"
                value={state.autoplay.reboundSec}
                min={0}
                max={60}
                step={0.5}
                onChange={(reboundSec) => autoplay({ reboundSec })}
              />
              <NumberField
                label="Title card duration"
                hint="Seconds between blocks before starting"
                value={state.autoplay.introSec}
                min={0}
                max={60}
                step={0.5}
                onChange={(introSec) => autoplay({ introSec })}
              />
            </>
          )}
        </>
      )}

      <details class="host__manage">
        <summary>Advanced</summary>
        <ToggleField
          label="Save wrong spoken audio"
          hint="Writes missed answer WAVs and transcripts to debug/wrong-spoken/ (off on restart)"
          checked={!!state.saveWrongSpoken}
          onChange={(on) => fire('saveWrongSpoken', on)}
        />
      </details>
    </section>
  )
}

export function HostPlayers({ state, act }: { state: State; act: Act }) {
  const step = state.round.value
  const removal = state.desk?.undoStep === 'kick' ? state.desk.undo[0] : null
  const lobbyRefusal = refuses(state, { a: 'openLobby' })
  const teams = state.grouping === 'teams'
  const stepper = (key: ScoreKey) => {
    const score = state.scores[key] ?? 0
    return (
      <span class="stepper">
        <button class="btn btn--ghost" onClick={() => act({ a: 'setScore', key, score: score - step })}>−</button>
        <input
          class="input input--num"
          type="number"
          aria-label="Score"
          value={score}
          onChange={(e) => act({ a: 'setScore', key, score: Number((e.target as HTMLInputElement).value) })}
        />
        <button class="btn btn--ghost" onClick={() => act({ a: 'setScore', key, score: score + step })}>+</button>
      </span>
    )
  }

  return (
    <>
      <section class="host__players">
        {state.players.length === 0 ? (
          <p class="muted">Waiting for players — scan the QR code on the board to join.</p>
        ) : (
          state.players.map((p) => (
            <div key={p.id} class="host__player" style={{ '--c': colorForPlayer(state, p.id) }}>
              <span class={p.connected ? 'lamp-dot is-on' : 'lamp-dot is-off'} />
              <input
                class="input"
                aria-label="Name"
                value={p.name}
                onChange={(e) =>
                  act({ a: 'rename', playerId: p.id, name: (e.target as HTMLInputElement).value })
                }
              />
              <span class="desk-tiny host__away">{p.connected ? '' : 'away'}</span>
              {teams ? (
                <select
                  class="input host__team"
                  aria-label="Team"
                  value={p.teamId ?? ''}
                  onChange={(e) =>
                    act({
                      a: 'assign',
                      playerId: p.id,
                      teamId: (e.target as HTMLSelectElement).value || undefined,
                    })
                  }
                >
                  <option value="">No team</option>
                  {state.teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              ) : stepper(p.id)}
              <button class="btn btn--ghost host__remove" onClick={() => act({ a: 'kick', playerId: p.id })}>
                Remove
              </button>
            </div>
          ))
        )}
        {removal && (
          <div class="host__removed">
            <span>{removal}</span>
            <button class="btn btn--ghost" onClick={() => act({ a: 'undo' })}>Undo</button>
          </div>
        )}
      </section>

      <section class="host__players">
        <div class="host__toggles">
          <label class="field desk-tiny">
            Play as teams
            <input
              class="toggle"
              type="checkbox"
              checked={teams}
              disabled={!!state.minigame}
              onChange={(e) =>
                act({
                  a: 'setGrouping',
                  grouping: (e.target as HTMLInputElement).checked ? 'teams' : 'solo',
                })
              }
            />
          </label>
          {teams && (
            <button
              class="btn"
              onClick={() =>
                act({
                  a: 'addTeam',
                  name: `Team ${state.teams.length + 1}`,
                  color: `var(--id-${(state.teams.length % 6) + 1})`,
                })
              }
            >
              Add team
            </button>
          )}
        </div>
        {teams && state.teams.map((t) => (
          <div key={t.id} class="host__player" style={{ '--c': t.color }}>
            <span class="row__label">{t.name}</span>
            {stepper(t.id)}
          </div>
        ))}
      </section>

      <section class="host__toggles">
        <span class="muted">{state.arrival?.kind === 'lobby' ? 'Lobby open — players can test their buzzers.' : 'Let players test their buzzers before starting (no points).'}</span>
        <button
          class="btn btn--ghost"
          disabled={state.arrival?.kind === 'lobby' || !!lobbyRefusal}
          title={lobbyRefusal ? REFUSAL_TEXT[lobbyRefusal] : undefined}
          onClick={() => act({ a: 'openLobby' })}
        >
          Open lobby
        </button>
      </section>

      <section class="host__toggles">
        <span class="muted">Tracks all results since the last reset.</span>
        <button
          class="btn btn--ghost host__clear"
          disabled={!!refuses(state, { a: 'clearNight' })}
          onClick={() => act({ a: 'clearNight' })}
        >
          Clear night
        </button>
      </section>

      <p class="muted">Score buttons step by {step} pts. Shortcuts pause while typing.</p>
    </>
  )
}
