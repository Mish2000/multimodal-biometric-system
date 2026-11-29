import { describe, expect, it } from 'vitest'
import { areaOf, directionOf, heldBy } from './route'

describe("the frame's places and directions (Light Table 3)", () => {
  it('gives every screen its area and its depth', () => {
    expect(areaOf('/admin')).toEqual({ key: 'admin', rank: 0 })
    expect(areaOf('/admin/history')).toEqual({ key: 'admin', rank: 0 })
    expect(areaOf('/')).toEqual({ key: 'home', rank: 0 })
    expect(areaOf('/fusion')).toEqual({ key: '/fusion', rank: 1 })
    expect(areaOf('/settings')).toEqual({ key: 'settings', rank: 2 })
    expect(areaOf('/password')).toEqual({ key: '/password', rank: 0 })
  })

  it('holds the modality screens under the home, and the tabs under the administration area', () => {
    expect(['/fingerprint', '/face', '/voice', '/fusion', '/'].map(heldBy)).toEqual(['home', 'home', 'home', 'home', 'home'])
    expect(heldBy('/admin/audit')).toBe('admin')
    expect(heldBy('/settings')).toBe('settings')
    expect(heldBy('/password')).toBeNull()
  })

  it('moves forward deeper or later, back when it returns, and sideways between screens at one depth', () => {
    expect(directionOf(areaOf('/'), areaOf('/voice'))).toBe('forward')
    expect(directionOf(areaOf('/voice'), areaOf('/settings'))).toBe('forward')
    expect(directionOf(areaOf('/settings'), areaOf('/admin'))).toBe('back')
    expect(directionOf(areaOf('/fingerprint'), areaOf('/'))).toBe('back')
    expect(directionOf(areaOf('/face'), areaOf('/voice'))).toBe('side')
    expect(directionOf(areaOf('/password'), areaOf('/admin'))).toBe('side')
  })
})
