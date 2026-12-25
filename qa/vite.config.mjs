// The dev server the QA suites start, apart from the one a person runs.
//
// It serves the same files with the same settings as `vite.config.ts`, less
// the parts that made a suite fail with nothing wrong with the game:
//
//   - **A cache of its own, one a port.** Vite locks its cache folder and
//     refuses a second server for the same project, so a suite could not start
//     while `npm run dev` or another suite was running.
//   - **No reloads.** An edit anywhere in the repo reloaded the page under a
//     running suite. Nothing is watched, there is no socket to say so on, and
//     the page gets a client that opens none. Vite's own opens one whatever
//     this says, and when it drops starts a worker to wait for it, which the
//     pages' policy refuses and the suites counted as an error of the game's.
//   - **The port or nothing.** Vite moves to the next port when one is taken,
//     and the suite then read whatever was already on the one it asked for.
import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import base from '../vite.config.ts'

const port = Number(process.env.QA_VITE_PORT ?? 5178)

// What the served modules import from Vite's client, less the live updates.
const CLIENT = `
const sheets = new Map()
export function updateStyle(id, css) {
  if (!sheets.has(id)) sheets.set(id, document.head.appendChild(document.createElement('style')))
  sheets.get(id).textContent = css
}
export function removeStyle(id) {
  sheets.get(id)?.remove()
  sheets.delete(id)
}
export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {}, data: {} })
export const injectQuery = (url, query) => url.replace(/([?#].*)?$/, (rest) => '?' + query + rest.replace('?', '&'))
export class ErrorOverlay {}
`
const quietClient = {
  name: 'qa-quiet-client',
  enforce: 'pre',
  transform: (_, id) => (id.split('?')[0].endsWith('vite/dist/client/client.mjs') ? CLIENT : null),
}

export default mergeConfig(
  base,
  defineConfig({
    plugins: [quietClient],
    root: fileURLToPath(new URL('../', import.meta.url)),
    cacheDir: fileURLToPath(new URL(`../node_modules/.vite-qa/${port}`, import.meta.url)),
    server: { port, strictPort: true, hmr: false, ws: false, watch: null },
  }),
)
