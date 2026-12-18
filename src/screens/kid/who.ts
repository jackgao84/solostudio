/**
 * "Who's practising?" (version 1.6): with two or more children on the iPad, the app opens here. A big
 * tile for each child, in their colour, with the name a grown-up typed on the iPad. No passwords: a
 * tap opens that child's own save. The grown-ups' press-and-hold is here too, to add a child.
 */
import { go } from '../../app/ctx'
import { gateButton } from '../../app/gate'
import { pick, profiles } from '../../app/profiles'
import type { Screen } from '../../app/router'
import { KID_COPY } from '../../content/kid'
import { save } from '../../app/ctx'
import { fill, h } from '../../ui/dom'
import { kidScreen } from './common'

const W = KID_COPY.who

export const whoScreen: Screen = (root) => {
  const tiles = profiles().map((p) => {
    const name = p.name || W.unnamed
    const tile = h('button', { type: 'button', class: 'who-tile', 'data-colour': p.colour, 'data-profile': p.id, 'aria-label': fill(W.tile, { name }) }, h('span', { class: 'who-tile__dot', 'aria-hidden': 'true' }), h('span', { class: 'who-tile__name' }, name))
    tile.addEventListener('click', () => {
      pick(p.id)
      const d = save()
      go(d.setup.complete || d.parts.length ? '/today' : '/welcome')
    })
    return tile
  })
  kidScreen(root, 'who', h('div', { class: 'who' }, h('h1', null, W.title), h('div', { class: 'who__tiles' }, ...tiles), gateButton()))
}
