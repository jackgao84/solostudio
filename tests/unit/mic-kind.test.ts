/** Which microphone is in use (version 1.20): Bluetooth ones record like a phone call, so she (or a grown-up) is told. */
import { describe, expect, it } from 'vitest'
import { micKind } from '../../src/model/mic-kind'

describe('the microphone', () => {
  it('is the iPad’s own', () => {
    for (const name of ['iPad Microphone', 'iPad Micro', 'iPhone Microphone', 'MacBook Pro Microphone', 'Built-in Microphone', 'Front Microphone']) expect(micKind(name), name).toBe('own')
  })

  it('is a Bluetooth one', () => {
    for (const name of ['AirPods', 'Someone’s AirPods Pro', 'Beats Solo', 'Powerbeats Pro', 'Galaxy Buds2', 'Bluetooth Headset', 'BT-500', 'WH-1000XM5 Hands-Free']) expect(micKind(name), name).toBe('bluetooth')
  })

  it('is another one, or nobody says: nothing is claimed about it', () => {
    for (const name of ['USB Audio Device', 'Headset Microphone', 'Scarlett 2i2', '', '   ']) expect(micKind(name), name).toBe('other')
  })
})
