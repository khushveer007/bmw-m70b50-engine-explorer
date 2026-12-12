import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const width = 1280
const height = 720
const fps = 24
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const sample = process.argv.includes('--sample')
const sampleDirectory = resolve('qa', 'recording-samples')
const destination = resolve('qa', 'M70B50.mp4')
const startView = [0.85, 0.57, 1.14]
const startTarget = [0, 87, 22]
const startDistance = 2050

const shots = [
  {
    mode: 'assembled', frames: 66, title: 'BMW M70B50', caption: 'E32 750i  /  5.0 L V12',
    from: startView, to: [1.14, 0.64, 0.78], target: startTarget, distance: [startDistance, 1990],
  },
  {
    mode: 'crank', frames: 58, title: 'Crankshaft and pistons', caption: 'SIX SHARED CRANKPINS  /  SLOW MOTION',
    from: [1.08, 0.61, 0.78], to: [0.71, 0.56, 1.12], target: [0, 30, 0], distance: [1400, 1490],
    angles: [[0, 18], [1, 738]],
  },
  {
    mode: 'valves', frames: 54, title: 'Single overhead camshafts', caption: '24 VALVES  /  2:1 CRANK-TO-CAM RATIO',
    from: [0.83, 0.72, 1.11], to: [1.09, 0.44, 0.82], target: [0, 183, 27], distance: [1600, 1480],
    angles: [[0, 322], [1, 1042]],
  },
  {
    mode: 'combustion', frames: 62, title: 'Cylinder 01', caption: 'FOUR-STROKE CYCLE  /  ILLUSTRATIVE GAS FLOW',
    from: [0.53, 0.14, 1.08], to: [0.31, 0.24, 1.13], target: [-29, 197, 224], distance: [1085, 1145],
    angles: [[0, 344], [0.30, 520], [0.53, 666], [0.69, 719], [0.80, 753], [1, 1064]],
  },
  {
    mode: 'exploded', frames: 60, title: 'Exploded assembly', caption: 'PROCEDURAL GEOMETRY  /  ASSEMBLED DATUMS',
    from: [1.03, 0.78, 0.76], to: startView, target: startTarget, distance: [2590, startDistance],
    explosion: [[0, 0.64], [0.32, 0.82], [0.66, 0.46], [1, 0]],
  },
]

const interpolate = (start, end, t) => start + (end - start) * t
const ease = t => t * t * (3 - 2 * t)
const track = (points, fraction, eased = false) => {
  if (!points) return 0
  for (let index = 1; index < points.length; index++) {
    const [start, a] = points[index - 1]
    const [stop, b] = points[index]
    if (fraction > stop) continue
    const local = (fraction - start) / (stop - start)
    return interpolate(a, b, eased ? ease(local) : local)
  }
  return points.at(-1)[1]
}

function framePose(shot, index, frame) {
  const fraction = index / (shot.frames - 1)
  const progress = ease(fraction)
  const explode = track(shot.explosion, fraction, true)
  const target = shot.target.map((v, i) => i === 1 ? v - explode * 25 : v)
  return {
    mode: shot.mode,
    target,
    view: shot.from.map((v, i) => interpolate(v, shot.to[i], progress)),
    distance: interpolate(...shot.distance, progress) + explode * 280,
    angle: track(shot.angles, fraction),
    explode,
    opacity: Math.min(1, Math.max(0, index / 9), Math.max(0, (shot.frames - 1 - index) / 9)),
    progress: shot.mode === 'exploded' ? progress : 0,
    time: 1000 * frame / fps,
    force: true,
  }
}

function encode(frames, target) {
  execFileSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', join(frames, '%04d.jpg'),
    '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-f', 'mp4', target,
  ], { stdio: 'inherit' })
}

await mkdir('qa', { recursive: true })
if (sample) await mkdir(sampleDirectory, { recursive: true })
let frames
let outputDirectory
let server
let browser
try {
  if (!sample) {
    execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' })
    outputDirectory = await mkdtemp(join(dirname(destination), '.recording-'))
  }
  frames = await mkdtemp(join(tmpdir(), 'm70-record-'))
  server = await createServer({
    server: { port: 5194, host: '127.0.0.1', hmr: false, watch: null, strictPort: true },
    logLevel: 'error',
  })
  await server.listen()
  browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--use-angle=swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  let pageError
  page.on('pageerror', error => { pageError = error; console.error(error) })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.lab, null, { timeout: 90000 })
  await page.evaluate(() => {
    lab.suspend(true)
    const { e } = lab
    e.autoOrbit = false
    e.gridVisible = false
    e.onDraw = () => {}
    document.body.append(e.canvas)
    document.querySelector('#app').style.display = 'none'
    Object.assign(document.body.style, {
      margin: '0',
      overflow: 'hidden',
      background: 'radial-gradient(ellipse 73% 90% at 54% 45%, #34383b 0%, #24272b 53%, #111316 100%)',
    })
    Object.assign(e.canvas.style, {
      display: 'block', position: 'fixed', zIndex: '1', inset: '0', width: '100vw',
      height: '100vh', margin: '0', outline: 'none',
    })
    const strap = document.createElement('div')
    strap.id = 'recording-title'
    strap.setAttribute('style', 'position:fixed;z-index:2;bottom:48px;left:53px;transform-origin:bottom left;')
    strap.innerHTML = '<div style="width:32px;height:1px;background:#d9a04c;margin-bottom:11px"></div>'
      + '<div id="recording-heading" style="font:580 25px Inter,Arial,sans-serif;letter-spacing:-.55px;color:#f1f1ed"></div>'
      + '<div id="recording-caption" style="font:500 10px IBM Plex Mono,monospace;letter-spacing:1.15px;color:#b8b8b3;margin-top:7px"></div>'
    document.body.append(strap)
    e.resize()
    e.rig.camera.clearViewOffset()
    e.rig.camera.updateProjectionMatrix()
    e.film.cinematic = true
  })
  let frame = 0
  const begin = performance.now()
  for (const shot of shots) {
    await page.evaluate(({ mode, title, caption }) => {
      lab.setMode(mode, true)
      document.getElementById('recording-heading').textContent = title
      document.getElementById('recording-caption').textContent = caption
    }, shot)
    await page.evaluate(() => document.fonts.ready)
    const framesInShot = sample
      ? [0, Math.round((shot.frames - 1) * (shot.mode === 'combustion' ? 0.75 : 0.5)), shot.frames - 1]
      : Array.from({ length: shot.frames }, (_, index) => index)
    for (const i of framesInShot) {
      const pose = framePose(shot, i, frame)
      await page.evaluate(({ mode, target, view, distance, angle, explode, opacity, time, progress, force }) => {
        const { e } = lab
        const { camera, orbit } = e.rig
        if (mode === 'exploded') {
          e.explode = explode
          if (progress > 0.995) e.setMode('assembled', true)
        }
        e.rig.cancel()
        orbit.target.set(...target)
        camera.position.set(...view).setLength(distance).add(orbit.target)
        orbit.update()
        document.getElementById('recording-title').style.opacity = String(opacity)
        e.draw(lab.simulate(angle, mode === 'assembled' || mode === 'exploded' ? 0 : 700), time, false, force)
      }, pose)
      const path = sample ? join(sampleDirectory, shot.mode + '-' + i + '.jpg')
        : join(frames, String(frame).padStart(4, '0') + '.jpg')
      await page.screenshot({ path, quality: 98, timeout: 90000 })
      if (pageError) throw pageError
      frame++
    }
    console.log(`${shot.mode} rendered at ${((performance.now() - begin) / 1000).toFixed(1)} s`)
  }
  if (!sample) {
    const encoded = join(outputDirectory, 'M70B50.mp4')
    encode(frames, encoded)
    await rename(encoded, destination)
    console.log(`Wrote ${frame} frames to ${destination}`)
  }
} finally {
  await browser?.close()
  await server?.close()
  if (frames) await rm(frames, { recursive: true, force: true })
  if (outputDirectory) await rm(outputDirectory, { recursive: true, force: true })
}
