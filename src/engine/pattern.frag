// The version line and the SHAPE_, GRID_, FIELD_ and EFFECT_ constants are added by create-renderer.ts.
precision highp float;
uniform vec2 res;
uniform float px, time, seed, density, amount, gradient, grain, dither, glitch, flash;
uniform float sound, offset, history[128];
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
    float at = dist * 110.;
    // The first level is at the centre, the second one at `offset`, then one per cell.
    at = min(at < offset ? at / offset : at - offset + 1., 126.);
    int i = int(at);
    return mix(history[i], history[i + 1], fract(at));
}

float restField(vec2 p, vec2 centre) {
    if (field == FIELD_WAVES) return .5 + .5 * sin(p.x * 5.5 + seed + time * .5 + 1.4 * sin(p.y * 5. + seed * 2. - time * .3));
    if (field == FIELD_NOISE) return smoothstep(.15, .85, noise(p * 3.2 + seed * 7. + time * .15));
    return .5 + .5 * cos(length(p - centre) * 13. - time * .8 + seed);
}

float fieldAt(vec2 p, vec2 centre) {
    float f = restField(p, centre);
    if (sound == 0.) return f;
    float dist = field == FIELD_WAVES ? abs(p.x - centre.x + .06 * sin(p.y * 5. + seed)) : length(p - centre);
    return mix(f, mix(f * .35, 1., echo(dist)), sound);
}

vec3 ramp(float t) {
    return t < .5 ? mix(top, mid, t * 2.) : mix(mid, bg, t * 2. - 1.);
}

void main() {
    vec2 frag = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / px;
    vec2 dotCell = floor(frag / 2.);
    // Dithering samples the image on coarse pixels, which gives the visible steps.
    vec2 at = mix(frag, (dotCell + .5) * 2., smoothstep(0., .2, dither));
    vec2 size = res / px;
    vec2 p = at / size.y;
    vec2 centre = vec2(size.x / size.y, 1.) * .5;

    // The slider widens the disturbed zones as well as the shift, so it builds up gradually.
    float row = floor(p.y * 110.);
    float zone = noise(vec2(row * .07, seed + time * .25));
    float burst = smoothstep(1. - glitch * .8, 1.3 - glitch * .8, zone);
    p.x += burst * (noise(vec2(row * 7.3, seed + time * .4)) - .5) * (.1 + glitch * .4);

    float w = 1. / density;
    vec2 cell, l, middle;
    float aspect;
    if (grid == GRID_RINGS) {
        aspect = 2.;
        vec2 c = p - centre;
        float r = length(c) / (w * aspect);
        float ring = floor(r);
        float count = max(6., floor(6.2832 * (ring + .5) * aspect));
        float turn = atan(c.y, c.x) / 6.2832 + .5;
        if (effect == EFFECT_SHIFT) turn += amount * .4 * fieldAt(centre + vec2(ring * w * 2., 0.), centre);
        float a = fract(turn) * count;
        cell = vec2(floor(a), ring);
        l = vec2(fract(a), fract(r)) - .5;
        float angle = ((cell.x + .5) / count - .5) * 6.2832;
        middle = centre + vec2(cos(angle), sin(angle)) * (ring + .5) * w * aspect;
    } else {
        aspect = grid == GRID_COLUMNS && effect != EFFECT_ROTATION ? 6. : 1.;
        // Counted from the centre, so a density driven by sound zooms instead of sliding.
        vec2 c = (p - centre) / w;
        float col = floor(c.x);
        float y = c.y / aspect;
        if (grid == GRID_STAGGERED) y += .5 * mod(col, 2.);
        // Evaluated along the column, so neighbouring cells stretch and squeeze.
        if (effect == EFFECT_SHIFT) y += amount * (aspect > 1. ? 1.2 : 3.) * fieldAt(vec2(centre.x + (col + .5) * w, p.y * .6), centre);
        cell = vec2(col, floor(y));
        l = vec2(fract(c.x), fract(y)) - .5;
        middle = centre + vec2(col + .5, (cell.y + .5) * aspect) * w;
    }

    float f = mix(1., fieldAt(middle, centre), amount);
    float visible = 1.;
    if (effect == EFFECT_LENGTH) l.y /= mix(.12, 1., f);
    if (effect == EFFECT_THICKNESS) l.x /= mix(.12, 1., f);
    if (effect == EFFECT_ROTATION) {
        float a = f * 3.1416;
        vec2 v = vec2(l.x, l.y * aspect) * 1.25;
        v = mat2(cos(a), sin(a), -sin(a), cos(a)) * v;
        l = vec2(v.x, v.y / aspect);
    }
    if (effect == EFFECT_VANISH) visible = step(hash(cell + seed) * .7 + .1, f);

    float t = l.y + .5;
    vec2 v = vec2(l.x, l.y * aspect);
    float d;
    if (shape == SHAPE_TAPER) d = abs(l.x) - .36 * (1. - t);
    else if (shape == SHAPE_LINE) d = abs(l.x) - .2;
    else if (shape == SHAPE_CIRCLE) {
        v.y -= clamp(v.y, -(aspect - 1.) * .5, (aspect - 1.) * .5);
        d = length(v) - .42;
    } else if (shape == SHAPE_ARC) {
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

    vec3 plain = shape == SHAPE_BAND && mod(cell.x + cell.y, 2.) > .5 ? mid : top;
    vec3 ink = mix(plain, ramp(g), gradient);
    vec3 smoothInk = mix(bg, ink, mask);

    // Coverage towards the light colour, thresholded on the Bayer grid.
    float cover = mask * mix(shape == SHAPE_BAND && mod(cell.x + cell.y, 2.) > .5 ? .5 : 1., 1. - g, gradient);
    vec3 dots = cover > bayer8(dotCell) + .01 ? top : bg;
    vec3 result = mix(smoothInk, dots, dither);
    result += dust * grain * .16 * (1. - dither);
    // Floods with the ink, keeping a trace of the pattern.
    color = vec4(mix(result, top, flash * .85), 1.);
}
