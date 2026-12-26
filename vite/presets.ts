import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Connect, Plugin, ViteDevServer } from 'vite'
import { slugify } from '../src/utils/slugify.ts'

const MODULE = 'virtual:presets'
const RESOLVED = `\0${MODULE}`
const MAX_LENGTH = 100_000

async function readBody(request: Connect.IncomingMessage) {
    let body = ''
    for await (const chunk of request) {
        body += chunk
        if (body.length > MAX_LENGTH) throw new Error('Preset too large')
    }
    return JSON.parse(body)
}

/**
 * Reads the presets of a folder, and saves or deletes them there from the development server.
 * A virtual module instead of `import.meta.glob`: saving must not reload the page, which would stop the microphone.
 */
export function presets(directory: string): Plugin {
    const refresh = ({ environments }: ViteDevServer) => {
        const { moduleGraph } = environments.client
        const module = moduleGraph.getModuleById(RESOLVED)
        if (module) moduleGraph.invalidateModule(module)
    }

    return {
        name: 'syncope:presets',
        resolveId: id => id === MODULE ? RESOLVED : undefined,
        async load(id) {
            if (id !== RESOLVED) return
            const files = (await readdir(directory)).filter(file => file.endsWith('.json')).sort()
            const contents = await Promise.all(files.map(file => readFile(path.join(directory, file), 'utf8')))
            return `export default [${contents.join(',')}]`
        },
        configureServer(server) {
            server.watcher.on('all', (_, file) => {
                if (path.dirname(file) === directory) refresh(server)
            })
            server.middlewares.use('/__presets', async (request, response) => {
                // The JSON type makes browsers ask permission first, so another site cannot write here.
                const isAllowed = ['PUT', 'DELETE'].includes(request.method ?? '') && request.headers['content-type'] === 'application/json'
                try {
                    const preset = isAllowed && await readBody(request)
                    const slug = typeof preset?.label === 'string' && slugify(preset.label)
                    if (slug) {
                        const file = path.join(directory, `${slug}.json`)
                        if (request.method === 'DELETE') await rm(file)
                        else await writeFile(file, `${JSON.stringify(preset, null, 4)}\n`)
                        refresh(server)
                    }
                    response.statusCode = slug ? 204 : 400
                }
                catch (cause) {
                    server.config.logger.error(String(cause))
                    response.statusCode = 500
                }
                response.end()
            })
        },
    }
}
