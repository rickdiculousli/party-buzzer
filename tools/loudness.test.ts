import test from 'node:test'
import assert from 'node:assert/strict'
import { RECIPES } from '../client/cues.ts'
import { flatten, type Bed } from '../client/music.ts'
import { LIMITER } from '../client/sound.ts'
import type { Recipe } from '../client/synth.ts'
import { BED_CEILING, BED_LEVELS, SLACK, STANDARD, TIERS, level, measure, render, renderBed, sustained } from './loudness.ts'
import { live } from './qa/sound.ts'

test('every cue sits on its loudness tier', () => {
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const tier = STANDARD[cue]
    assert.ok(tier, `${cue} has no tier in client/cues.ts`)
    if (tier === 'exempt') continue
    const { lufs } = level(recipe)
    assert.ok(Math.abs(lufs - TIERS[tier]) <= SLACK, `${cue} is ${lufs.toFixed(1)} LUFS, its ${tier} tier is ${TIERS[tier]}: npm run loudness -- --apply`)
  }
})

test('no cue alone reaches the limiter: every peak stays a decibel and a half under its threshold', () => {
  for (const [cue, recipe] of Object.entries(RECIPES as Record<string, Recipe>)) {
    const peak = Math.max(...[1, 2, 3, 4, 5].map((seed) => measure(render(recipe, seed)).peak))
    assert.ok(peak <= LIMITER.threshold - 1.5, `${cue} peaks at ${peak.toFixed(1)} dBFS against a ${LIMITER.threshold} dBFS limiter`)
  }
})

test('each bed holds its level, empty and full, under the signal cues, with few voices at once', () => {
  for (const [bed, levels] of Object.entries(BED_LEVELS) as [Bed, number[]][])
    levels.forEach((target, intensity) => {
      const samples = renderBed(bed, intensity, 8)
      const held = sustained(samples)
      assert.ok(Math.abs(held - target) <= SLACK, `${bed} at ${intensity} holds ${held.toFixed(1)} LUFS, its level is ${target}`)
      const { lufs } = measure(samples)
      assert.ok(lufs <= BED_CEILING, `${bed} at ${intensity} reaches ${lufs.toFixed(1)} LUFS, as loud as a signal cue`)
      const { voices } = live(flatten(bed, 8, intensity, 1))
      assert.ok(voices <= 14, `${bed} at ${intensity} sounds ${voices} voices at once`)
    })
})
