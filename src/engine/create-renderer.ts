import fragmentSource from '~/engine/pattern.frag?raw'
import { optionIndex, shaderConstants } from '~/engine/shader-constants'
import { CHOICE_KEYS, CHOICES, RANGE_KEYS, type Settings } from '~/constants/settings'

export const HISTORY_LENGTH = 128

export interface Frame {
    time: number
    /** How much the travelling wave replaces the resting field, from 0 to 1. */
    wave: number
    /** Recent levels of the wave signal, newest first. */
    history: Float32Array
    /** Distance of the second level from the centre, in cells: see `travel-wave.ts`. */
    offset: number
}

export const STILL: Frame = { time: 0, wave: 0, history: new Float32Array(HISTORY_LENGTH), offset: 0 }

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
        paint(canvas: HTMLCanvasElement, settings: Settings, { time, wave, history, offset }: Frame, pixelRatio: number) {
            const { width, height } = canvas
            if (!width || !height || gl.isContextLost()) return
            if (buffer.width !== width || buffer.height !== height) Object.assign(buffer, { width, height })

            gl.viewport(0, 0, width, height)
            gl.uniform2f(uniform('res'), width, height)
            gl.uniform1f(uniform('px'), pixelRatio)
            gl.uniform1f(uniform('time'), time)
            gl.uniform1f(uniform('seed'), settings.seed)
            gl.uniform1f(uniform('sound'), wave)
            gl.uniform1fv(uniform('history[0]'), history)
            gl.uniform1f(uniform('offset'), offset)
            for (const key of RANGE_KEYS) gl.uniform1f(uniform(key), settings[key])
            for (const key of CHOICE_KEYS) gl.uniform1i(uniform(key), optionIndex(CHOICES[key].options, settings[key]))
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
