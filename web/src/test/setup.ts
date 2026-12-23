import { cleanup } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, vi } from 'vitest'
import { dismissQuestion } from '@/lib/confirm'
import { queryClient } from '@/lib/http'

// jsdom không có hai thứ này, mà thanh bên và biểu đồ của thư viện cần tới.
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

beforeEach(() => {
  window.scrollTo = vi.fn()
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  toast.dismiss()
  cleanup()
  dismissQuestion()
  queryClient.clear()
  vi.unstubAllGlobals()
})
