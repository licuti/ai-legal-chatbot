import { useState } from 'react'
import { toast } from 'sonner'
import { useSubmit } from '@/components/common'
import { LoginFrame } from '@/components/login-frame'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/admin/lib/api'
import type { Me } from '@/admin/lib/types'

export function Login({ onEnter }: { onEnter: (me: Me) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const me = await api<Me>('POST', '/login', { username, password })
    toast.dismiss()
    onEnter(me)
  })
  return (
    <LoginFrame heading="Duyệt khách, theo dõi hóa đơn và chất lượng trả lời" title="Đăng nhập">
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="username">Tên đăng nhập</FieldLabel>
            <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={100} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">Mật khẩu</FieldLabel>
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} required />
          </Field>
          <Field>
            <Button type="submit" disabled={busy}>{busy && <Spinner />}Đăng nhập</Button>
            <FieldDescription>Trang này dành cho chủ hệ thống. Khách hàng đăng nhập ở <a href="/dashboard">trang quản trị khách</a>.</FieldDescription>
          </Field>
        </FieldGroup>
      </form>
    </LoginFrame>
  )
}

export function Blocked({ reason }: { reason: string }) {
  return <LoginFrame heading="Quản trị hệ thống" title="Chưa mở được trang quản trị"><p>{reason}</p></LoginFrame>
}
