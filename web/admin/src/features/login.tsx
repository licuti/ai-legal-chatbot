import { useState } from 'react'
import { useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Field, Hint, Input } from '@/components/ui/form'
import { api } from '@/lib/api'
import { notify } from '@/lib/notify'
import type { Me } from '@/lib/types'

export function Logo({ className }: { className?: string }) {
  return <a className={`logo ${className ?? ''}`} href="/"><img src="/brand/logo.svg" alt="" />Rõ Luật</a>
}

function Frame({ heading, title, children }: { heading: string; title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen grid-rows-[auto_1fr] bg-card nav:grid-cols-2 nav:grid-rows-1">
      <div className="flex flex-col justify-between gap-[18px] bg-night px-5 py-6 text-[#dbe5ff] nav:gap-10 nav:px-12 nav:py-10">
        <Logo className="self-start text-white" />
        <h1 className="max-w-[12em] text-[clamp(28px,3vw,42px)] text-white">{heading}</h1>
        <blockquote className="max-w-[30em] font-head text-lg leading-[1.7] max-nav:hidden">
          <cite className="mb-2 block font-sans text-sm not-italic">Điều 113, Bộ luật Lao động 2019</cite>
          <mark>a) 12 ngày làm việc đối với người làm công việc trong điều kiện bình thường;</mark>
        </blockquote>
      </div>
      <section className="w-full max-w-[440px] self-start justify-self-center px-6 py-8 nav:self-center">
        <h2 className="mb-2.5 text-[29px]">{title}</h2>
        {children}
      </section>
    </main>
  )
}

export function Login({ onEnter }: { onEnter: (me: Me) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const me = await api<Me>('POST', '/login', { username, password })
    notify('')
    onEnter(me)
  })
  return (
    <Frame heading="Duyệt khách, theo dõi hóa đơn và chất lượng trả lời" title="Đăng nhập">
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
    </Frame>
  )
}

export function Blocked({ reason }: { reason: string }) {
  return <Frame heading="Quản trị hệ thống" title="Chưa mở được trang quản trị"><p>{reason}</p></Frame>
}
