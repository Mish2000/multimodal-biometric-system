// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installScrolling } from './scrolling'

describe('a scrolling area (Light Table 3)', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('is marked while it scrolls and for a moment after its last scroll', () => {
    vi.useFakeTimers()
    const stop = installScrolling(window, 900)
    const list = document.createElement('div')
    document.body.append(list)
    list.dispatchEvent(new Event('scroll'))
    expect(list.hasAttribute('data-scrolling')).toBe(true)
    vi.advanceTimersByTime(600)
    list.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(600)
    expect(list.hasAttribute('data-scrolling')).toBe(true)
    vi.advanceTimersByTime(400)
    expect(list.hasAttribute('data-scrolling')).toBe(false)
    stop()
  })

  it('marks the document itself when the page scrolls', () => {
    vi.useFakeTimers()
    const stop = installScrolling(window, 900)
    document.dispatchEvent(new Event('scroll'))
    expect(document.documentElement.hasAttribute('data-scrolling')).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(document.documentElement.hasAttribute('data-scrolling')).toBe(false)
    stop()
  })
})
