import { createContext, useContext } from 'react'
import type { Me } from './types'

export type InvoiceDraft = { customer: string; plan: string; amount: string; due: string }
export type Issued = { title: string; email: string | null; text: string }

type Session = {
  me: Me
  /** Tài khoản chỉ xem thì ẩn mọi nút thay đổi; máy chủ cũng tự chặn. */
  canEdit: boolean
  planName: (code: string) => string
  /** Hiện khóa vừa cấp ở mục Đăng ký. Khóa chỉ hiện một lần. */
  issue: (key: Issued) => void
  openTask: (id: string) => void
  prefillInvoice: (customer: string, plan: string) => void
}
export const SessionContext = createContext<Session | null>(null)
export function useSession() {
  const s = useContext(SessionContext)
  if (!s) throw new Error('Thiếu SessionContext')
  return s
}
