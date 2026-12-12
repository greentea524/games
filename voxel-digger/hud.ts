// Voxel Digger's HUD (#115, #118), as DOM over the canvas.
//
// Between #203 and #204 this is the least a hunt needs to be played: the
// charges left, how many caches are found, a hint before the first drill, and
// a panel at the end saying which were found and which were missed. The
// round's score, the best and the save arrive with #204, which lays this out
// properly; until then nothing here writes to the save.
//
// The reading markers are drawn by `game.ts`, which knows where each hole is.
import type { VoxelGame } from './game'

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function createHud(game: VoxelGame): void {
  const overlay = game.stage.overlay

  const back = el('a', 'stage3d-back', '← Games')
  back.href = `${import.meta.env.BASE_URL}`
  overlay.append(back)

  const status = el('div', 'vd-status')
  const chargeLabel = el('span', 'vd-charges')
  const foundLabel = el('span', 'vd-found')
  status.append(chargeLabel, foundLabel)
  overlay.append(status)

  const foot = el('div', 'vd-foot')
  const hint = el(
    'p',
    'vd-hint',
    'Tap the block to drill. Each drill reads how far the nearest buried treasure is. Drag, or use the arrow keys, to turn it.',
  )
  foot.append(hint)
  overlay.append(foot)

  const panel = el('div', 'vd-panel')
  const panelTitle = el('h2', 'vd-panel-title')
  const panelList = el('ul', 'vd-panel-list')
  const panelBtn = el('button', 'vd-btn vd-btn-primary', 'Dig another')
  panelBtn.type = 'button'
  panelBtn.onclick = () => game.restart()
  panel.append(panelTitle, panelList, panelBtn)
  overlay.append(panel)

  function refresh() {
    const charges = game.charges()
    const found = game.found()
    const count = found.filter(Boolean).length
    chargeLabel.textContent = charges === 1 ? '1 charge' : `${charges} charges`
    foundLabel.textContent = `${count} of ${found.length} found`
    hint.hidden = game.digs() > 0

    const over = game.phase() === 'over'
    panel.hidden = !over
    foot.hidden = over
    if (over) {
      panelTitle.textContent = count === found.length ? 'All three found' : 'Out of charges'
      panelList.replaceChildren(
        ...game.caches().map(({ name }, i) => {
          const item = el('li', found[i] ? 'vd-found-item' : 'vd-missed-item')
          item.textContent = `${name} — ${found[i] ? 'found' : 'missed, glowing where it was'}`
          return item
        }),
      )
    }
  }

  game.onChange(refresh)
  refresh()
}
