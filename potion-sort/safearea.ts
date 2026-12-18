/**
 * The screen's safe-area insets, as the stylesheet sees them (#239).
 *
 * CSS has `env(safe-area-inset-*)` and script has no direct reading of it, so
 * a hidden probe is padded by the four and its computed padding is read. The
 * framing adds them to its margins, because `style.css` moves every edge
 * control in by the same amounts. Everywhere without a notch they are 0.
 */
import { NO_INSETS, type Insets } from './framing'

let probe: HTMLDivElement | null = null

export function readSafeArea(): Insets {
  if (typeof document === 'undefined' || !document.body) return NO_INSETS
  if (!probe) {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
      'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
    document.body.append(probe)
  }
  const style = getComputedStyle(probe)
  const px = (v: string) => Number.parseFloat(v) || 0
  return {
    top: px(style.paddingTop),
    right: px(style.paddingRight),
    bottom: px(style.paddingBottom),
    left: px(style.paddingLeft),
  }
}
