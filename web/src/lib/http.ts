import { QueryCache, QueryClient } from '@tanstack/react-query'
import { notify } from './notify'

export class ApiError extends Error {
  code?: string
  /** Trang đăng nhập đã tự hiện vì lỗi này, không cần báo thêm. */
  signedOut: boolean
  constructor(message: string, code?: string, signedOut = false) {
    super(message)
    this.code = code
    this.signedOut = signedOut
  }
}

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
type Options = {
  headers: Record<string, string>
  body?: unknown
  /** Trả về true khi phản hồi nghĩa là phải đăng nhập lại. */
  signedOut: (status: number, code?: string) => boolean
}

export async function request<T>(method: Method, url: string, { headers, body, signedOut }: Options): Promise<T> {
  let payload: BodyInit | undefined
  if (body instanceof Blob) payload = body
  else if (body !== undefined) {
    headers = { ...headers, 'Content-Type': 'application/json' }
    payload = JSON.stringify(body)
  }
  let res: Response
  try {
    res = await fetch(url, { method, headers, body: payload, cache: 'no-store', credentials: 'same-origin' })
  } catch {
    throw new ApiError('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data as T
  const code = data.error?.code as string | undefined
  throw new ApiError(data.error?.message ?? (res.status === 422 ? 'Dữ liệu chưa hợp lệ.' : `Lỗi ${res.status}`), code, signedOut(res.status, code))
}

/** Báo lỗi cho người dùng. */
export function report(e: unknown) {
  if (e instanceof ApiError && e.signedOut) return
  notify(e instanceof Error ? e.message : String(e), true)
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e, q) => { if (!q.meta?.quiet) report(e) } }),
  defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false } },
})
