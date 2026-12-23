import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { PageHeader } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Hint, Label, Textarea } from '@/components/ui/form'
import { signupsQuery } from '@/admin/lib/api'
import { notify } from '@/lib/notify'
import type { Issued } from '@/admin/lib/session'

/** Mở qua đường hầm SSH thì địa chỉ là localhost, không gửi cho khách được. */
export function siteUrl() {
  return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? '[ĐIỀN ĐỊA CHỈ TRANG]' : location.origin
}
export function welcomeText(name: string, sk: string, pk: string) {
  return `Chào ${name},\n\nTài khoản dùng thử của bạn đã sẵn sàng.\n\n1. Mở ${siteUrl()}/dashboard và đăng nhập bằng khóa bí mật:\n${sk}` +
    `\n\n2. Lấy mã nhúng ở mục Khung chat. Khóa công khai để gắn vào trang web:\n${pk}` +
    '\n\nKhóa bí mật giống như mật khẩu: chỉ giữ cho mình và không gắn vào trang web.'
}

export function SignupsView({ issued, onHide }: { issued: Issued | null; onHide: () => void }) {
  const signups = useQuery(signupsQuery).data ?? []
  const waiting = signups.filter((s) => s.status === 'pending').length
  const done = signups.filter((s) => s.status !== 'pending')
  return (
    <>
      <PageHeader title="Đăng ký" note="Đăng ký mới từ trang giới thiệu. Duyệt thì hệ thống tạo tài khoản và khóa." />
      {issued && <IssuedKey key={issued.text} issued={issued} onHide={onHide} />}
      {waiting > 0 && (
        <p className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-warnbg px-5 py-4 text-[#5b3300]">
          <b>{waiting} đăng ký đang chờ duyệt.</b><a href="/admin/viec">Xem và duyệt</a>
        </p>
      )}
      <Card>
        <CardTitle>Đã xử lý</CardTitle>
        <ul>
          {done.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 border-b py-[11px] wrap-anywhere">
              <span>{s.org_name}, {s.email}</span>
              <Badge variant={s.status === 'approved' ? 'ok' : 'default'}>{s.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối'}</Badge>
            </li>
          ))}
          {!done.length && <li className="py-[11px] text-sm text-muted-foreground">Chưa xử lý đăng ký nào.</li>}
        </ul>
      </Card>
    </>
  )
}

function IssuedKey({ issued, onHide }: { issued: Issued; onHide: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null)
  const unfilled = issued.text.includes('[ĐIỀN')
  async function copy() {
    try {
      await navigator.clipboard.writeText(box.current!.value)
      notify('Đã sao chép nội dung.')
    } catch {
      box.current!.focus()
      box.current!.select()
      notify('Trình duyệt chặn sao chép. Nhấn Ctrl+C để chép phần đã chọn.', true)
    }
  }
  return (
    <Card id="issued" tabIndex={-1}>
      <CardTitle>{issued.title}</CardTitle>
      <div className="rounded-[10px] border border-[#e2c838] bg-[#fffbe6] px-[18px] py-4">
        <p><strong>Gửi nội dung này cho khách ngay, khóa chỉ hiện một lần.</strong> Hệ thống chưa tự gửi email.</p>
        <Label htmlFor="issued-text" className="mt-3.5">{issued.email ? `Gửi tới ${issued.email}` : 'Nội dung gửi khách'}</Label>
        <Textarea ref={box} id="issued-text" rows={12} spellCheck={false} defaultValue={issued.text} aria-describedby={unfilled ? 'issued-hint' : undefined} className="font-mono text-[13.5px] leading-[1.6] nav:text-[13.5px]" />
        {unfilled && <Hint id="issued-hint">Thay [ĐIỀN ĐỊA CHỈ TRANG] bằng địa chỉ thật của hệ thống trước khi gửi.</Hint>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={copy}>Sao chép nội dung</Button>
          <Button variant="outline" onClick={onHide}>Đã gửi, ẩn khóa</Button>
        </div>
      </div>
    </Card>
  )
}
