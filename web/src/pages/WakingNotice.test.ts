// Tests for the waking screen (pages/WakingNotice.tsx, ADR-0055), rendered to HTML: these tests run in Node.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { WakingNotice } from './WakingNotice'

const html = renderToStaticMarkup(createElement(WakingNotice, { seconds: 27 }))

describe('WakingNotice', () => {
  it('says what is happening, why, and for how long', () => {
    expect(html).toContain('Starting the simulation server…')
    expect(html).toContain('Free hosting sleeps when idle; this takes up to a minute.')
    expect(html).toMatch(/>27<\/span> s so far/)
  })

  it('announces the message but not every second', () => {
    const status = html.match(/<div role="status".*?<\/div>/s)?.[0]
    expect(status).toContain('Starting the simulation server…')
    expect(status).not.toContain('27')
  })

  it('moves only when reduced motion is not asked for', () => {
    const animated = html.match(/[\w:-]*animate-[\w-]+/g) ?? []
    expect(animated).not.toHaveLength(0)
    expect(animated.every((name) => name.startsWith('motion-safe:'))).toBe(true)
  })
})
