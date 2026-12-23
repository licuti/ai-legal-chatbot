import { queryOptions } from '@tanstack/react-query'
import { queryClient, request, type Method } from '@/lib/http'
import type { AiOverview, Customer, Invoice, LawIndex, LawUpload, LogRow, Overview, Signup } from './types'

let onLoginRequired = () => {}
export function setLoginRequiredHandler(run: () => void) {
  onLoginRequired = run
}

/** Phiên nằm trong cookie HttpOnly nên trang không giữ mật khẩu hay token. */
export const api = <T = unknown>(method: Method, path: string, body?: unknown) =>
  request<T>(method, `/v1/admin${path}`, {
    headers: { 'X-Admin': '1' },
    body,
    signedOut: (_, code) => {
      if (code !== 'login_required') return false
      onLoginRequired()
      return true
    },
  })

/** Tải lại mọi số liệu đang hiện, sau một thao tác thay đổi. */
export const reload = () => queryClient.invalidateQueries()

export const signupsQuery = queryOptions({
  queryKey: ['signups'], queryFn: async () => (await api<{ signups: Signup[] }>('GET', '/signups')).signups,
})
export const customersQuery = queryOptions({
  queryKey: ['customers'], queryFn: async () => (await api<{ customers: Customer[] }>('GET', '/customers')).customers,
})
export const invoicesQuery = queryOptions({
  queryKey: ['invoices'], queryFn: async () => (await api<{ invoices: Invoice[] }>('GET', '/invoices')).invoices,
})
export const logQuery = queryOptions({
  queryKey: ['log'], queryFn: async () => (await api<{ log: LogRow[] }>('GET', '/log')).log,
})
export const overviewQuery = (days: number) => queryOptions({
  queryKey: ['overview', days],
  // Hai kỳ liền nhau để so với kỳ trước; bảng xếp hạng chỉ tính kỳ này.
  queryFn: async () => {
    const [now, both] = await Promise.all([api<Overview>('GET', `/overview?days=${days}`), api<Overview>('GET', `/overview?days=${days * 2}`)])
    return { top: now.top, rows: both.rows }
  },
})
export const lawsQuery = queryOptions({ queryKey: ['laws'], queryFn: () => api<LawIndex>('GET', '/laws') })
export const uploadQuery = (id: string) => queryOptions({
  queryKey: ['law-upload', id],
  queryFn: () => api<LawUpload>('GET', `/laws/uploads/${id}`),
  meta: { quiet: true }, // hỏi lại 3 giây một lần khi AI đang rà: rớt mạng giữa chừng thì lặng lẽ hỏi lại
  refetchInterval: (q) => (q.state.data?.review_status === 'running' ? 3000 : false),
})
export const aiQuery = queryOptions({
  queryKey: ['ai'],
  queryFn: () => api<AiOverview>('GET', '/ai'),
  refetchInterval: (q) => (q.state.data?.configs.some((c) => c.check_status === 'running') ? 3000 : false),
})
