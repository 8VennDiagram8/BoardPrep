import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

const source = 'public/images/studdi favicon.jpg'
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 }

await mkdir('public/icons', { recursive: true })

function roundedMask(size, radius) {
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="white"/>` +
      `</svg>`,
  )
}

for (const size of [192, 512]) {
  const radius = Math.round(size * 0.22)
  await sharp(source)
    .resize(size, size, { fit: 'cover', background: WHITE })
    .composite([{ input: roundedMask(size, radius), blend: 'dest-in' }])
    .png()
    .toFile(`public/icons/icon-${size}.png`)
}

// Maskable version with a safe zone: full-bleed white square (the OS applies its own mask).
await sharp(source)
  .resize(410, 410, { fit: 'contain', background: WHITE })
  .extend({ top: 51, bottom: 51, left: 51, right: 51, background: WHITE })
  .png()
  .toFile('public/icons/icon-maskable-512.png')

await sharp(source)
  .resize(180, 180, { fit: 'cover', background: WHITE })
  .composite([{ input: roundedMask(180, Math.round(180 * 0.22)), blend: 'dest-in' }])
  .png()
  .toFile('public/icons/apple-touch-icon.png')

console.log('Generated PWA icons in public/icons')
