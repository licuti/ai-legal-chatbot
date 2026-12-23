import { QueryCache, QueryClient, queryOptions } from '@tanstack/react-query'
import { notify } from './notify'
import type { AiOverview, Customer, Invoice, LawIndex, LawUpload, LogRow, Overview, Signup } from './types'

// Phiên nằm trong cookie HttpOnly nên trang không giữ mật khẩu hay token.
export class ApiError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

let onLoginRequired = () => {}
export function setLoginRequiredHandler(run: () => void) {
  onLoginRequired = run
}

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'X-Admin': '1' }
  let payload: BodyInit | undefined
  if (body instanceof Blob) payload = body
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res: Response
  try {
    res = await fetch(`/v1/admin${path}`, { method, headers, body: payload, cache: 'no-store', credentials: 'same-origin' })
  } catch {
    throw new ApiError('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data as T
  const code = data.error?.code as string | undefined
  if (code === 'login_required') onLoginRequired()
  throw new ApiError(data.error?.message ?? (res.status === 422 ? 'Dữ liệu chưa hợp lệ.' : `Lỗi ${res.status}`), code)
}

/** Báo lỗi cho người dùng. Hết phiên thì trang đăng nhập đã tự hiện, không báo thêm. */
export function report(e: unknown) {
  if (e instanceof ApiError && e.code === 'login_required') return
  notify(e instanceof Error ? e.message : String(e), true)
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e, q) => { if (!q.meta?.quiet) report(e) } }),
  defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false } },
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
