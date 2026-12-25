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
