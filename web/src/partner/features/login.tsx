import { useState } from 'react'
import { useSubmit } from '@/components/common'
import { LoginFrame } from '@/components/login-frame'
import { Button } from '@/components/ui/button'
import { Field, Hint, Input } from '@/components/ui/form'
import { notify } from '@/lib/notify'

export function Login({ onKey }: { onKey: (key: string) => Promise<void> }) {
  const [key, setKey] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const value = key.trim()
    if (!value.startsWith('sk_')) return notify('Cần khóa bí mật bắt đầu bằng sk_ (khóa pk_ không đăng nhập được).', true)
    notify('')
    await onKey(value)
    setKey('')
  })
  return (
    <LoginFrame heading="Chatbot luật trên trang web của bạn, do bạn điều khiển" title="Đăng nhập">
      <p>Dán khóa bí mật <code>sk_...</code> của bạn. Khóa chỉ được giữ trong tab này (xóa khi đóng tab) và chỉ gửi tới máy chủ này.</p>
      <form onSubmit={submit} autoComplete="off" className="mt-[18px] grid gap-[18px]">
        <Field label="Khóa bí mật">
          {(p) => <Input {...p} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required />}
        </Field>
        <Button type="submit" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>
      </form>
      <Hint className="mt-4">Chưa có khóa? <a href="/dang-ky">Đăng ký dùng thử</a></Hint>
    </LoginFrame>
  )
}
