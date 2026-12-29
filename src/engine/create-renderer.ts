import fragmentSource from '~/engine/pattern.frag?raw'
import { optionIndex, shaderConstants } from '~/engine/shader-constants'
import { CHOICES, deformationsOf, MAX_COUNT, SHARED_CHOICES, SHARED_RANGES, type DeformationId, type Settings } from '~/constants/settings'

export const HISTORY_LENGTH = 128

export interface WaveFrame {
    /** How much the wave replaces the resting zones, from 0 to 1. */
    mix: number
    /** Recent levels, newest first. */
    history: Float32Array
    /** Distance of the second level from the centre, in cells: see `travel-wave.ts`. */
    offset: number
}

export interface Frame {
    time: number
    /** The wave that each deformation receives, if any. */
    waves: Partial<Record<DeformationId, WaveFrame>>
}

export const STILL: Frame = { time: 0, waves: {} }

const VERTEX = `#version 300 es
in vec2 pos;
void main() { gl_Position = vec4(pos, 0., 1.); }`

const FRAGMENT = `#version 300 es\n${shaderConstants()}\n${fragmentSource}`

const toRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('Could not create a shader')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error')
    return shader
}

function createProgram(gl: WebGL2RenderingContext) {
    const program = gl.createProgram()
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Program error')
    gl.useProgram(program)

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'pos')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    // Levels go through a texture: as uniforms, a few waves would exceed what every device guarantees.
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, HISTORY_LENGTH, MAX_COUNT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    const locations = new Map<string, WebGLUniformLocation | null>()
    return (name: string) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name))
        return locations.get(name) ?? null
    }
}

/** Every canvas shares one WebGL context: browsers cap the number of live contexts. */
export function createRenderer() {
    const buffer = document.createElement('canvas')
    const gl = buffer.getContext('webgl2', { preserveDrawingBuffer: true })
    if (!gl) return null

    let uniform = createProgram(gl)
    buffer.addEventListener('webglcontextlost', event => event.preventDefault())
    buffer.addEventListener('webglcontextrestored', () => {
        uniform = createProgram(gl)
    })

    return {
        /** `pixelRatio` is the number of canvas pixels per CSS pixel: grain and dots keep their size. */
        paint(canvas: HTMLCanvasElement, settings: Settings, { time, waves }: Frame, pixelRatio: number) {
            const { width, height } = canvas
            if (!width || !height || gl.isContextLost()) return
            if (buffer.width !== width || buffer.height !== height) Object.assign(buffer, { width, height })

            gl.viewport(0, 0, width, height)
            gl.uniform2f(uniform('res'), width, height)
            gl.uniform1f(uniform('px'), pixelRatio)
            gl.uniform1f(uniform('time'), time)
            gl.uniform1f(uniform('seed'), settings.seed)
            for (const key of SHARED_RANGES) gl.uniform1f(uniform(key), settings[key])
            for (const key of SHARED_CHOICES) gl.uniform1i(uniform(key), optionIndex(CHOICES[key].options, settings[key]))

            const deformations = deformationsOf(settings).slice(0, MAX_COUNT)
            gl.uniform1i(uniform('count'), deformations.length)
            deformations.forEach((id, i) => {
                gl.uniform1i(uniform(`zones[${i}]`), optionIndex(CHOICES.field.options, settings[`${id}.field`] ?? ''))
                gl.uniform1i(uniform(`actions[${i}]`), optionIndex(CHOICES.effect.options, settings[`${id}.effect`] ?? ''))
                gl.uniform1f(uniform(`amounts[${i}]`), settings[`${id}.amount`] ?? 0)
                const wave = waves[id]
                gl.uniform1f(uniform(`mixes[${i}]`), wave?.mix ?? 0)
                if (!wave) return
                gl.uniform1f(uniform(`offsets[${i}]`), wave.offset)
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i, HISTORY_LENGTH, 1, gl.RED, gl.FLOAT, wave.history)
            })
            const [background, middle, top] = settings.palette
            gl.uniform3f(uniform('bg'), ...toRgb(background))
            gl.uniform3f(uniform('mid'), ...toRgb(middle))
            gl.uniform3f(uniform('top'), ...toRgb(top))

            gl.drawArrays(gl.TRIANGLES, 0, 3)
            canvas.getContext('2d')?.drawImage(buffer, 0, 0)
        },
    }
}

let shared: ReturnType<typeof createRenderer> | undefined
export const getRenderer = () => shared ??= createRenderer()
