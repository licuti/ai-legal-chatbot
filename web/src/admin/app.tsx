import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common'
import { Toaster } from '@/components/ui/sonner'
import { Blocked, Login } from './features/login'
import { Shell } from './features/shell'
import { api, setLoginRequiredHandler } from './lib/api'
import { ApiError, queryClient } from '@/lib/http'
import { dismissQuestion } from '@/lib/confirm'
import type { Me } from './lib/types'

type State = { at: 'loading' } | { at: 'login' } | { at: 'blocked'; reason: string } | { at: 'app'; me: Me }

export function App() {
  const [state, setState] = useState<State>({ at: 'loading' })
  const signedIn = useRef(false)

  useEffect(() => {
    setLoginRequiredHandler(() => {
      if (signedIn.current) toast.error('Phiên đã hết hạn, hãy đăng nhập lại.')
      leave()
    })
    api<Me>('GET', '/me').then(enter, (e: Error) => {
      if (!(e instanceof ApiError && e.signedOut)) setState({ at: 'blocked', reason: e.message })
    })
  }, [])

  function enter(me: Me) {
    signedIn.current = true
    setState({ at: 'app', me })
  }
  /** Bỏ hết dữ liệu khách và khóa vừa cấp khỏi bộ nhớ trang. */
  function leave() {
    signedIn.current = false
    dismissQuestion()
    setState({ at: 'login' })
    queryClient.clear()
  }
  async function logout() {
    await api('POST', '/logout')
    leave()
  }

  return (
    <QueryClientProvider client={queryClient}>
      <Toaster position="top-right" closeButton containerAriaLabel="Thông báo" toastOptions={{ closeButtonAriaLabel: 'Đóng thông báo' }} />
      {state.at === 'login' && <Login onEnter={enter} />}
      {state.at === 'blocked' && <Blocked reason={state.reason} />}
      {state.at === 'app' && <Shell me={state.me} onLogout={logout} />}
      <ConfirmDialog />
    </QueryClientProvider>
  )
}
