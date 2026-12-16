import Phaser from 'phaser'
import { GBC_HEIGHT, GBC_WIDTH } from '../constants'
import { music } from '../audio'
import { startOver } from '../progress'
import { END_CHOICES, END_TEXT, END_TITLE, SCREEN_COLOURS, endLayout, pageLines } from '../screens'
import { FONT, css, heading, panel, screenForest } from './screenForest'

/**
 * The end of the game (#220): every lantern is lit, and there is no more.
 *
 * YouTube Playables needs a game to say so when the player has seen all of
 * it. After the Heart Tree the run's tally went back to the title, and
 * Continue then put the player in The Hollow again with nothing left to find.
 * This follows the tally, and Continue on a finished run opens it.
 *
 * Laid out by `endLayout`, which `screens_test.ts` checks. The choices take a
 * key, a tap and a click, like the title's.
 */
export class EndScene extends Phaser.Scene {
  private selected = 0
  private options: Phaser.GameObjects.Text[] = []
  private inputCooldownUntil = 0

  constructor() {
    super('end')
  }

  create() {
    // The press that dismissed the tally must not choose here as well.
    this.inputCooldownUntil = this.time.now + 300
    this.selected = 0
    music.play('adventure')
    screenForest(this, 'forest')

    const at = endLayout(GBC_WIDTH, GBC_HEIGHT)
    heading(this, at.title, END_TITLE)
    panel(this, at.panel)
    this.add.text(at.panel.x + 12, at.panel.y + 8, pageLines(END_TEXT).join('\n'), {
      fontFamily: FONT,
      fontSize: '8px',
      color: css(SCREEN_COLOURS.text),
      lineSpacing: 4,
      resolution: 1,
    })

    const actions = [() => this.newGame(), () => this.toTitle()]
    this.options = END_CHOICES.map((label, i) => {
      const box = at.options[i]
      const text = this.add.text(box.x + box.width / 2, box.y, label, {
        fontFamily: FONT,
        fontSize: '8px',
        color: css(SCREEN_COLOURS.dim),
        resolution: 1,
      })
      text.setOrigin(0.5, 0)
      // A press that starts and ends on the choice, as the title's pages
      // take one (#218), so the tap that dismissed the tally cannot land.
      let pressed = false
      this.add
        .zone(box.x - 4, box.y - 5, box.width + 8, box.height + 10)
        .setOrigin(0)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => { pressed = true })
        .on('pointerout', () => { pressed = false })
        .on('pointerup', () => {
          if (pressed && this.time.now >= this.inputCooldownUntil) actions[i]()
          pressed = false
        })
      return text
    })
    this.paint()

    const onKey = (event: KeyboardEvent) => {
      if (this.time.now < this.inputCooldownUntil) return
      if (['ArrowLeft', 'ArrowUp'].includes(event.code)) this.move(-1)
      else if (['ArrowRight', 'ArrowDown'].includes(event.code)) this.move(1)
      else if (['Enter', 'KeyZ'].includes(event.code)) actions[this.selected]()
      // B is the way back on every other screen, so here it is the title.
      // Esc is left to the page: it is never taken from a player (#218).
      else if (event.code === 'KeyX') this.toTitle()
    }
    this.input.keyboard!.on('keydown', onKey)
    this.events.once('shutdown', () => this.input.keyboard?.off('keydown', onKey))
  }

  private move(step: number) {
    this.selected = (this.selected + step + this.options.length) % this.options.length
    this.paint()
  }

  private paint() {
    this.options.forEach((o, i) => {
      const label = END_CHOICES[i]
      o.setText(i === this.selected ? `> ${label}` : label)
      o.setColor(css(i === this.selected ? SCREEN_COLOURS.selected : SCREEN_COLOURS.dim))
    })
  }

  private newGame() {
    startOver()
    this.scene.start('map', { levelKey: 'level1', hasDoubleJump: false, hasDash: false, hasWallCling: false })
  }

  private toTitle() {
    this.scene.start('menu')
  }
}
