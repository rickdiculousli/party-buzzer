export const file = (take: string, path: string) => `./__bench/file/${take}/${path}`

let ctx: AudioContext | null = null
let source: AudioBufferSourceNode | null = null
let turn = 0
const buffers = new Map<string, Promise<AudioBuffer>>()

export const warm = () => ctx !== null

export function buffer(url: string): Promise<AudioBuffer> {
  let b = buffers.get(url)
  if (!b) {
    b = fetch(url).then((r) => r.arrayBuffer()).then((bytes) => ctx!.decodeAudioData(bytes))
    b.catch(() => buffers.delete(url))
    buffers.set(url, b)
  }
  return b
}

export function stop(): void {
  turn++
  try {
    source?.stop()
  } catch {}
  source = null
}

export function sound(url: string, done: () => void): void {
  ctx ??= new AudioContext()
  void ctx.resume()
  stop()
  const mine = turn
  void buffer(url).then((buf) => {
    if (mine !== turn) return
    const node = ctx!.createBufferSource()
    node.buffer = buf
    node.connect(ctx!.destination)
    node.onended = () => { if (mine === turn) done() }
    node.start()
    source = node
  }).catch(done)
}
