// A deterministic pen-and-wash panorama for the daily edition.
import { writeFileSync } from 'node:fs'
let seed = 55
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const f = (n) => n.toFixed(1)
let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200" preserveAspectRatio="none">
<defs>
<linearGradient id="fade"><stop stop-color="#f2f5ec"/><stop offset="0.23" stop-color="#f2f5ec" stop-opacity=".86"/><stop offset=".55" stop-color="#f2f5ec" stop-opacity="0"/></linearGradient>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#edf3ea"/><stop offset=".57" stop-color="#fbf4db"/><stop offset="1" stop-color="#d2e0d0"/></linearGradient>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".57" numOctaves="3" stitchTiles="stitch"/></filter>
<linearGradient id="mist" x2="0" y2="1"><stop stop-color="white" stop-opacity="0"/><stop offset=".8" stop-color="#eff4e6" stop-opacity=".7"/></linearGradient>
</defs><rect width="600" height="200" fill="url(#sky)"/>
<circle cx="411" cy="65" r="33" fill="#edaa68"/>`
for (let i = 0; i < 54; i++) {
  const x = rnd() * 620,
    y = 22 + rnd() * 70
  svg +=
    '<path d="M' +
    f(x) +
    ' ' +
    f(y) +
    'h' +
    f(10 + rnd() * 85) +
    '" stroke="#fffce6" opacity=".45" stroke-width="' +
    f(rnd() * 1.8) +
    '"/>'
}
function pine(x, y, h) {
  const w = h * (0.12 + rnd() * 0.12)
  let d = 'M' + f(x) + ' ' + f(y - h)
  for (const side of [-1, 1]) {
    for (let n = 1; n <= 9; n++) {
      const t = n / 9,
        yy = y - h + t * h * 0.89,
        xx = x + side * w * (0.7 + rnd() * 0.35) * t
      d += 'L' + f(xx) + ' ' + f(yy) + 'l' + f((x - xx) * 0.48) + ' ' + f(-h * 0.045)
    }
    d += 'L' + f(x) + ' ' + f(y) + 'V' + f(y - h)
  }
  return d
}
function mountains(heights, col, rough, trees, mist = true) {
  const ys = []
  const interpolate = (a, b) => {
    if (b <= a + 1) return
    const k = (a + b) >> 1
    ys[k] = (ys[a] + ys[b]) / 2 + (rnd() - 0.5) * Math.pow(b - a, 0.72) * rough
    interpolate(a, k)
    interpolate(k, b)
  }
  const step = 600 / (heights.length - 1)
  heights.forEach((y, i) => {
    ys[Math.round(i * step)] = y
    if (i) interpolate(Math.round((i - 1) * step), Math.round(i * step))
  })
  const d = 'M0 210L' + ys.map((y, x) => x + ' ' + f(y)).join(' ') + 'V210Z'
  svg += '<path d="' + d + '" fill="' + col + '"/>'
  if (trees) {
    let p = ''
    for (let i = 0; i < 270; i++) {
      const x = Math.floor(rnd() * 600)
      p += pine(x, ys[x] + 3, (0.16 + rnd() ** 3) * trees)
    }
    svg += '<path d="' + p + '" fill="' + col + '"/>'
  }
  if (mist) svg += '<path d="' + d + '" fill="url(#mist)"/>'
}
mountains([134, 133, 121, 112, 91, 107, 85, 106, 81, 97, 81, 52, 64], '#ccd9cc', 1.25, 0)
mountains([150, 121, 121, 106, 122, 94, 108, 90, 119, 108, 77, 94, 68], '#a6bfaf', 0.9, 0)
mountains([165, 157, 138, 123, 113, 120, 131, 139, 119, 126, 102, 85, 75], '#789e8d', 0.73, 7)
mountains([159, 160, 145, 143, 137, 130, 144, 159, 152, 137, 131, 101, 100], '#578574', 0.48, 10)
svg += '<path d="M0 153H424L600 181V200H0Z" fill="#d4e2d7"/>'
for (let i = 0; i < 125; i++)
  svg +=
    '<path d="M' +
    f(245 + rnd() * 240) +
    ' ' +
    f(154 + rnd() * 42) +
    'h' +
    f(rnd() * 55) +
    '" stroke="#ffffea" opacity=".7" stroke-width=".9"/>'
mountains([140, 146, 148, 156, 149, 157, 167, 193, 201, 171, 150, 137, 119], '#467664', 0.36, 14, false)
mountains([176, 178, 175, 169, 176, 188, 199, 210, 207, 195, 172, 154, 147], '#245441', 0.4, 25, false)
for (const [x, h] of [
  [563, 90],
  [548, 70],
  [508, 58],
  [597, 104],
  [487, 47],
  [473, 40],
  [532, 65],
  [578, 74],
  [273, 26],
  [301, 20],
])
  svg += '<path d="' + pine(x, 202, h) + '" fill="#194936"/>'
svg +=
  '<rect width="100%" height="100%" opacity=".32" filter="url(#grain)" style="mix-blend-mode:multiply"/>'
for (const [x, y, s] of [
  [299, 57, 1],
  [320, 44, 1.26],
  [349, 50, 0.79],
  [281, 69, 0.68],
  [333, 63, 0.65],
])
  svg +=
    '<path transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    s +
    ')" d="M-7 -2Q-3 -2 0 2Q2 -3 7 -4Q2 -1 0 4Q-3 0 -7 -2" fill="#335448"/>'
writeFileSync('public/ridge.svg', svg + '<rect width="100%" height="100%" fill="url(#fade)"/></svg>')
