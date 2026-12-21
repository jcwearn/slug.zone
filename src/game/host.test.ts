import { describe, expect, it } from 'vitest'
import { hiddenByHost } from './host.ts'

// Intent, from the ask: the page that frames the game quiets it when it hides it, and only that page,
// on jacksonwearn.com or one of its previews, can.
const host = {} as Window
const said = (hidden: unknown, origin = 'https://jacksonwearn.com') => ({
  origin,
  source: host,
  data: { type: 'jw:visibility', hidden },
})

describe('hearing that the game is hidden', () => {
  it.each([
    'https://jacksonwearn.com',
    'https://www.jacksonwearn.com',
    'https://38e3614c-jackson-wearn.jacksonwearn.workers.dev',
    'https://inf-games-launcher-58f6-jackson-wearn.jacksonwearn.workers.dev',
  ])('hears %s hide the game and show it again', (origin) => {
    expect(hiddenByHost(said(true, origin), host)).toBe(true)
    expect(hiddenByHost(said(false, origin), host)).toBe(false)
  })

  it.each([
    'http://jacksonwearn.com',
    'https://jacksonwearn.com.example.com',
    'https://notjacksonwearn.com',
    'https://hivemind.jacksonwearn.com',
    'https://jacksonwearnxcom',
    'https://a-jackson-wearn.someone.workers.dev',
    'https://a-jackson-wearn.jacksonwearn.workers.dev.example.com',
    'https://slug-zone.pages.dev',
    'null',
  ])('ignores %s', (origin) => {
    expect(hiddenByHost(said(true, origin), host)).toBeNull()
  })

  it('ignores a window that does not frame the game', () => {
    expect(hiddenByHost({ ...said(true), source: {} as Window }, host)).toBeNull()
  })

  it.each([null, 'jw:visibility', { hidden: true }, { type: 'other', hidden: true }])(
    'ignores the message %j',
    (data) => {
      expect(hiddenByHost({ ...said(true), data }, host)).toBeNull()
    },
  )

  it('ignores a hidden that is not true or false', () => {
    expect(hiddenByHost(said('false'), host)).toBeNull()
  })
})
