const FILE = /^\/([a-z0-9][a-z0-9-]*)\/((?:wav|png|thumb)\/[a-z0-9][a-z0-9.-]*\.(wav|png)|sheet-\d+\.(png)|(?:take|scorecard|recipes|rules|tune)\.(json))$/
const TYPES: Record<string, string> = { wav: 'audio/wav', png: 'image/png', json: 'application/json' }

export function takeFile(url: string): { take: string; path: string; type: string } | null {
  const m = url.split('?')[0].match(FILE)
  if (!m || m[2].includes('..')) return null
  return { take: m[1], path: m[2], type: TYPES[m[3] ?? m[4] ?? m[5]] }
}
