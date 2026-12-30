// The version line and the SHAPE_, GRID_, FIELD_ and EFFECT_ constants are added by create-renderer.ts.
precision highp float;
uniform vec2 res;
uniform float px, time, seed, density, gradient, grain, dither, glitch, flash;
uniform int shape, grid;
// Deformations: an action is applied at one of three moments, to the cells, to the shape, or to what shows.
uniform int count, zones[MAX_COUNT], actions[MAX_COUNT];
uniform float amounts[MAX_COUNT];
// The wave each one receives. How much it replaces the zones, where its second level sits, and its levels, one row each.
uniform float mixes[MAX_COUNT], offsets[MAX_COUNT];
uniform highp sampler2D levels;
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
float echo(int wave, float dist) {
    float at = dist * 110.;
    // The first level is at the centre, the second one at `offset`, then one per cell.
    float offset = offsets[wave];
    at = min(at < offset ? at / offset : at - offset + 1., 126.);
    int i = int(at);
    return mix(texelFetch(levels, ivec2(i, wave), 0).r, texelFetch(levels, ivec2(i + 1, wave), 0).r, fract(at));
}

const float TURN = 6.2832;
vec2 direction(float angle) { return vec2(cos(angle), sin(angle)); }

float restField(int map, vec2 p, vec2 centre) {
    if (map == FIELD_WAVES) return .5 + .5 * sin(p.x * 5.5 + seed + time * .5 + 1.4 * sin(p.y * 5. + seed * 2. - time * .3));
    if (map == FIELD_NOISE) return smoothstep(.15, .85, noise(p * 3.2 + seed * 7. + time * .15));
    if (map == FIELD_DIAGONAL) return .5 + .5 * sin((p.x + p.y) * 9. + seed - time * .6);
    if (map == FIELD_INTERFERENCE) {
        vec2 source = direction(seed) * .45;
        return .5 + .25 * (sin(length(p - centre - source) * 24. - time) + sin(length(p - centre + source) * 24. - time * 1.1));
    }
    if (map == FIELD_BLOCKS) {
        vec2 block = floor((p - centre) * 5.) + floor(seed * 10.);
        return smoothstep(.3, .7, .5 + .5 * sin(TURN * hash(block) + time * (.4 + hash(block + 9.))));
    }
    return .5 + .5 * cos(length(p - centre) * 13. - time * .8 + seed);
}

float fieldAt(int i, vec2 p, vec2 centre) {
    float f = restField(zones[i], p, centre);
    if (mixes[i] == 0.) return f;
    float dist = zones[i] == FIELD_WAVES ? abs(p.x - centre.x + .06 * sin(p.y * 5. + seed)) : length(p - centre);
    return mix(f, mix(f * .35, 1., echo(i, dist)), mixes[i]);
}

bool isRotating() {
    for (int i = 0; i < count; i++) if (actions[i] == EFFECT_ROTATION) return true;
    return false;
}

// How far the cells slide here.
float shiftAt(vec2 p, vec2 centre) {
    float shift = 0.;
    for (int i = 0; i < count; i++) if (actions[i] == EFFECT_SHIFT && amounts[i] > 0.) shift += amounts[i] * fieldAt(i, p, centre);
    return shift;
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
    // Width of a cell here: only the rays change it, they widen outwards.
    float unit = w;
    float visible = 1.;
    vec2 cell, l, middle;
    float aspect;

    if (grid == GRID_KALEIDOSCOPE) {
        vec2 c = p - centre;
        float sector = TURN / 6.;
        float angle = abs(mod(atan(c.y, c.x) + sector * .5, sector) - sector * .5);
        // Turned, so the mirrors cut through the cells instead of following them.
        p = centre + direction(angle + .26) * length(c);
    }

    if (grid == GRID_RINGS) {
        aspect = 2.;
        vec2 c = p - centre;
        float r = length(c) / (w * aspect);
        float ring = floor(r);
        float count = max(6., floor(6.2832 * (ring + .5) * aspect));
        float turn = atan(c.y, c.x) / 6.2832 + .5;
        turn += .4 * shiftAt(centre + vec2(ring * w * 2., 0.), centre);
        float a = fract(turn) * count;
        cell = vec2(floor(a), ring);
        l = vec2(fract(a), fract(r)) - .5;
        float angle = ((cell.x + .5) / count - .5) * 6.2832;
        middle = centre + vec2(cos(angle), sin(angle)) * (ring + .5) * w * aspect;
    } else if (grid == GRID_SPIRAL) {
        aspect = 2.;
        // An even number of arms, so bands keep alternating.
        const float arms = 6.;
        vec2 c = p - centre;
        float r = length(c) / (w * aspect);
        float turn = atan(c.y, c.x) / TURN + .5;
        float ring = floor(r - arms * turn);
        // Distance from the centre along the middle of the arm. The cells are counted
        // from it, not from the angle, so they carry on where the angle starts over.
        float s = ring + .5 + arms * turn;
        float a = aspect * TURN * .5 * s * abs(s) / arms;
        a += .4 * TURN * s * aspect * shiftAt(centre + vec2(s * w * aspect, 0.), centre);
        cell = vec2(floor(a), mod(ring, arms));
        l = vec2(fract(a), fract(r - arms * turn)) - .5;
        float reach = sqrt(abs(cell.x + .5) * arms / (aspect * TURN * .5));
        middle = centre + direction(((reach - ring - .5) / arms - .5) * TURN) * reach * w * aspect;
    } else if (grid == GRID_RAYS) {
        aspect = isRotating() ? 1. : 3.;
        vec2 c = p - centre;
        float r = max(length(c), 1e-4);
        float count = 2. * floor(density * 1.5);
        float a = (atan(c.y, c.x) / TURN + .5) * count;
        float col = floor(a);
        vec2 ray = direction(((col + .5) / count - .5) * TURN);
        // Logarithmic, so cells keep their proportions while they shrink towards the centre.
        float scale = count / TURN / aspect;
        float y = log(r) * scale;
        y += 1.2 * shiftAt(centre + ray * r, centre);
        cell = vec2(col, floor(y));
        l = vec2(fract(a), fract(y)) - .5;
        middle = centre + ray * exp((cell.y + .5) / scale);
        unit = r * TURN / count;
        // Cells thinner than two pixels would only flicker.
        visible = smoothstep(1.5, 2.5, unit * size.y * px);
    } else {
        aspect = grid == GRID_COLUMNS && !isRotating() ? 6. : 1.;
        // Counted from the centre, so a density driven by sound zooms instead of sliding.
        vec2 c = (p - centre) / w;
        float col = floor(c.x);
        float y = c.y / aspect;
        if (grid == GRID_STAGGERED) y += .5 * mod(col, 2.);
        // Evaluated along the column, so neighbouring cells stretch and squeeze.
        y += (aspect > 1. ? 1.2 : 3.) * shiftAt(vec2(centre.x + (col + .5) * w, p.y * .6), centre);
        cell = vec2(col, floor(y));
        l = vec2(fract(c.x), fract(y)) - .5;
        middle = centre + vec2(col + .5, (cell.y + .5) * aspect) * w;
    }

    bool isNegative = false;
    float reached[MAX_COUNT];
    for (int i = 0; i < count; i++) {
        int action = actions[i];
        float f = amounts[i] > 0. ? mix(1., fieldAt(i, middle, centre), amounts[i]) : 1.;
        reached[i] = f;
        if (action == EFFECT_LENGTH) l.y /= mix(.12, 1., f);
        if (action == EFFECT_THICKNESS) l.x /= mix(.12, 1., f);
        if (action == EFFECT_SIZE) l /= mix(.12, 1., f);
        if (action == EFFECT_ROTATION) {
            float a = (f - 1.) * 3.1416;
            vec2 v = vec2(l.x, l.y * aspect) * 1.25;
            v = mat2(cos(a), sin(a), -sin(a), cos(a)) * v;
            l = vec2(v.x, v.y / aspect);
        }
        // Wrapped, so what leans out of a cell comes back from its neighbour.
        if (action == EFFECT_TILT) {
            float x = l.x + (1. - f) * 2. * l.y + .5;
            cell.x += floor(x);
            l.x = fract(x) - .5;
        }
    }
    for (int i = 0; i < count; i++) {
        int action = actions[i];
        // Twice negative is positive again.
        if (action == EFFECT_NEGATIVE && reached[i] < .6) isNegative = !isNegative;
        // Each cell fades over half of the range and starts at its own level, so holes have no outline.
        if (action == EFFECT_VANISH) {
            float start = hash(cell + seed) * .5;
            visible *= smoothstep(start, start + .5, reached[i]);
        }
    }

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
    } else if (shape == SHAPE_RING) {
        v.y -= clamp(v.y, -(aspect - 1.) * .5, (aspect - 1.) * .5);
        d = abs(abs(length(v) - .24) - .16) - .06;
    } else if (shape == SHAPE_DIAMOND) d = (abs(l.x) + abs(l.y) - .5) * .7;
    else if (shape == SHAPE_CHEVRON) d = (abs(fract(v.y + abs(l.x)) - .5) - .25) * .7;
    else d = abs(l.x) - .5;
    d = max(d, max(abs(l.x) - .5, (abs(l.y) - .5) * aspect));

    float dust = hash(floor(frag) + floor(seed * 50.)) - .5;
    float patchy = .35 + noise(p * 5. + seed);
    float g = clamp(t + dust * grain * .75 * patchy, 0., 1.);
    float edge = 1. / (unit * size.y * px);
    // Fades outside the edge only: a centred fade draws a seam between touching cells.
    float mask = (1. - smoothstep(0., 2. * edge, d));
    bool isMid = shape == SHAPE_BAND && mod(cell.x + cell.y, 2.) > .5;
    if (isNegative) {
        g = 1. - g;
        // Bands leave no ground to swap with: their two colours swap instead.
        if (shape == SHAPE_BAND) isMid = !isMid;
        else mask = 1. - mask;
    }
    mask *= visible;

    vec3 plain = isMid ? mid : top;
    vec3 ink = mix(plain, ramp(g), gradient);
    vec3 smoothInk = mix(bg, ink, mask);

    // Coverage towards the light colour, thresholded on the Bayer grid.
    float cover = mask * mix(isMid ? .5 : 1., 1. - g, gradient);
    vec3 dots = cover > bayer8(dotCell) + .01 ? top : bg;
    vec3 result = mix(smoothInk, dots, dither);
    result += dust * grain * .16 * (1. - dither);
    // Floods with the ink, keeping a trace of the pattern.
    color = vec4(mix(result, top, flash * .85), 1.);
}
