import { useState } from 'react'
import { toast } from 'sonner'
import { useSubmit } from '@/components/common'
import { LoginFrame } from '@/components/login-frame'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

export function Login({ onKey }: { onKey: (key: string) => Promise<void> }) {
  const [key, setKey] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const value = key.trim()
    if (!value.startsWith('sk_')) return toast.error('Cần khóa bí mật bắt đầu bằng sk_ (khóa pk_ không đăng nhập được).')
    toast.dismiss()
    await onKey(value)
    setKey('')
  })
  return (
    <LoginFrame heading="Chatbot luật trên trang web của bạn, do bạn điều khiển" title="Đăng nhập">
      <p>Dán khóa bí mật <code>sk_...</code> của bạn. Khóa chỉ được giữ trong tab này (xóa khi đóng tab) và chỉ gửi tới máy chủ này.</p>
      <form onSubmit={submit} autoComplete="off">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="secret-key">Khóa bí mật</FieldLabel>
            <Input id="secret-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required />
          </Field>
          <Field>
            <Button type="submit" disabled={busy}>{busy && <Spinner />}Đăng nhập</Button>
            <FieldDescription>Chưa có khóa? <a href="/dang-ky">Đăng ký dùng thử</a></FieldDescription>
          </Field>
        </FieldGroup>
      </form>
    </LoginFrame>
  )
}
