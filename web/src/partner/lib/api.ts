import { queryOptions } from '@tanstack/react-query'
import { queryClient, request, type Method } from '@/lib/http'
import type { ApiKey, Billing, Tenant, Usage } from './types'

// Khóa bí mật chỉ nằm trong tab này, đóng tab là mất.
const STORE = 'legal_dash_sk'
let key: string | null = null
export function savedKey() {
  try {
    key = sessionStorage.getItem(STORE) ?? key
  } catch { /* trình duyệt chặn bộ nhớ: chỉ giữ trong trang */ }
  return key
}
export function saveKey(value: string | null) {
  key = value
  try {
    if (value === null) sessionStorage.removeItem(STORE)
    else sessionStorage.setItem(STORE, value)
  } catch { /* như trên */ }
}

let onSignedOut = () => {}
export function setSignedOutHandler(run: () => void) {
  onSignedOut = run
}

export const api = <T = unknown>(method: Method, path = '', body?: unknown) =>
  request<T>(method, `/v1/tenant${path}`, {
    headers: { Authorization: `Bearer ${savedKey()}` },
    body,
    signedOut: (status) => {
      if (status !== 401) return false
      onSignedOut()
      return true
    },
  })

export const tenantQuery = queryOptions({ queryKey: ['tenant'], queryFn: () => api<Tenant>('GET') })
export const keysQuery = queryOptions({ queryKey: ['keys'], queryFn: async () => (await api<{ keys: ApiKey[] }>('GET', '/keys')).keys })
export const billingQuery = queryOptions({ queryKey: ['billing'], queryFn: () => api<Billing>('GET', '/billing') })
/** Lấy hai kỳ liền nhau để so với kỳ trước. */
export const usageQuery = (days: number) => queryOptions({
  queryKey: ['usage', days], queryFn: () => api<Usage>('GET', `/usage?days=${days * 2}`),
})

export const refresh = (name: 'tenant' | 'keys' | 'billing') => queryClient.invalidateQueries({ queryKey: [name] })
export function patchTenant(change: (t: Tenant) => Partial<Tenant>) {
  queryClient.setQueryData(tenantQuery.queryKey, (t) => t && { ...t, ...change(t) })
}
