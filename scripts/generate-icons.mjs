import sharp from 'sharp'
import { mkdir, readFile } from 'node:fs/promises'

// Source has the purple Studdi mark on white.
const sourcePath = 'public/images/studdi favicon.png'
const sourceData = (await readFile(sourcePath)).toString('base64')
await mkdir('public/icons', { recursive: true })

function squircleSvg(size) {
  const pad = Math.round(size * 0.07)
  const tile = size - pad * 2
  const radius = Math.round(tile * 0.26)
  const blur = Math.max(2, Math.round(size * 0.035))
  const dy = Math.max(1, Math.round(size * 0.015))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <filter id="shadow" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="#6366f1" flood-opacity="0.22"/>
      </filter>
      <clipPath id="tile">
        <rect x="${pad}" y="${pad}" width="${tile}" height="${tile}" rx="${radius}" ry="${radius}"/>
      </clipPath>
    </defs>
    <rect x="${pad}" y="${pad}" width="${tile}" height="${tile}" rx="${radius}" ry="${radius}"
      fill="#ffffff" filter="url(#shadow)"/>
    <g clip-path="url(#tile)">
      <rect x="${pad}" y="${pad}" width="${tile}" height="${tile}" fill="#ffffff"/>
      <image href="data:image/png;base64,${sourceData}"
        x="${pad}" y="${pad}" width="${tile}" height="${tile}" preserveAspectRatio="xMidYMid meet"/>
    </g>
  </svg>`
}

for (const [size, file] of [
  [192, 'public/icons/icon-192.png'],
  [512, 'public/icons/icon-512.png'],
  [180, 'public/icons/apple-touch-icon.png'],
]) {
  await sharp(Buffer.from(squircleSvg(size))).png().toFile(file)
}

console.log('Generated PWA icons in public/icons')
