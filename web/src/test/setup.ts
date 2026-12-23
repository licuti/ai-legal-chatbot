import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { queryClient } from '@/lib/http'
import { dismissQuestion, notify } from '@/lib/notify'

beforeEach(() => {
  window.scrollTo = vi.fn()
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  dismissQuestion()
  notify('')
  queryClient.clear()
  vi.unstubAllGlobals()
})
