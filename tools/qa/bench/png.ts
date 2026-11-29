import { crc32, deflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

export function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  if (rgb.length !== width * height * 3) throw new Error(`${width}x${height} needs ${width * height * 3} bytes, got ${rgb.length}`)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc(height * (width * 3 + 1))
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

export function chunksOf(png: Buffer): { type: string; data: Buffer; crc: number }[] {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG')
  const out = []
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at)
    out.push({ type: png.toString('ascii', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + size), crc: png.readUInt32BE(at + 8 + size) })
    at += 12 + size
  }
  return out
}

export type Rgb = readonly [number, number, number]
export type Canvas = { w: number; h: number; rgb: Uint8Array }

export function canvas(w: number, h: number, [r, g, b]: Rgb): Canvas {
  const rgb = new Uint8Array(w * h * 3)
  for (let i = 0; i < rgb.length; i += 3) { rgb[i] = r; rgb[i + 1] = g; rgb[i + 2] = b }
  return { w, h, rgb }
}

export function rect(c: Canvas, x: number, y: number, w: number, h: number, [r, g, b]: Rgb, alpha = 1): void {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y))
  const x1 = Math.min(c.w, Math.round(x + w)), y1 = Math.min(c.h, Math.round(y + h))
  for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
    const i = (py * c.w + px) * 3
    if (alpha >= 1) { c.rgb[i] = r; c.rgb[i + 1] = g; c.rgb[i + 2] = b }
    else {
      c.rgb[i] += (r - c.rgb[i]) * alpha
      c.rgb[i + 1] += (g - c.rgb[i + 1]) * alpha
      c.rgb[i + 2] += (b - c.rgb[i + 2]) * alpha
    }
  }
}

export function blit(to: Canvas, from: Canvas, x: number, y: number): void {
  for (let row = 0; row < from.h && y + row < to.h; row++) {
    const width = Math.min(from.w, to.w - x)
    to.rgb.set(from.rgb.subarray(row * from.w * 3, (row * from.w + width) * 3), ((y + row) * to.w + x) * 3)
  }
}

const FONT = Buffer.from(
  '000000000000005F00000007000700147F147F14242A7F2A12231308646236495620500008070300001C2241000041221C002A1C7F1C2A08083E08080080703000080808080800006060002010080402' +
  '3E5149453E00427F400072494949462141494D331814127F1027454545393C4A49493141211109073649494936464949291E000014000000403400000008142241141414141400412214080201590906' +
  '3E415D594E7C1211127C7F494949363E414141227F4141413E7F494949417F090909013E414151737F0808087F00417F41002040413F017F081422417F404040407F021C027F7F0408107F3E4141413E' +
  '7F090909063E4151215E7F09192946264949493203017F01033F4040403F1F2040201F3F4038403F631408146303047804036159494D43007F4141410204081020004141417F04020102044040404040' +
  '000307080020545478407F284444383844444428384444287F385454541800087E090218A4A49C787F0804047800447D40002040403D007F1028440000417F40007C047804787C080404783844444438' +
  'FC1824241818242418FC7C08040408485454542404043F44243C4040207C1C2040201C3C4030403C44281028444C9090907C4464544C440008364100000077000000413608000201020402',
  'hex',
)

export const GLYPH = { w: 6, h: 9 }

export function text(c: Canvas, x: number, y: number, s: string, color: Rgb, scale = 2): number {
  let at = Math.round(x)
  for (const ch of s) {
    const code = ch.charCodeAt(0)
    const glyph = code >= 32 && code < 127 ? code - 32 : 31
    for (let col = 0; col < 5; col++) {
      const bits = FONT[glyph * 5 + col]
      for (let row = 0; row < 8; row++) if (bits & (1 << row)) rect(c, at + col * scale, y + row * scale, scale, scale, color)
    }
    at += GLYPH.w * scale
  }
  return at - Math.round(x)
}

export const textWidth = (s: string, scale = 2) => s.length * GLYPH.w * scale
export const png = (c: Canvas) => encodePng(c.w, c.h, c.rgb)
