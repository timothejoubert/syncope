import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Connect, Plugin, ViteDevServer } from 'vite'
import { slugify } from '../src/utils/slugify.ts'
import { sortByOrder } from '../src/utils/sort-by-order.ts'

const MODULE = 'virtual:presets'
const RESOLVED = `\0${MODULE}`
const MAX_LENGTH = 100_000
/** One file name per line, without its extension. Not JSON, so no preset name can collide with it. */
const ORDER = 'order.txt'

async function readBody(request: Connect.IncomingMessage) {
    let body = ''
    for await (const chunk of request) {
        body += chunk
        if (body.length > MAX_LENGTH) throw new Error('Preset too large')
    }
    return JSON.parse(body)
}

/**
 * Reads the presets of a folder, and saves, sorts or deletes them there from the development server.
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
            const files = await readdir(directory)
            const order = files.includes(ORDER) ? (await readFile(path.join(directory, ORDER), 'utf8')).split('\n') : []
            const names = files.filter(file => file.endsWith('.json')).map(file => path.basename(file, '.json'))
            const contents = await Promise.all(sortByOrder(names, order).map(name => readFile(path.join(directory, `${name}.json`), 'utf8')))
            return `export default [${contents.join(',')}]`
        },
        configureServer(server) {
            server.watcher.on('all', (_, file) => {
                if (path.dirname(file) === directory) refresh(server)
            })
            server.middlewares.use('/__presets', async (request, response) => {
                // The JSON type makes browsers ask permission first, so another site cannot write here.
                const isAllowed = ['PUT', 'DELETE', 'POST'].includes(request.method ?? '') && request.headers['content-type'] === 'application/json'
                try {
                    const body = isAllowed && await readBody(request)
                    const order = request.method === 'POST' && Array.isArray(body) && body.every(name => typeof name === 'string' && name === slugify(name)) && body
                    const slug = request.method !== 'POST' && typeof body?.label === 'string' && slugify(body.label)
                    if (order) {
                        await writeFile(path.join(directory, ORDER), `${order.join('\n')}\n`)
                        refresh(server)
                    }
                    else if (slug) {
                        const file = path.join(directory, `${slug}.json`)
                        if (request.method === 'DELETE') await rm(file)
                        else await writeFile(file, `${JSON.stringify(body, null, 4)}\n`)
                        refresh(server)
                    }
                    response.statusCode = order || slug ? 204 : 400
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
