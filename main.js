const OPTIONS = {
  shape: ['Triangle effilé', 'Trait', 'Cercle', 'Quart d’arc', 'Bande'],
  grid: ['Colonnes', 'Grille', 'Quinconce', 'Concentrique'],
  field: ['Ondes', 'Bruit', 'Radial'],
  effect: ['Décalage', 'Longueur', 'Épaisseur', 'Rotation', 'Disparition'],
}
const LABELS = { shape: 'Forme', grid: 'Trame', field: 'Champ', effect: 'Effet', palette: 'Palette' }
const RANGES = { density: 'Densité', amount: 'Force du champ', gradient: 'Dégradé', grain: 'Grain', dither: 'Tramage', glitch: 'Parasites', speed: 'Vitesse' }

// Each palette: background, then the two colours the gradient travels through.
const PALETTES = {
  'Bleu et rose': ['#00008f', '#5a4be0', '#ffb3ad'],
  'Prune': ['#2a0a35', '#9a5470', '#bccbd6'],
  'Rouge sur rouge': ['#4a0000', '#a30000', '#ff2a12'],
  'Noir et blanc': ['#050505', '#6b6b6b', '#ffffff'],
  'Papier': ['#f1ece2', '#e8b52c', '#12262f'],
}

const VERTEX = `#version 300 es
in vec2 pos;
void main() { gl_Position = vec4(pos, 0., 1.); }`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 res;
uniform float px, time, seed, density, amount, gradient, grain, dither, glitch;
uniform float sound, history[128];
uniform int shape, grid, field, effect;
uniform vec3 bg, mid, top;
out vec4 color;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float bayer8(vec2 a) { return bayer2(.25 * a) * .0625 + bayer2(.5 * a) * .25 + bayer2(a); }

// Sound level heard at this distance: older sound sits further from the centre.
float echo(float dist) {
  float at = clamp(dist * 110., 0., 126.);
  int i = int(at);
  return mix(history[i], history[i + 1], fract(at));
}

float restField(vec2 p, vec2 centre) {
  if (field == 0) return .5 + .5 * sin(p.x * 5.5 + seed + time * .5 + 1.4 * sin(p.y * 5. + seed * 2. - time * .3));
  if (field == 1) return smoothstep(.15, .85, noise(p * 3.2 + seed * 7. + time * .15));
  return .5 + .5 * cos(length(p - centre) * 13. - time * .8 + seed);
}

float fieldAt(vec2 p, vec2 centre) {
  float f = restField(p, centre);
  if (sound == 0.) return f;
  float dist = field == 0 ? abs(p.x - centre.x + .06 * sin(p.y * 5. + seed)) : length(p - centre);
  return mix(f, mix(f * .35, 1., echo(dist)), sound);
}

vec3 ramp(float t) {
  return t < .5 ? mix(top, mid, t * 2.) : mix(mid, bg, t * 2. - 1.);
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / px;
  vec2 dot2 = floor(frag / 2.);
  // Dithering samples the image on coarse pixels, which gives the visible steps.
  vec2 at = mix(frag, (dot2 + .5) * 2., smoothstep(0., .2, dither));
  vec2 size = res / px;
  vec2 p = at / size.y;
  vec2 centre = vec2(size.x / size.y, 1.) * .5;

  // The slider widens the disturbed zones as well as the shift, so it builds up gradually.
  float row = floor(p.y * 110.);
  float zone = noise(vec2(row * .07, seed + time * .25));
  float burst = smoothstep(1. - glitch * .8, 1.3 - glitch * .8, zone);
  p.x += burst * (noise(vec2(row * 7.3, seed + time * .4)) - .5) * (.1 + glitch * .4);

  float w = 1. / density;
  vec2 cell, l, mid2;
  float aspect;
  if (grid == 3) {
    aspect = 2.;
    vec2 c = p - centre;
    float r = length(c) / (w * aspect);
    float ring = floor(r);
    float count = max(6., floor(6.2832 * (ring + .5) * aspect));
    float turn = atan(c.y, c.x) / 6.2832 + .5;
    if (effect == 0) turn += amount * .4 * fieldAt(centre + vec2(ring * w * 2., 0.), centre);
    float a = fract(turn) * count;
    cell = vec2(floor(a), ring);
    l = vec2(fract(a), fract(r)) - .5;
    float angle = ((cell.x + .5) / count - .5) * 6.2832;
    mid2 = centre + vec2(cos(angle), sin(angle)) * (ring + .5) * w * aspect;
  } else {
    aspect = grid == 0 && effect != 3 ? 6. : 1.;
    // Counted from the centre, so a density driven by sound zooms instead of sliding.
    vec2 c = (p - centre) / w;
    float col = floor(c.x);
    float y = c.y / aspect;
    if (grid == 2) y += .5 * mod(col, 2.);
    // Evaluated along the column, so neighbouring cells stretch and squeeze.
    if (effect == 0) y += amount * (aspect > 1. ? 1.2 : 3.) * fieldAt(vec2(centre.x + (col + .5) * w, p.y * .6), centre);
    cell = vec2(col, floor(y));
    l = vec2(fract(c.x), fract(y)) - .5;
    mid2 = centre + vec2(col + .5, (cell.y + .5) * aspect) * w;
  }

  float f = mix(1., fieldAt(mid2, centre), amount);
  float visible = 1.;
  if (effect == 1) l.y /= mix(.12, 1., f);
  if (effect == 2) l.x /= mix(.12, 1., f);
  if (effect == 3) {
    float a = f * 3.1416;
    vec2 v = vec2(l.x, l.y * aspect) * 1.25;
    v = mat2(cos(a), sin(a), -sin(a), cos(a)) * v;
    l = vec2(v.x, v.y / aspect);
  }
  if (effect == 4) visible = step(hash(cell + seed) * .7 + .1, f);

  float t = l.y + .5;
  vec2 v = vec2(l.x, l.y * aspect);
  float d;
  if (shape == 0) d = abs(l.x) - .36 * (1. - t);
  else if (shape == 1) d = abs(l.x) - .2;
  else if (shape == 2) {
    v.y -= clamp(v.y, -(aspect - 1.) * .5, (aspect - 1.) * .5);
    d = length(v) - .42;
  } else if (shape == 3) {
    vec2 q = l;
    if (hash(cell + seed + 3.) > .5) q.x = -q.x;
    d = abs(length(q + .5) - .5) - .17;
  } else d = abs(l.x) - .5;
  d = max(d, max(abs(l.x) - .5, (abs(l.y) - .5) * aspect));

  float dust = hash(floor(frag) + floor(seed * 50.)) - .5;
  float patchy = .35 + noise(p * 5. + seed);
  float g = clamp(t + dust * grain * .75 * patchy, 0., 1.);
  float edge = 1. / (w * size.y * px);
  // Fades outside the edge only: a centred fade draws a seam between touching cells.
  float mask = (1. - smoothstep(0., 2. * edge, d)) * visible;

  vec3 flat3 = shape == 4 && mod(cell.x + cell.y, 2.) > .5 ? mid : top;
  vec3 ink = mix(flat3, ramp(g), gradient);
  vec3 smoothInk = mix(bg, ink, mask);

  // Coverage towards the light colour, thresholded on the Bayer grid.
  float cover = mask * mix(shape == 4 && mod(cell.x + cell.y, 2.) > .5 ? .5 : 1., 1. - g, gradient);
  vec3 dots = cover > bayer8(dot2) + .01 ? top : bg;
  vec3 result = mix(smoothInk, dots, dither);
  result += dust * grain * .16 * (1. - dither);
  color = vec4(result, 1.);
}`

const BASE = {
  shape: 0, grid: 0, field: 0, effect: 0, palette: 'Bleu et rose', seed: 1.7,
  density: 26, amount: 0.7, gradient: 0.85, grain: 0.55, dither: 0, glitch: 0, speed: 1,
}

// Renders picked by Timothé, read from screenshots: the seed was not visible, so framing differs.
const PICKS = {
  'Bandes tramées': { shape: 4, grid: 1, field: 1, effect: 0, density: 6, amount: 0.56, gradient: 0.85, grain: 0, dither: 0.47 },
  'Calme psychédélique': { shape: 4, grid: 1, field: 1, effect: 1, palette: 'Noir et blanc', density: 22, amount: 0.78, gradient: 0.84, grain: 0.64 },
  'Carrés tournants': { shape: 4, grid: 1, field: 0, effect: 3, density: 24, amount: 0.54, gradient: 0.6, grain: 0.62, dither: 1 },
  'Spirale hypnotique': { shape: 3, grid: 3, field: 0, effect: 0, palette: 'Noir et blanc', density: 10, amount: 0.51, gradient: 0.59, grain: 0.97, dither: 0.26 },
  'Gélules': { shape: 2, grid: 0, field: 0, effect: 2, palette: 'Papier', density: 41, amount: 0.51, gradient: 0.58, grain: 0.66 },
  'Colonnes tramées': { shape: 1, grid: 2, field: 0, effect: 2, palette: 'Noir et blanc', density: 10, amount: 0.74, gradient: 0.64, grain: 0.5, dither: 1 },
  'Onde sonore': { shape: 1, grid: 2, field: 2, effect: 4, density: 47, amount: 0.95, gradient: 0.59, grain: 0.64 },
}

const levels = new Float32Array(128)
const rawLevels = new Float32Array(128)

// Bands in hertz. `quietest` is the smallest peak treated as sound: high bands carry less energy.
const SOURCES = {
  bass: { label: 'Basses', band: [30, 300], quietest: 0.12, color: '#ffd3cd' },
  mid: { label: 'Médiums', band: [300, 3000], quietest: 0.08, color: '#9d96ff' },
  treble: { label: 'Aigus', band: [3000, 12000], quietest: 0.04, color: '#7fe0e6' },
  volume: { label: 'Volume', band: [30, 12000], quietest: 0.06 },
  onset: { label: 'Attaques', band: [30, 12000], quietest: 0.015 },
}
const signals = { bass: 0, mid: 0, treble: 0, volume: 0, onset: 0 }
const routes = { wave: { source: 'bass', force: 1 } }
for (const key of Object.keys(RANGES)) routes[key] = { source: '', force: 0.5 }
routes.grain = { source: 'treble', force: 0.4 }
const routeBars = new Map()
let reactivity = 0.5

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const buffer = document.createElement('canvas')
const gl = buffer.getContext('webgl2', { preserveDrawingBuffer: true })
const uniforms = {}

function compile(type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
  return shader
}

function setup() {
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const pos = gl.getAttribLocation(program, 'pos')
  gl.enableVertexAttribArray(pos)
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i)
    uniforms[name] = gl.getUniformLocation(program, name)
  }
}

const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)

// Every canvas shares one WebGL context: browsers cap the number of live contexts.
function paint(canvas, state, time = 0, sound = 0) {
  const ratio = Math.min(devicePixelRatio, 2)
  const width = Math.round(canvas.clientWidth * ratio)
  const height = Math.round(canvas.clientHeight * ratio)
  if (!width || !height) return
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
  if (buffer.width !== width || buffer.height !== height) Object.assign(buffer, { width, height })
  gl.viewport(0, 0, width, height)
  gl.uniform2f(uniforms.res, width, height)
  gl.uniform1f(uniforms.px, ratio)
  gl.uniform1f(uniforms.time, time)
  gl.uniform1f(uniforms.sound, sound)
  gl.uniform1fv(uniforms['history[0]'], levels)
  for (const key of ['seed', ...Object.keys(RANGES)]) gl.uniform1f(uniforms[key], state[key])
  for (const key of Object.keys(OPTIONS)) gl.uniform1i(uniforms[key], state[key])
  PALETTES[state.palette].forEach((hex, i) => gl.uniform3f(uniforms[['bg', 'mid', 'top'][i]], ...toRgb(hex)))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  canvas.getContext('2d').drawImage(buffer, 0, 0)
}

const stage = document.querySelector('#stage')
const undo = document.querySelector('#undo')
const play = document.querySelector('#play')
const stills = []
const history = []
let state = { ...BASE }
let playing = !reducedMotion.matches
let onScreen = true
let time = 0
let last = 0
let frame = 0
let mic = null
let soundMix = 0
let pending = 0

function readSignals() {
  const { analyser, bins, previous, context, trackers } = mic
  const hertz = context.sampleRate / analyser.fftSize
  previous.set(bins)
  analyser.getByteFrequencyData(bins)
  for (const [key, { band, quietest }] of Object.entries(SOURCES)) {
    const from = Math.max(1, Math.round(band[0] / hertz))
    const to = Math.round(band[1] / hertz)
    let sum = 0
    for (let i = from; i < to; i++) sum += key === 'onset' ? Math.max(bins[i] - previous[i], 0) : bins[i]
    const raw = sum / (to - from) / 255
    const tracker = trackers[key]
    // The floor drops fast and climbs slowly, so steady room noise ends up ignored.
    tracker.floor += (raw - tracker.floor) * (raw < tracker.floor ? 0.1 : 0.002)
    const above = Math.max(raw - tracker.floor, 0)
    // Scaled to the loudest recent level so a quiet room still reacts.
    tracker.peak = Math.max(above, tracker.peak * 0.998, quietest)
    tracker.raw = raw
    tracker.target = above / tracker.peak
  }
}

function listen(delta) {
  soundMix += ((mic ? 1 : 0) - soundMix) * Math.min(delta * 3, 1)
  if (!mic && soundMix < 0.01) soundMix = 0
  if (mic) readSignals()
  const attack = Math.min(1, 0.17 * 9 ** reactivity)
  const release = 0.04 * 9 ** reactivity
  const { source } = routes.wave
  // Fixed 60 Hz steps keep the travel speed identical on every display.
  for (pending += delta * 60; pending >= 1; pending--) {
    for (const key of Object.keys(SOURCES)) {
      const target = mic?.trackers[key].target ?? 0
      signals[key] += (target - signals[key]) * (target > signals[key] ? attack : release)
    }
    levels.copyWithin(1, 0, 127)
    rawLevels.copyWithin(1, 0, 127)
    levels[0] = source ? signals[source] : 0
    rawLevels[0] = source && mic ? mic.trackers[source].raw : 0
  }
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const rangeOf = key => ({ density: [6, 60, 1], speed: [0, 3, 0.05] }[key] ?? [0, 1, 0.01])
const push = ({ source, force }) => source ? force * signals[source] * soundMix : 0

function modulated() {
  const live = { ...state }
  for (const key of Object.keys(RANGES)) {
    const [min, max] = rangeOf(key)
    live[key] = clamp(state[key] + push(routes[key]) * (max - min), min, max)
  }
  return live
}

const waveMix = () => routes.wave.source ? soundMix * routes.wave.force : 0

function drawRoutes(live) {
  for (const [key, bar] of routeBars) {
    const [min, max] = key === 'wave' ? [0, 1] : rangeOf(key)
    const base = key === 'wave' ? 0 : (state[key] - min) / (max - min)
    const now = key === 'wave' ? clamp(push(routes.wave), 0, 1) : (live[key] - min) / (max - min)
    bar.style.setProperty('--from', Math.min(base, now))
    bar.style.setProperty('--size', Math.abs(now - base))
    bar.style.setProperty('--base', base)
  }
}

const meters = document.querySelector('#meters')
const spectrum = document.querySelector('#spectrum')
const timeline = document.querySelector('#timeline')

function clearMeter(canvas) {
  const ratio = Math.min(devicePixelRatio, 2)
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  // Setting the size also clears the canvas and resets its transform.
  Object.assign(canvas, { width: Math.round(width * ratio), height: Math.round(height * ratio) })
  const context = canvas.getContext('2d')
  context.scale(ratio, ratio)
  return { context, width, height }
}

function drawSpectrum() {
  const { context, width, height } = clearMeter(spectrum)
  const hertz = mic.context.sampleRate / mic.analyser.fftSize
  const count = 48
  // Log scale from 30 Hz to 16 kHz, closer to how pitch is heard.
  const edge = i => 30 * (16000 / 30) ** (i / count)
  for (let i = 0; i < count; i++) {
    const from = Math.max(1, Math.floor(edge(i) / hertz))
    const to = Math.max(from + 1, Math.ceil(edge(i + 1) / hertz))
    const bar = Math.max(1, Math.max(...mic.bins.subarray(from, to)) / 255 * height)
    const heard = [SOURCES.bass, SOURCES.mid, SOURCES.treble].find(({ band }) => edge(i) < band[1])
    context.fillStyle = heard?.color ?? '#5650b8'
    context.fillRect(i * width / count, height - bar, width / count - 2, bar)
  }
}

function drawTimeline() {
  const { context, width, height } = clearMeter(timeline)
  const trace = values => {
    context.beginPath()
    values.forEach((value, i) => context.lineTo(i / 127 * width, height - 1 - value * (height - 2)))
  }
  trace(levels)
  context.lineTo(width, height)
  context.lineTo(0, height)
  context.fillStyle = '#ffd3cd'
  context.fill()
  trace(rawLevels)
  // Dark casing keeps the line readable over the filled curve.
  context.strokeStyle = '#08087a'
  context.lineWidth = 5
  context.stroke()
  context.strokeStyle = '#9d96ff'
  context.lineWidth = 2
  context.stroke()
}

function tick(now) {
  const delta = Math.min(now - last, 100) / 1000
  last = now
  listen(delta)
  const live = modulated()
  time += delta * live.speed
  paint(stage, live, time, waveMix())
  drawRoutes(live)
  if (mic) {
    drawSpectrum()
    drawTimeline()
  }
  frame = requestAnimationFrame(tick)
}

function refresh() {
  cancelAnimationFrame(frame)
  play.textContent = playing ? 'Figer' : 'Animer'
  if (playing && onScreen) {
    last = performance.now()
    frame = requestAnimationFrame(tick)
  } else {
    const live = modulated()
    paint(stage, live, time, waveMix())
    drawRoutes(live)
  }
}

const micButton = document.querySelector('#mic')
const micStatus = document.querySelector('#mic-status')

function stopMic() {
  mic?.stream.getTracks().forEach(track => track.stop())
  mic?.context.close()
  mic = null
  meters.hidden = true
  micButton.textContent = 'Écouter le micro'
  micStatus.textContent = ''
}

async function startMic() {
  micButton.disabled = true
  try {
    // Voice processing would flatten music.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    const stream = await navigator.mediaDevices.getUserMedia({ audio })
    const context = new AudioContext()
    const analyser = new AnalyserNode(context, { fftSize: 2048, smoothingTimeConstant: 0.5 })
    context.createMediaStreamSource(stream).connect(analyser)
    await context.resume()
    const bins = new Uint8Array(analyser.frequencyBinCount)
    const trackers = {}
    for (const [key, { quietest }] of Object.entries(SOURCES)) trackers[key] = { floor: 0, peak: quietest, raw: 0, target: 0 }
    mic = { stream, context, analyser, bins, previous: bins.slice(), trackers }
    document.querySelector('#mapping').open = true
    meters.hidden = false
    stream.getAudioTracks()[0].addEventListener('ended', stopMic)
    micButton.textContent = 'Couper le micro'
    micStatus.textContent = 'Micro actif. Le son reste dans cette page.'
    playing = true
    refresh()
  } catch (error) {
    micStatus.textContent = error.name === 'NotAllowedError'
      ? 'Micro refusé : autorise-le dans le navigateur, puis réessaie.'
      : 'Micro indisponible dans ce navigateur.'
  }
  micButton.disabled = false
}

function buildControls() {
  const field = (key, control) => {
    const label = document.createElement('label')
    label.className = 'field'
    label.append(LABELS[key] ?? RANGES[key], control)
    control.name = key
    return label
  }
  const selects = { ...OPTIONS, palette: Object.keys(PALETTES) }
  for (const [key, names] of Object.entries(selects)) {
    const select = document.createElement('select')
    names.forEach((name, i) => select.add(new Option(name, key === 'palette' ? name : i)))
    document.querySelector('#selects').append(field(key, select))
  }
  for (const key of Object.keys(RANGES)) {
    const input = document.createElement('input')
    const [min, max, step] = rangeOf(key)
    Object.assign(input, { type: 'range', min, max, step })
    document.querySelector('#ranges').append(field(key, input))
  }
}

function buildRoutes() {
  const list = document.querySelector('#routes')
  for (const [key, name] of Object.entries({ wave: 'Onde depuis le centre', ...RANGES })) {
    const row = document.createElement('li')
    const title = document.createElement('span')
    const select = document.createElement('select')
    const force = document.createElement('input')
    const output = document.createElement('output')
    const bar = document.createElement('div')
    title.textContent = name
    select.setAttribute('aria-label', `Signal qui pilote : ${name}`)
    select.add(new Option('Aucun', ''))
    for (const [source, { label }] of Object.entries(SOURCES)) select.add(new Option(label, source))
    // The wave travels outwards from sound only, so it has no negative direction.
    Object.assign(force, { type: 'range', min: key === 'wave' ? 0 : -1, max: 1, step: 0.05 })
    force.setAttribute('aria-label', `Force sur : ${name}`)
    bar.className = 'route-bar'
    bar.setAttribute('aria-hidden', 'true')
    const sync = () => {
      const percent = Math.round(routes[key].force * 100)
      force.disabled = !routes[key].source
      output.textContent = routes[key].source ? `${percent > 0 ? '+' : ''}${percent} %` : ''
      if (!playing) refresh()
    }
    select.value = routes[key].source
    force.value = routes[key].force
    select.addEventListener('input', () => { routes[key].source = select.value; sync() })
    force.addEventListener('input', () => { routes[key].force = Number(force.value); sync() })
    row.append(title, select, force, output, bar)
    list.append(row)
    routeBars.set(key, bar)
    sync()
  }
  document.querySelector('#reactivity').addEventListener('input', ({ target }) => { reactivity = Number(target.value) })
}

const form = document.querySelector('#controls')
const syncControls = () => {
  for (const control of form.querySelectorAll('[name]')) control.value = state[control.name]
}

function randomState() {
  const pick = list => list[Math.floor(Math.random() * list.length)]
  const next = { palette: pick(Object.keys(PALETTES)), seed: Math.random() * 20 }
  for (const [key, names] of Object.entries(OPTIONS)) next[key] = Math.floor(Math.random() * names.length)
  return {
    ...next,
    density: Math.round(8 + Math.random() ** 1.6 * 40),
    amount: 0.4 + Math.random() * 0.6,
    gradient: 0.5 + Math.random() * 0.5,
    grain: 0.2 + Math.random() * 0.8,
    dither: pick([0, 0, 0.5, 1]),
    glitch: Math.random() < 0.3 ? Math.random() * 0.7 : 0,
    speed: 0.3 + Math.random() * 1.2,
  }
}

function load(next) {
  history.push(state)
  state = next
  undo.disabled = false
  syncControls()
  refresh()
}

function buildPicks() {
  for (const [name, pick] of Object.entries(PICKS)) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = name
    button.addEventListener('click', () => {
      load({ ...BASE, ...pick })
      stage.scrollIntoView({ block: 'start' })
    })
    // Half the density: the thumbnails are too small for the full pattern.
    addStill(document.querySelector('#picks'), button, { ...pick, density: Math.max(pick.density / 2, 5) })
  }
}

function addStill(list, title, overrides) {
  const item = document.createElement('li')
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  item.append(canvas, title)
  list.append(item)
  stills.push([canvas, { ...BASE, ...overrides }])
}

function buildStills() {
  const matters = document.querySelector('#matters')
  const composition = { shape: 4, density: 7, amount: 0.8, palette: 'Prune', gradient: 1, grain: 0 }
  addStill(matters, 'Aplat : ce qu’on évite', { ...composition, gradient: 0 })
  addStill(matters, 'Dégradé seul', composition)
  addStill(matters, 'Dégradé et grain', { ...composition, grain: 1 })
  addStill(matters, 'Tramage', { ...composition, dither: 1 })
  addStill(matters, 'Grain et parasites', { ...composition, grain: 1, glitch: 0.6 })

  const small = { density: 8, amount: 0.9, grain: 0.6 }
  const contexts = {
    shape: { grid: 1, effect: 2, field: 2 },
    grid: { shape: 0, effect: 1 },
    field: { shape: 2, grid: 1, effect: 2, density: 12 },
    effect: { shape: 1, grid: 2, field: 1 },
  }
  for (const [key, names] of Object.entries(OPTIONS)) {
    const title = document.createElement('h3')
    title.textContent = LABELS[key]
    const list = document.createElement('ul')
    list.className = 'tiles'
    document.querySelector('#bricks').append(title, list)
    names.forEach((name, i) => addStill(list, name, { ...small, ...contexts[key], [key]: i }))
  }
}

function start() {
  setup()
  buildControls()
  buildRoutes()
  buildPicks()
  buildStills()
  syncControls()

  form.addEventListener('submit', event => event.preventDefault())
  form.addEventListener('input', ({ target }) => {
    if (!target.name) return
    state[target.name] = target.name === 'palette' ? target.value : Number(target.value)
    if (!playing) refresh()
  })
  document.querySelector('#random').addEventListener('click', () => load(randomState()))
  micButton.addEventListener('click', () => mic ? stopMic() : startMic())
  undo.addEventListener('click', () => {
    state = history.pop()
    undo.disabled = !history.length
    syncControls()
    refresh()
  })
  play.addEventListener('click', () => {
    playing = !playing
    refresh()
  })
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting
    refresh()
  }).observe(stage)
  new ResizeObserver(() => {
    stills.forEach(([canvas, still]) => paint(canvas, still))
    refresh()
  }).observe(document.body)
}

if (gl) start()
else {
  const message = document.createElement('p')
  message.className = 'band'
  message.textContent = 'Les essais interactifs demandent WebGL2, indisponible dans ce navigateur.'
  form.replaceWith(message)
}
