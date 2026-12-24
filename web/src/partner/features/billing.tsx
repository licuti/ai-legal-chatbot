import { CopyIcon, InfoIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Page, PageHeader } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress, ProgressLabel, ProgressValue } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table'
import { count, isoDay, viDay, vnd } from '@/lib/format'
import { cn } from '@/lib/utils'
import { api, refresh } from '../lib/api'
import { copy } from '../lib/copy'
import type { Bank, Billing, Invoice, Plan } from '../lib/types'

export function BillingView({ billing: b }: { billing: Billing }) {
  const planName = (code: string) => b.plans.find((p) => p.code === code)?.name ?? code
  const billed = b.invoices.some((v) => v.status === 'unpaid' && v.plan === b.requested_plan)
  return (
    <Page>
      <PageHeader title="Gói và hóa đơn" note="Đổi gói và xem thông tin chuyển khoản." />
      <QuestionsToday today={b.questions_today} />
      <h2 className="text-xl">Gói dịch vụ</h2>
      {b.requested_plan && !billed && (
        <Alert role="status"><InfoIcon /><AlertDescription>Đã nhận yêu cầu chuyển sang gói {planName(b.requested_plan)}. Hóa đơn sẽ hiện bên dưới sau khi hai bên thống nhất.</AlertDescription></Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {b.plans.map((p) => <PlanItem key={p.code} plan={p} current={p.code === b.plan} requested={p.code === b.requested_plan} />)}
      </div>
      {b.prices_provisional && <p className="text-muted-foreground">Giá tạm tính, chưa phải giá chính thức.</p>}
      <h2 className="text-xl">Hóa đơn</h2>
      {!b.invoices.length && <Card><CardContent><EmptyNote>Chưa có hóa đơn. Hóa đơn xuất hiện ở đây khi bạn chuyển sang gói trả phí.</EmptyNote></CardContent></Card>}
      {b.invoices.map((v) => <InvoiceItem key={v.code} invoice={v} plan={planName(v.plan)} bank={b.bank} />)}
    </Page>
  )
}

function QuestionsToday({ today: { used, limit } }: { today: Billing['questions_today'] }) {
  const out = used >= limit
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Câu hỏi hôm nay</h2></CardTitle>
        <CardDescription>Tính chung khung chat và API, tính lại từ 0 giờ mỗi ngày.</CardDescription>
        {out && <CardAction><StatusBadge tone="bad">Hết lượt</StatusBadge></CardAction>}
      </CardHeader>
      <CardContent className="space-y-3">
        <Progress value={used} max={limit} getAriaValueText={() => `${count(used)} trên ${count(limit)} câu`}>
          <ProgressLabel>Đã dùng</ProgressLabel>
          <ProgressValue>{() => `${count(used)}/${count(limit)} câu`}</ProgressValue>
        </Progress>
        {out && <p role="status">Chatbot tạm ngừng trả lời tới hết hôm nay. Cần thêm lượt thì chuyển sang gói cao hơn.</p>}
      </CardContent>
    </Card>
  )
}

function PlanItem({ plan: p, current, requested }: { plan: Plan; current: boolean; requested: boolean }) {
  return (
    <Card className={cn(current && 'ring-2 ring-primary')}>
      <CardHeader>
        <CardTitle><h3>{p.name}</h3></CardTitle>
        <CardDescription>{p.summary}</CardDescription>
        {current ? <CardAction><StatusBadge tone="ok">Đang dùng</StatusBadge></CardAction> : requested && <CardAction><StatusBadge tone="warn">Đã yêu cầu</StatusBadge></CardAction>}
      </CardHeader>
      <CardContent className="mt-auto font-head text-2xl font-semibold text-foreground">
        {p.price_vnd_month === null ? 'Liên hệ báo giá' : p.price_vnd_month ? `${vnd(p.price_vnd_month)}/tháng` : 'Miễn phí'}
        <p className="font-sans text-sm font-normal text-muted-foreground">Tối đa {count(p.daily_questions)} câu hỏi mỗi ngày</p>
      </CardContent>
      {!current && !requested && p.price_vnd_month !== 0 && (
        <CardFooter>
          <ActionButton variant="outline" className="w-full" label={`Yêu cầu gói ${p.name}`} run={async () => {
            await api('POST', '/billing/plan-request', { plan: p.code })
            toast.success(`Đã gửi yêu cầu gói ${p.name}.`)
            await refresh('billing')
          }}>Yêu cầu gói này</ActionButton>
        </CardFooter>
      )}
    </Card>
  )
}

function InvoiceItem({ invoice: v, plan, bank }: { invoice: Invoice; plan: string; bank: Bank | null }) {
  const paid = v.status === 'paid'
  const late = !paid && v.due_on < isoDay(new Date())
  return (
    <Card role="region" aria-label={`Hóa đơn ${v.code}`}>
      <CardHeader>
        <CardTitle className="font-head text-2xl font-semibold text-foreground">{vnd(v.amount_vnd)}</CardTitle>
        <CardDescription>Gói {plan}, hóa đơn {v.code}</CardDescription>
        <CardAction><StatusBadge tone={paid ? 'ok' : late ? 'bad' : 'warn'}>{paid ? 'Đã thanh toán' : late ? 'Quá hạn' : 'Chờ thanh toán'}</StatusBadge></CardAction>
      </CardHeader>
      <CardContent>
        {paid ? v.paid_at && <p>Nhận tiền ngày {new Date(v.paid_at).toLocaleDateString('vi-VN')}</p> : (
          <>
            <p>Hạn thanh toán: {viDay(v.due_on)}.</p>
            {bank ? <Transfer invoice={v} bank={bank} /> : <p className="text-muted-foreground">Thông tin chuyển khoản sẽ được gửi qua email.</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Transfer({ invoice: v, bank }: { invoice: Invoice; bank: Bank }) {
  const rows: { name: string; value: string; copied?: string }[] = [
    { name: 'Ngân hàng', value: bank.bank },
    { name: 'Số tài khoản', value: bank.account, copied: bank.account },
    { name: 'Chủ tài khoản', value: bank.holder },
    { name: 'Số tiền', value: vnd(v.amount_vnd), copied: String(v.amount_vnd) },
    { name: 'Nội dung', value: v.code, copied: v.code },
  ]
  return (
    <>
      <div className="rounded-lg border">
        <Table>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.name}>
                <TableHead scope="row" className="text-muted-foreground">{r.name}</TableHead>
                <TableCell className="font-medium wrap-anywhere whitespace-normal text-foreground">{r.value}</TableCell>
                <TableCell className="h-12 text-right">
                  {r.copied && <Button variant="ghost" size="sm" aria-label={`Sao chép ${r.name.toLowerCase()}`} onClick={() => copy(r.copied!, `Đã sao chép ${r.name.toLowerCase()}.`)}><CopyIcon /><span className="max-md:sr-only">Sao chép</span></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground">Ghi đúng nội dung chuyển khoản để khớp hóa đơn. Gói được kích hoạt sau khi chúng tôi xác nhận đã nhận tiền.</p>
    </>
  )
}
