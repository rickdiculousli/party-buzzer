const ARTICLES = new Set(['a', 'an', 'the'])

function rawTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t !== '')
}

function contentTokens(raw: string[]): string[] {
  return raw.filter((t) => !ARTICLES.has(t))
}

function edits(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = up
    }
  }
  return prev[b.length]
}

const VOICED_PAIRS = new Set([
  'td', 'dt',
  'kg', 'gk',
  'pb', 'bp',
  'sz', 'zs',
  'fv', 'vf',
  'Cj', 'jC',
  'gj', 'jg',
])

const SILENT_PREFIX = /^(kn|gn|wr|ps|pn|pt|ts)/

type PhoneticForm = { code: string; vowels: number; consonants: number }

function encodePhonetic(s: string, keepPrefix: boolean, softCch: boolean): PhoneticForm {
  let p = keepPrefix
    ? s.replace(SILENT_PREFIX, (m) => `${m[0]}a${m[1]}`)
    : s
        .replace(/^kn/, 'n')
        .replace(/^gn/, 'n')
        .replace(/^wr/, 'r')
        .replace(/^ps/, 's')
        .replace(/^pn/, 'n')
        .replace(/^pt/, 't')
        .replace(/^ts/, 's')
        .replace(/^x/, 'z')
  p = p
    .replace(/wh/g, 'w')
    .replace(/ough/g, 'o')
    .replace(/augh/g, 'o')
    .replace(/eigh/g, 'a')
    .replace(/igh/g, 'i')
    .replace(/[tsc]ion/g, 'Sn')
    .replace(/[tc]ial/g, 'Sl')
    .replace(/[tc]ious/g, 'Ss')
    .replace(/cch/g, softCch ? 'C' : 'k')
    .replace(/tch/g, 'C')
    .replace(/ch/g, 'C')
    .replace(/sh/g, 'S')
    .replace(/th/g, 'T')
    .replace(/ph/g, 'f')
    .replace(/gh(?=[aeiouy])/g, 'g')
    .replace(/gh/g, '')
    .replace(/([aeiou])h(?![aeiou])/g, '$1')
    .replace(/([aeo])w(?![aeiou])/g, '$1')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/dg(?=[eiy])/g, 'j')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/x/g, 'ks')
    .replace(/eye/g, 'i')
    .replace(/(^|[aeiou])y(?=[aeiou])/g, '$1Y')
    .replace(/y/g, 'i')
  if (p.length >= 3 && p.endsWith('e') && !p.endsWith('ee') && !p.endsWith('le')) p = p.slice(0, -1)
  else if (p.length > 3 && p.endsWith('le') && !/[aeiou]/.test(p[p.length - 3])) p = p.slice(0, -2) + 'Vl'
  p = p.replace(/(.)\1+/g, '$1')
  if (/[aeiou].*[pkfsSC]ed$/.test(p)) p = p.slice(0, -2) + 't'
  else if (/[aeiou].*[^aeiouytd]ed$/.test(p)) p = p.slice(0, -2) + 'd'
  p = p.replace(/(.)\1+/g, '$1')
  const code = p.replace(/[aeiou]+/g, 'V').replace(/V+/g, 'V')
  const vowels = (code.match(/V/g) ?? []).length
  return { code, vowels, consonants: code.length - vowels }
}

function phoneticForms(s: string): PhoneticForm[] {
  const hasPrefix = SILENT_PREFIX.test(s)
  const hasCch = s.includes('cch')
  const out = [encodePhonetic(s, false, false)]
  const seen = new Set([out[0].code])
  const add = (keepPrefix: boolean, softCch: boolean) => {
    const f = encodePhonetic(s, keepPrefix, softCch)
    if (!seen.has(f.code)) {
      seen.add(f.code)
      out.push(f)
    }
  }
  if (hasPrefix) add(true, false)
  if (hasCch) add(false, true)
  if (hasPrefix && hasCch) add(true, true)
  return out
}

function phoneticCost(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, () => 0)
  for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + (b[j - 1] === 'V' ? 0.4 : 1)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = prev[0] + (a[i - 1] === 'V' ? 0.4 : 1)
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]
      const ac = a[i - 1]
      const bc = b[j - 1]
      const sub = ac === bc ? 0 : VOICED_PAIRS.has(ac + bc) ? 0.4 : 1
      prev[j] = Math.min(
        prev[j] + (ac === 'V' ? 0.4 : 1),
        prev[j - 1] + (bc === 'V' ? 0.4 : 1),
        diag + sub,
      )
      diag = up
    }
  }
  return prev[b.length]
}

const highEnd = (s: string) => /(?:ee|ie|ey|[iy])$/.test(s)

function phoneticClose(a: string, b: string): boolean {
  if (!/^[a-z]{4,}$/.test(a) || !/^[a-z]{3,}$/.test(b)) return false
  const fa = phoneticForms(a)
  const fb = phoneticForms(b)
  return fa.some((pa) =>
    pa.vowels >= 2 &&
    fb.some((pb) => {
      if (pb.vowels < 2) return false
      if (pa.consonants >= 2 && pb.consonants >= 2) return phoneticCost(pa.code, pb.code) <= 0.5
      return pa.consonants >= 1 && pa.code === pb.code && highEnd(a) === highEnd(b)
    }),
  )
}

function junctureClose(a: string, b: string): boolean {
  if (!/^[a-z]{4,}$/.test(a) || !/^[a-z]{4,}$/.test(b)) return false
  const fa = phoneticForms(a)
  const fb = phoneticForms(b)
  return fa.some((pa) =>
    pa.code.startsWith('V') && pa.vowels >= 2 && pa.consonants >= 2 &&
    fb.some((pb) =>
      pb.code.startsWith('nV') && pb.vowels >= 2 && pb.consonants >= 3 &&
      phoneticCost(pa.code, pb.code.slice(1)) <= 0.5,
    ),
  )
}

const sameStart = (a: string, b: string) =>
  a[0] === b[0] || (/[aeiou]/.test(a[0]) && /[aeiou]/.test(b[0]))

function within(a: string, b: string): boolean {
  if (a === b) return true
  if (phoneticClose(a, b)) return true
  const minLen = Math.min(a.length, b.length)
  if (minLen < 6 || !sameStart(a, b)) return false
  return edits(a, b) <= (minLen >= 8 ? 2 : 1)
}

function phraseClose(a: string, b: string): boolean {
  if (!/^[a-z]{7,}$/.test(a) || !/^[a-z]{7,}$/.test(b) || !sameStart(a, b)) return false
  const fa = phoneticForms(a)
  const fb = phoneticForms(b)
  return fa.some((pa) =>
    pa.vowels >= 3 && pa.consonants >= 6 &&
    fb.some((pb) => pb.vowels >= 3 && pb.consonants >= 6 && phoneticCost(pa.code, pb.code) <= 1),
  )
}

export function matchAnswer(transcript: string, answers: string[]): boolean {
  const heardRaw = rawTokens(transcript)
  const heard = contentTokens(heardRaw)
  if (heard.length === 0) return false
  return answers.some((variant) => {
    const want = contentTokens(rawTokens(variant))
    if (want.length === 0) return false
    if (want.every((w) =>
      heard.some((h) => within(w, h)) ||
      heardRaw.some((h, i) =>
        (i + 1 < heardRaw.length && within(w, h + heardRaw[i + 1])) ||
        (w.length >= 6 && i + 2 < heardRaw.length && within(w, h + heardRaw[i + 1] + heardRaw[i + 2])) ||
        (i > 0 && heardRaw[i - 1] === 'a' && (
          junctureClose(w, h) ||
          (i + 1 < heardRaw.length && junctureClose(w, h + heardRaw[i + 1]))
        )),
      ),
    )) return true
    if (want.length < 2 || !want.every((w) => /^[a-z]+$/.test(w))) return false
    const joined = want.join('')
    const maxSpan = want.length + 1
    for (let i = 0; i < heardRaw.length; i++) {
      let span = heardRaw[i]
      for (let len = 2; len <= maxSpan && i + len <= heardRaw.length; len++) {
        span += heardRaw[i + len - 1]
        if (phraseClose(joined, span)) return true
      }
    }
    return false
  })
}

export type RetryReason = 'empty' | 'false-start'

const squeeze = (s: string) => s.replace(/(.)\1+/g, '$1')
const collapseTriple = (s: string) => s.replace(/(.)\1{2,}/g, '$1$1')

const VOCAL_FILLER_RE = /^(?:[aeou]+h+|h+(?:a+h+|e+h+|u+h+|o+h+)|h+m+p*h*|m+h+m+|m+|u+h*m+|e+r+m*|u+r{2,}|u+g+h+|a+r+g+h*|a+w+|e+w+|o+w+|o+o+h+|s+h+|p+f+t+|p+s+h+t*|t+s+k+|t+c+h+|b+r{2,}|w+h*e+w+|p+h+e+w+|w+h*o+a+h*|o+p+e*|o+h+n+o+|u+h+o+h+)$/

const STANDALONE_FILLERS = new Set([
  'a', 'an', 'the', 'i', 'im', 'its', 'thats',
  'uh', 'um', 'er', 'ah', 'oh', 'eh', 'hm', 'mm', 'mhm', 'huh', 'ugh',
  'uhm', 'erm', 'hmph', 'aww', 'aw', 'ew', 'ow', 'ooh', 'shh', 'sh',
  'phew', 'whew', 'whoa', 'woah', 'ope', 'oop', 'uhoh', 'welp', 'yikes',
  'sec', 'wait', 'oops', 'whoops', 'woops', 'oopsie', 'whoopsie', 'whoopsy', 'whoopsies', 'woopsy',
  'sorry', 'pardon', 'excuse', 'accident', 'accidental', 'accidentally',
  'mistake', 'misclick', 'mispress', 'misfire', 'nevermind',
  'cancel', 'abort', 'retry', 'redo', 'restart', 'undo',
  'hello', 'testing', 'cough', 'sigh', 'sneeze', 'glitch', 'glitched',
  'dunno', 'idk', 'unsure',
  'shoot', 'dang', 'darn', 'damn', 'crap', 'heck', 'jeez', 'geez', 'gosh', 'fuck', 'shit',
])

const VOWEL_ONLY_FUZZY_WORDS = [
  'wait', 'oops', 'woops', 'sorry', 'hello', 'whoa', 'woah', 'yikes', 'welp', 'jeez', 'geez', 'gosh', 'retry', 'abort', 'cough', 'dunno', 'unsure',
]

const FUZZY_FALSE_START_WORDS = [
  'waiting', 'oopsie', 'whoops', 'whoopsie', 'whoopsy', 'woopsy',
  'pardon', 'excuse', 'accident', 'accidental', 'accidentally',
  'mistake', 'misclick', 'mispress', 'misfire', 'nevermind',
  'cancel', 'restart', 'testing', 'sneeze', 'glitch', 'glitched',
]

const PHRASE_FUZZY_WORDS = new Set([
  ...VOWEL_ONLY_FUZZY_WORDS,
  ...FUZZY_FALSE_START_WORDS,
  'second', 'minute', 'moment', 'hold', 'hang', 'button', 'wrong',
  'pressed', 'press', 'tapped', 'clicked', 'bumped', 'touched', 'pushed', 'buzzed',
  'released', 'release', 'slipped', 'slip', 'finger', 'thumb', 'hand',
  'early', 'soon', 'fast', 'quick', 'mean', 'meant', 'didnt', 'wasnt',
  'ready', 'think', 'again', 'over', 'back', 'scratch', 'forget', 'disregard', 'ignore',
  'work', 'working', 'hear', 'listening', 'check', 'test', 'happened', 'mind',
  'fault', 'total', 'pure', 'about', 'that', 'this', 'there', 'give', 'gimme', 'just',
  'dont', 'know', 'sure', 'idea', 'clue', 'have', 'blanking', 'blank',
])

const FALSE_START_PHRASES: string[][] = [
  ['wait', 'a', 'sec'],
  ['wait', 'a', 'second'],
  ['wait', 'a', 'minute'],
  ['wait', 'a', 'moment'],
  ['wait', 'one', 'sec'],
  ['wait', 'one', 'second'],
  ['wait', 'one', 'minute'],
  ['wait', 'one', 'moment'],
  ['wait', 'up'],
  ['wait', 'no'],
  ['wait', 'hold', 'on'],
  ['no', 'wait'],
  ['no', 'no', 'wait'],
  ['oh', 'wait'],
  ['ah', 'wait'],
  ['uh', 'wait'],
  ['hold', 'on'],
  ['hold', 'up'],
  ['hold', 'it'],
  ['hang', 'on'],
  ['one', 'sec'],
  ['one', 'second'],
  ['one', 'moment'],
  ['one', 'minute'],
  ['just', 'a', 'sec'],
  ['just', 'a', 'second'],
  ['just', 'a', 'moment'],
  ['just', 'a', 'minute'],
  ['give', 'me', 'a', 'sec'],
  ['give', 'me', 'a', 'second'],
  ['give', 'me', 'a', 'moment'],
  ['give', 'me', 'a', 'minute'],
  ['give', 'me', 'one', 'sec'],
  ['give', 'me', 'one', 'second'],
  ['gimme', 'a', 'sec'],
  ['gimme', 'a', 'second'],
  ['gimme', 'a', 'moment'],
  ['gimme', 'a', 'minute'],
  ['let', 'me', 'think'],
  ['let', 'me', 'try'],
  ['let', 'me', 'try', 'again'],
  ['let', 'me', 'redo'],
  ['let', 'me', 'redo', 'that'],
  ['let', 'me', 'restart'],
  ['let', 'me', 'start', 'over'],
  ['let', 'me', 'go', 'again'],
  ['start', 'over'],
  ['try', 'again'],
  ['try', 'that', 'again'],
  ['go', 'again'],
  ['one', 'more', 'time'],
  ['do', 'over'],
  ['do', 'that', 'again'],
  ['say', 'that', 'again'],
  ['scratch', 'that'],
  ['take', 'that', 'back'],
  ['never', 'mind'],
  ['forget', 'it'],
  ['forget', 'that'],
  ['disregard'],
  ['disregard', 'that'],
  ['ignore', 'that'],
  ['ignore', 'me'],
  ['not', 'yet'],
  ['not', 'ready'],
  ['im', 'not', 'ready'],
  ['wasnt', 'ready'],
  ['i', 'wasnt', 'ready'],
  ['my', 'bad'],
  ['my', 'fault'],
  ['my', 'mistake'],
  ['by', 'accident'],
  ['on', 'accident'],
  ['by', 'mistake'],
  ['an', 'accident'],
  ['was', 'an', 'accident'],
  ['it', 'was', 'an', 'accident'],
  ['that', 'was', 'an', 'accident'],
  ['total', 'accident'],
  ['pure', 'accident'],
  ['accidental', 'press'],
  ['accidentally', 'pressed'],
  ['accidentally', 'pressed', 'it'],
  ['accidentally', 'pressed', 'that'],
  ['accidentally', 'hit'],
  ['accidentally', 'hit', 'it'],
  ['accidentally', 'hit', 'that'],
  ['accidentally', 'tapped'],
  ['accidentally', 'tapped', 'it'],
  ['accidentally', 'tapped', 'that'],
  ['accidentally', 'buzzed'],
  ['accidentally', 'clicked'],
  ['accidentally', 'clicked', 'it'],
  ['accidentally', 'touched'],
  ['accidentally', 'touched', 'it'],
  ['accidentally', 'bumped'],
  ['accidentally', 'bumped', 'it'],
  ['accidentally', 'pushed'],
  ['accidentally', 'pushed', 'it'],
  ['accidentally', 'let', 'go'],
  ['accidentally', 'released'],
  ['accidentally', 'released', 'it'],
  ['didnt', 'mean', 'to'],
  ['i', 'didnt', 'mean', 'to'],
  ['didnt', 'mean', 'to', 'press'],
  ['didnt', 'mean', 'to', 'press', 'it'],
  ['didnt', 'mean', 'to', 'press', 'that'],
  ['didnt', 'mean', 'to', 'hit'],
  ['didnt', 'mean', 'to', 'hit', 'it'],
  ['didnt', 'mean', 'to', 'hit', 'that'],
  ['didnt', 'mean', 'to', 'tap'],
  ['didnt', 'mean', 'to', 'tap', 'it'],
  ['didnt', 'mean', 'to', 'buzz'],
  ['didnt', 'mean', 'to', 'click'],
  ['didnt', 'mean', 'to', 'let', 'go'],
  ['didnt', 'mean', 'to', 'release'],
  ['didnt', 'mean', 'to', 'release', 'it'],
  ['wrong', 'button'],
  ['the', 'wrong', 'button'],
  ['hit', 'the', 'wrong', 'button'],
  ['pressed', 'the', 'wrong', 'button'],
  ['tapped', 'the', 'wrong', 'button'],
  ['pushed', 'the', 'wrong', 'button'],
  ['clicked', 'the', 'wrong', 'button'],
  ['hit', 'it'],
  ['hit', 'that'],
  ['pressed', 'it'],
  ['pressed', 'that'],
  ['tapped', 'it'],
  ['tapped', 'that'],
  ['bumped', 'it'],
  ['bumped', 'that'],
  ['touched', 'it'],
  ['touched', 'that'],
  ['clicked', 'it'],
  ['clicked', 'that'],
  ['pushed', 'it'],
  ['pushed', 'that'],
  ['hit', 'the', 'button'],
  ['pressed', 'the', 'button'],
  ['tapped', 'the', 'button'],
  ['bumped', 'the', 'button'],
  ['let', 'go'],
  ['i', 'let', 'go'],
  ['let', 'go', 'too', 'early'],
  ['let', 'go', 'too', 'soon'],
  ['released', 'too', 'early'],
  ['released', 'too', 'soon'],
  ['finger', 'slipped'],
  ['my', 'finger', 'slipped'],
  ['thumb', 'slipped'],
  ['my', 'thumb', 'slipped'],
  ['hand', 'slipped'],
  ['my', 'hand', 'slipped'],
  ['slipped', 'off'],
  ['missed', 'the', 'button'],
  ['too', 'early'],
  ['too', 'soon'],
  ['too', 'fast'],
  ['too', 'quick'],
  ['didnt', 'work'],
  ['it', 'didnt', 'work'],
  ['not', 'working'],
  ['its', 'not', 'working'],
  ['didnt', 'hear'],
  ['didnt', 'hear', 'me'],
  ['did', 'it', 'hear', 'me'],
  ['did', 'that', 'work'],
  ['did', 'it', 'work'],
  ['did', 'that', 'go', 'through'],
  ['is', 'it', 'working'],
  ['is', 'this', 'on'],
  ['is', 'this', 'working'],
  ['is', 'my', 'mic', 'on'],
  ['mic', 'check'],
  ['testing', 'testing'],
  ['test', 'test'],
  ['check', 'check'],
  ['hello', 'hello'],
  ['can', 'you', 'hear', 'me'],
  ['are', 'you', 'listening'],
  ['what', 'happened'],
  ['oh', 'no'],
  ['oh', 'god'],
  ['oh', 'man'],
  ['oh', 'boy'],
  ['oh', 'shoot'],
  ['oh', 'dang'],
  ['oh', 'darn'],
  ['oh', 'damn'],
  ['oh', 'crap'],
  ['oh', 'shit'],
  ['oh', 'fuck'],
  ['oh', 'my'],
  ['oh', 'my', 'god'],
  ['oh', 'my', 'gosh'],
  ['oh', 'dear'],
  ['ah', 'no'],
  ['ah', 'man'],
  ['uh', 'oh'],
  ['uh', 'no'],
  ['so', 'sorry'],
  ['im', 'sorry'],
  ['excuse', 'me'],
  ['pardon', 'me'],
  ['sorry', 'about', 'that'],
  ['no', 'no'],
  ['no', 'no', 'no'],
  ['i', 'dont', 'know'],
  ['dont', 'know'],
  ['i', 'do', 'not', 'know'],
  ['do', 'not', 'know'],
  ['i', 'dunno'],
  ['no', 'idea'],
  ['i', 'have', 'no', 'idea'],
  ['have', 'no', 'idea'],
  ['got', 'no', 'idea'],
  ['no', 'clue'],
  ['i', 'have', 'no', 'clue'],
  ['have', 'no', 'clue'],
  ['not', 'sure'],
  ['im', 'not', 'sure'],
  ['i', 'am', 'not', 'sure'],
  ['im', 'unsure'],
  ['i', 'dont', 'even', 'know'],
  ['i', 'really', 'dont', 'know'],
].sort((a, b) => b.length - a.length)

function speechTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t !== '')
}

const consonantsOf = (s: string) => s.replace(/[aeiouy]+/g, '')

function vowelSafeFuzzyWord(heard: string, target: string): boolean {
  if (heard === target) return true
  const ch = collapseTriple(heard)
  if (ch === target) return true
  const sh = squeeze(heard)
  const st = squeeze(target)
  if (sh === st) return true
  if (ch.length >= 4 && target.length >= 4 && phoneticClose(ch, target)) return true
  if (ch.length < 3 || !sameStart(ch, target)) return false
  const hc = consonantsOf(ch)
  const tc = consonantsOf(target)
  if (
    (!/[aeiouy]$/.test(target) || /[aeiouy]$/.test(ch)) &&
    (hc === tc || (hc.length <= tc.length && squeeze(hc) === squeeze(tc))) &&
    edits(sh, st) <= 2
  ) {
    return true
  }
  return false
}

function fuzzyFalseStartWord(heard: string, target: string): boolean {
  if (vowelSafeFuzzyWord(heard, target)) return true
  const ch = collapseTriple(heard)
  if (target.length < 6 || ch.length < 4 || !sameStart(ch, target)) return false
  const limit = target.length >= 8 ? 2 : 1
  return edits(ch, target) <= limit
}

function phraseTokenMatches(heard: string, target: string): boolean {
  if (heard === target) return true
  const ch = collapseTriple(heard)
  if (ch === target) return true
  if (target.length <= 3) return squeeze(heard) === squeeze(target) && (target.length >= 2 || heard.length <= 2)
  if (PHRASE_FUZZY_WORDS.has(target)) {
    if (vowelSafeFuzzyWord(heard, target)) return true
    if (target.length >= 4 && ch.length >= 3 && sameStart(ch, target) && edits(ch, target) <= (target.length >= 8 ? 2 : 1)) return true
  }
  return false
}

function isStandaloneFalseStart(token: string): boolean {
  if (STANDALONE_FILLERS.has(token)) return true
  const ch = collapseTriple(token)
  if (STANDALONE_FILLERS.has(ch)) return true
  if (VOCAL_FILLER_RE.test(token)) return true
  const sh = squeeze(token)
  if (STANDALONE_FILLERS.has(sh) && sh.length >= 2 && !(sh === 'shot' && ch === 'shot')) return true
  if (VOWEL_ONLY_FUZZY_WORDS.some((w) => vowelSafeFuzzyWord(token, w))) return true
  return FUZZY_FALSE_START_WORDS.some((w) => fuzzyFalseStartWord(token, w))
}

export function retryableReason(transcript: string): RetryReason | null {
  const tokens = speechTokens(transcript)
  if (tokens.length === 0) return 'empty'
  const n = tokens.length
  const reach = new Uint8Array(n + 1)
  reach[n] = 1
  for (let i = n - 1; i >= 0; i--) {
    if (reach[i + 1] && isStandaloneFalseStart(tokens[i])) {
      reach[i] = 1
      continue
    }
    for (const phrase of FALSE_START_PHRASES) {
      const end = i + phrase.length
      if (end > n || !reach[end]) continue
      let ok = true
      for (let j = 0; j < phrase.length; j++) {
        if (!phraseTokenMatches(tokens[i + j], phrase[j])) {
          ok = false
          break
        }
      }
      if (ok) {
        reach[i] = 1
        break
      }
    }
  }
  return reach[0] ? 'false-start' : null
}
