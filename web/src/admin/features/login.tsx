import { useState } from 'react'
import { useSubmit } from '@/components/common'
import { LoginFrame } from '@/components/login-frame'
import { Button } from '@/components/ui/button'
import { Field, Hint, Input } from '@/components/ui/form'
import { api } from '@/admin/lib/api'
import { notify } from '@/lib/notify'
import type { Me } from '@/admin/lib/types'

export function Login({ onEnter }: { onEnter: (me: Me) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const me = await api<Me>('POST', '/login', { username, password })
    notify('')
    onEnter(me)
  })
  return (
    <LoginFrame heading="Duyệt khách, theo dõi hóa đơn và chất lượng trả lời" title="Đăng nhập">
      <form onSubmit={submit} className="grid gap-[18px]">
        <Field label="Tên đăng nhập">
          {(p) => <Input {...p} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={100} required />}
        </Field>
        <Field label="Mật khẩu">
          {(p) => <Input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} required />}
        </Field>
        <Button type="submit" disabled={busy}>Đăng nhập</Button>
      </form>
      <Hint>Trang này dành cho chủ hệ thống. Khách hàng đăng nhập ở <a href="/dashboard">trang quản trị khách</a>.</Hint>
    </LoginFrame>
  )
}

export function Blocked({ reason }: { reason: string }) {
  return <LoginFrame heading="Quản trị hệ thống" title="Chưa mở được trang quản trị"><p>{reason}</p></LoginFrame>
}
