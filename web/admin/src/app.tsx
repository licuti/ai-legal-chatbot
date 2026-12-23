import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Banner, ConfirmDialog } from './components/common'
import { Blocked, Login } from './features/login'
import { Shell } from './features/shell'
import { api, ApiError, queryClient, setLoginRequiredHandler } from './lib/api'
import { dismissQuestion, notify } from './lib/notify'
import type { Me } from './lib/types'

type State = { at: 'loading' } | { at: 'login' } | { at: 'blocked'; reason: string } | { at: 'app'; me: Me }

export function App() {
  const [state, setState] = useState<State>({ at: 'loading' })
  const signedIn = useRef(false)

  useEffect(() => {
    setLoginRequiredHandler(() => {
      if (signedIn.current) notify('Phiên đã hết hạn, hãy đăng nhập lại.', true)
      leave()
    })
    api<Me>('GET', '/me').then(enter, (e: Error) => {
      if (!(e instanceof ApiError && e.code === 'login_required')) setState({ at: 'blocked', reason: e.message })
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
      <Banner />
      {state.at === 'login' && <Login onEnter={enter} />}
      {state.at === 'blocked' && <Blocked reason={state.reason} />}
      {state.at === 'app' && <Shell me={state.me} onLogout={logout} />}
      <ConfirmDialog />
    </QueryClientProvider>
  )
}
