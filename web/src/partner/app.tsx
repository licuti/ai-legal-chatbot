import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common'
import { Toaster } from '@/components/ui/sonner'
import { ApiError, queryClient } from '@/lib/http'
import { dismissQuestion } from '@/lib/confirm'
import { Login } from './features/login'
import { Shell } from './features/shell'
import { api, savedKey, saveKey, setSignedOutHandler, tenantQuery } from './lib/api'
import type { Tenant } from './lib/types'

export function App() {
  const [at, setAt] = useState<'loading' | 'login' | 'app'>(savedKey() ? 'loading' : 'login')

  useEffect(() => {
    setSignedOutHandler(() => leave('Khóa không hợp lệ hoặc đã bị thu hồi.'))
    if (savedKey()) enter().catch(() => {})
  }, [])

  /** Bỏ khóa và mọi dữ liệu khỏi bộ nhớ trang. */
  function leave(message = '') {
    saveKey(null)
    dismissQuestion()
    setAt('login')
    queryClient.clear()
    toast.dismiss()
    if (message) toast.error(message)
  }
  async function enter() {
    try {
      // Gọi thẳng, không qua fetchQuery: leave() dọn queryClient sẽ biến lỗi 401 thành lỗi hủy.
      queryClient.setQueryData(tenantQuery.queryKey, await api<Tenant>('GET'))
      setAt('app')
    } catch (e) {
      if (!(e instanceof ApiError && e.signedOut)) leave(e instanceof Error ? e.message : String(e))
      throw e
    }
  }

  return (
    <QueryClientProvider client={queryClient}>
      <Toaster position="top-right" closeButton containerAriaLabel="Thông báo" toastOptions={{ closeButtonAriaLabel: 'Đóng thông báo' }} />
      {at === 'login' && <Login onKey={(key) => { saveKey(key); return enter().catch(() => {}) }} />}
      {at === 'app' && <Shell onLogout={() => leave()} />}
      <ConfirmDialog />
    </QueryClientProvider>
  )
}
