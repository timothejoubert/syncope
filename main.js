const OPTIONS = {
  shape: ['Triangle effilé', 'Trait', 'Cercle', 'Quart d’arc', 'Bande'],
  grid: ['Colonnes', 'Grille', 'Quinconce', 'Concentrique'],
  field: ['Ondes', 'Bruit', 'Radial'],
  effect: ['Décalage', 'Longueur', 'Épaisseur', 'Rotation', 'Disparition'],
}
const LABELS = { shape: 'Forme', grid: 'Trame', field: 'Champ', effect: 'Effet', palette: 'Palette' }
const RANGES = { density: 'Densité', amount: 'Force du champ', gradient: 'Dégradé', grain: 'Grain', dither: 'Tramage', glitch: 'Parasites' }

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

float fieldAt(vec2 p, vec2 centre) {
  if (field == 0) return .5 + .5 * sin(p.x * 5.5 + seed + time * .5 + 1.4 * sin(p.y * 5. + seed * 2. - time * .3));
  if (field == 1) return smoothstep(.15, .85, noise(p * 3.2 + seed * 7. + time * .15));
  return .5 + .5 * cos(length(p - centre) * 13. - time * .8 + seed);
}

vec3 ramp(float t) {
  return t < .5 ? mix(top, mid, t * 2.) : mix(mid, bg, t * 2. - 1.);
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / px;
  vec2 dot2 = floor(frag / 2.);
  // Dithering samples the image on coarse pixels, which gives the visible steps.
  vec2 at = mix(frag, (dot2 + .5) * 2., step(.01, dither));
  vec2 size = res / px;
  vec2 p = at / size.y;
  vec2 centre = vec2(size.x / size.y, 1.) * .5;

  float row = floor(p.y * 110.);
  float burst = smoothstep(.62, .8, noise(vec2(row * .13, seed + floor(time * 2.))));
  p.x += glitch * burst * (hash(vec2(row, seed)) - .5) * .35;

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
    if (effect == 0) turn += amount * .4 * fieldAt(vec2(ring * w * 2., 0.), vec2(0.));
    float a = fract(turn) * count;
    cell = vec2(floor(a), ring);
    l = vec2(fract(a), fract(r)) - .5;
    float angle = ((cell.x + .5) / count - .5) * 6.2832;
    mid2 = centre + vec2(cos(angle), sin(angle)) * (ring + .5) * w * aspect;
  } else {
    aspect = grid == 0 && effect != 3 ? 6. : 1.;
    float col = floor(p.x / w);
    float y = p.y / (w * aspect);
    if (grid == 2) y += .5 * mod(col, 2.);
    // Evaluated along the column, so neighbouring cells stretch and squeeze.
    if (effect == 0) y += amount * (aspect > 1. ? 1.2 : 3.) * fieldAt(vec2((col + .5) * w, p.y * .6), centre);
    cell = vec2(col, floor(y));
    l = vec2(fract(p.x / w), fract(y)) - .5;
    mid2 = vec2((col + .5) * w, (cell.y + .5) * w * aspect);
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
  float mask = (1. - smoothstep(-edge, edge, d)) * visible;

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
  density: 26, amount: 0.7, gradient: 0.85, grain: 0.55, dither: 0, glitch: 0,
}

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
function paint(canvas, state, time = 0) {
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

function tick(now) {
  time += Math.min(now - last, 100) / 1000
  last = now
  paint(stage, state, time)
  frame = requestAnimationFrame(tick)
}

function refresh() {
  cancelAnimationFrame(frame)
  play.textContent = playing ? 'Figer' : 'Animer'
  if (playing && onScreen) {
    last = performance.now()
    frame = requestAnimationFrame(tick)
  } else paint(stage, state, time)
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
    const [min, max, step] = key === 'density' ? [6, 60, 1] : [0, 1, 0.01]
    Object.assign(input, { type: 'range', min, max, step })
    document.querySelector('#ranges').append(field(key, input))
  }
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
    dither: Math.random() < 0.3 ? 1 : 0,
    glitch: Math.random() < 0.3 ? Math.random() * 0.7 : 0,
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
  buildStills()
  syncControls()

  form.addEventListener('submit', event => event.preventDefault())
  form.addEventListener('input', ({ target }) => {
    state[target.name] = target.name === 'palette' ? target.value : Number(target.value)
    if (!playing) refresh()
  })
  document.querySelector('#random').addEventListener('click', () => {
    history.push(state)
    state = randomState()
    undo.disabled = false
    syncControls()
    refresh()
  })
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
