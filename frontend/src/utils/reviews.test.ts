import { describe, expect, it } from 'vitest'
import { reviewMessage } from './reviews'

describe('reviewMessage', () => {
  const message = reviewMessage('https://leblanc.example/review?t=abc')

  it('uses Discord formatting and keeps the link clickable at the end', () => {
    expect(message).toContain('**Thanks for trading with Leblanc!**')
    expect(message).toContain('*a quick review helps a lot*')
    expect(message.endsWith('https://leblanc.example/review?t=abc')).toBe(true)
  })

  it('is a short message a buyer can read at a glance', () => {
    expect(message.split('\n')).toHaveLength(3)
  })
})
