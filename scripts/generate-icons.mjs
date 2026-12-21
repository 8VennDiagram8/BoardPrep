import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

const source = 'public/images/studdi favicon.png'
await mkdir('public/icons', { recursive: true })

for (const size of [192, 512]) {
  await sharp(source)
    .resize(size, size, { fit: 'contain', background: { r: 15, g: 23, b: 42, alpha: 1 } })
    .png()
    .toFile(`public/icons/icon-${size}.png`)
}

// Maskable version with a safe zone: logo scaled down inside a solid background.
await sharp(source)
  .resize(410, 410, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .extend({ top: 51, bottom: 51, left: 51, right: 51, background: { r: 15, g: 23, b: 42, alpha: 1 } })
  .png()
  .toFile('public/icons/icon-maskable-512.png')

await sharp(source)
  .resize(180, 180, { fit: 'contain', background: { r: 15, g: 23, b: 42, alpha: 1 } })
  .png()
  .toFile('public/icons/apple-touch-icon.png')

console.log('Generated PWA icons in public/icons')
