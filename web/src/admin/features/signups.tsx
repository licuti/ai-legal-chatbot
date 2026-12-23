import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { InboxIcon, KeyRoundIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyNote, Page, PageHeader } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { signupsQuery } from '@/admin/lib/api'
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
    <Page>
      <PageHeader title="Đăng ký" note="Đăng ký mới từ trang giới thiệu. Duyệt thì hệ thống tạo tài khoản và khóa." />
      {issued && <IssuedKey key={issued.text} issued={issued} onHide={onHide} />}
      {waiting > 0 && (
        <Alert role="status" className="border-warn/30 bg-warnbg">
          <InboxIcon />
          <AlertTitle>{waiting} đăng ký đang chờ duyệt.</AlertTitle>
          <AlertDescription><a href="/admin/viec">Xem và duyệt</a></AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader><CardTitle><h2>Đã xử lý</h2></CardTitle></CardHeader>
        <CardContent>
          {done.length ? (
            <Table>
              <TableHeader><TableRow><TableHead>Tổ chức</TableHead><TableHead className="max-md:hidden">Email</TableHead><TableHead className="text-right">Kết quả</TableHead></TableRow></TableHeader>
              <TableBody>
                {done.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium wrap-anywhere whitespace-normal text-foreground">{s.org_name}<div className="font-normal text-muted-foreground md:hidden">{s.email}</div></TableCell>
                    <TableCell className="max-md:hidden">{s.email}</TableCell>
                    <TableCell className="text-right"><StatusBadge tone={s.status === 'approved' ? 'ok' : 'default'}>{s.status === 'approved' ? 'Đã duyệt' : 'Đã từ chối'}</StatusBadge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <EmptyNote>Chưa xử lý đăng ký nào.</EmptyNote>}
        </CardContent>
      </Card>
    </Page>
  )
}

function IssuedKey({ issued, onHide }: { issued: Issued; onHide: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null)
  const unfilled = issued.text.includes('[ĐIỀN')
  async function copy() {
    try {
      await navigator.clipboard.writeText(box.current!.value)
      toast.success('Đã sao chép nội dung.')
    } catch {
      box.current!.focus()
      box.current!.select()
      toast.error('Trình duyệt chặn sao chép. Nhấn Ctrl+C để chép phần đã chọn.')
    }
  }
  return (
    <Card id="issued" tabIndex={-1} className="ring-2 ring-warn/50">
      <CardHeader><CardTitle><h2>{issued.title}</h2></CardTitle></CardHeader>
      <CardContent className="gap-6">
        <Alert className="border-warn/30 bg-warnbg">
          <KeyRoundIcon />
          <AlertTitle>Gửi nội dung này cho khách ngay, khóa chỉ hiện một lần.</AlertTitle>
          <AlertDescription>Hệ thống chưa tự gửi email.</AlertDescription>
        </Alert>
        <Field>
          <FieldLabel htmlFor="issued-text">{issued.email ? `Gửi tới ${issued.email}` : 'Nội dung gửi khách'}</FieldLabel>
          <Textarea ref={box} id="issued-text" spellCheck={false} defaultValue={issued.text} aria-describedby={unfilled ? 'issued-hint' : undefined} className="font-mono" />
          {unfilled && <FieldDescription id="issued-hint">Thay [ĐIỀN ĐỊA CHỈ TRANG] bằng địa chỉ thật của hệ thống trước khi gửi.</FieldDescription>}
        </Field>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button onClick={copy}>Sao chép nội dung</Button>
        <Button variant="outline" onClick={onHide}>Đã gửi, ẩn khóa</Button>
      </CardFooter>
    </Card>
  )
}
