import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

// Source has a white background; keep icons full-bleed white so installed-app
// splash screens never draw an outline around a transparent/rounded icon edge.
const source = 'public/images/studdi favicon.jpg'
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 }

await mkdir('public/icons', { recursive: true })

for (const size of [192, 512]) {
  const inner = Math.round(size * 0.78)
  const pad = Math.round((size - inner) / 2)
  await sharp(source)
    .resize(inner, inner, { fit: 'contain', background: WHITE })
    .extend({ top: pad, bottom: size - inner - pad, left: pad, right: size - inner - pad, background: WHITE })
    .flatten({ background: WHITE })
    .png()
    .toFile(`public/icons/icon-${size}.png`)
}

// Maskable version with a safe zone: full-bleed white square (the OS applies its own mask).
await sharp(source)
  .resize(410, 410, { fit: 'contain', background: WHITE })
  .extend({ top: 51, bottom: 51, left: 51, right: 51, background: WHITE })
  .flatten({ background: WHITE })
  .png()
  .toFile('public/icons/icon-maskable-512.png')

await sharp(source)
  .resize(180, 180, { fit: 'cover', background: WHITE })
  .flatten({ background: WHITE })
  .png()
  .toFile('public/icons/apple-touch-icon.png')

console.log('Generated PWA icons in public/icons')
