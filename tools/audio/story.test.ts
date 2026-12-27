import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CORE_CATALOG } from '../../client/audio/catalog.ts'
import { isOwnLevel } from '../../client/audio/spec.ts'
import { POUR_CUES, pourCues, semanticOf } from '../../shared/choreography.ts'
import { type QuestionKind, WON_BY } from '../../shared/protocol.ts'
import { MOMENT_RULES, RATE, phonOf, renderStereo, resample, runsOf, spreadOf, type Stem } from './dsp.ts'
import { judgeStory, readStory, renderCue, type Story } from './story.ts'
import { MOMENTS, STORIES } from './stories.ts'

const failing = (story: Story) => judgeStory(story, readStory(story)).filter((r) => r.status === 'fail')

for (const [kind, ends] of Object.entries(STORIES)) {
  if (kind === 'reveal') continue
  test(`${kind}: every way it can end sounds finished, heard and in time`, () => {
    for (const [end, story] of Object.entries(ends)) {
      assert.deepEqual(
        failing(story).map((r) => r.text),
        [],
        `${kind}, ${end}: ${story.about}`,
      )
    }
  })
}

test('every kind of question has an ending somebody wins and one nobody does', () => {
  for (const kind of Object.keys(WON_BY) as QuestionKind[]) {
    const paid = Object.values(STORIES[kind]).map((story) =>
      story.cues.some((c) => semanticOf(c.cue) === 'home-won' || semanticOf(c.cue) === 'points'),
    )
    assert.deepEqual([...new Set(paid)].sort(), [false, true], kind)
  }
})

test('a night or a match is won on home', () => {
  for (const cue of ['fanfare', 'ink-win', 'poker-final'] as const) {
    const story: Story = { about: cue, cues: [{ cue }], answerAt: 0, doneAt: 0 }
    assert.deepEqual(
      failing(story)
        .filter((r) => r.id === 'ending' || r.id === 'peak')
        .map((r) => r.text),
      [],
      cue,
    )
  }
})

test('the points pours together sit at 55 phon however many players score', () => {
  for (const scorers of [3, 4, 6, 8, 12]) {
    const mix = { left: new Float32Array(RATE * 2), right: new Float32Array(RATE * 2) }
    for (const { cue, offsetMs, rateScale, gain } of pourCues(Array(scorers).fill(100))) {
      const one = resample(renderStereo(CORE_CATALOG.get(cue)!.recipe), rateScale ?? 1)
      const from = Math.round(((offsetMs ?? 0) / 1000) * RATE)
      for (const side of ['left', 'right'] as const) {
        for (let i = 0; i < one[side].length && from + i < mix[side].length; i++) {
          mix[side][from + i]! += one[side][i]! * (gain ?? 1)
        }
      }
    }
    const phon = phonOf(mix)
    assert.ok(Math.abs(phon - 55) <= 1, `${scorers} pours are ${phon} phon`)
  }
})

const inGame = new Map<string, Stem[]>()
for (const [name, m] of Object.entries(MOMENTS)) {
  inGame.set(
    name,
    m.actions.map((a): Stem => {
      const pcm = renderCue(a.cue!, a.rateScale ?? 1)
      const gain = a.gain ?? 1
      return {
        sound: a.cue!,
        atMs: a.at * 1000,
        leadMs: 0,
        gain,
        pcm: { rate: RATE, left: pcm.left.map((v) => v * gain), right: pcm.right.map((v) => v * gain) },
      }
    }),
  )
}

test('a run of one sound in a game moment stays near the loudness of one hit', () => {
  for (const [name, stems] of inGame) {
    const tiered = stems.filter((s) => {
      const entry = CORE_CATALOG.get(s.sound)
      return !entry || !isOwnLevel(entry.spec)
    })
    for (const r of runsOf(MOMENT_RULES, tiered)) {
      assert.ok(
        r.overPhon <= MOMENT_RULES.run.over.pass,
        `${name}: ${r.count} ${r.sound} together are ${r.phon} phon, ${r.overPhon} over one (${r.onePhon})`,
      )
    }
  }
})

test('in every game moment the loudest beat stays under twice as loud as the quietest', () => {
  const pourSet = new Set<string>(POUR_CUES)
  for (const [name, stems] of inGame) {
    const s = spreadOf(
      MOMENT_RULES,
      stems.filter((st) => !pourSet.has(st.sound)),
    )
    if (!s) continue
    assert.ok(
      s.apartPhon <= MOMENT_RULES.spread.pass,
      `${name}: ${s.loudest} is ${s.loudestPhon} phon, ${s.apartPhon} over ${s.quietest} (${s.quietestPhon})`,
    )
  }
})
