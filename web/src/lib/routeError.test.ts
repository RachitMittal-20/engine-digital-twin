// Tests for the text of the page error screen (lib/routeError.ts, ADR-0053).
import { describe, expect, it } from 'vitest'
import { describeRouteError } from './routeError'

describe('describeRouteError', () => {
  // The wording each browser engine uses when import() cannot fetch a page's file.
  it.each([
    'Failed to fetch dynamically imported module: http://localhost:5080/assets/MaintenancePage.js',
    'error loading dynamically imported module: http://localhost:5080/assets/MaintenancePage.js',
    'Importing a module script failed.',
  ])('says the page did not load for "%s"', (message) => {
    const text = describeRouteError(new TypeError(message))
    expect(text.title).toBe('This page did not load')
    expect(text.detail).toBe(message)
  })

  it('says the page stopped for any other error', () => {
    expect(describeRouteError(new Error('x is undefined')).title).toBe('This page stopped with an error')
  })

  it('copes with a thrown value that is not an Error', () => {
    expect(describeRouteError('boom').detail).toBe('boom')
  })
})
