import { ActionButton, Empty, PageHeader } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Hint } from '@/components/ui/form'
import { isoDay, viDay, vnd } from '@/lib/format'
import { notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { api, refresh } from '../lib/api'
import { copy } from '../lib/copy'
import type { Bank, Billing, Invoice, Plan } from '../lib/types'

export function BillingView({ billing: b }: { billing: Billing }) {
  const planName = (code: string) => b.plans.find((p) => p.code === code)?.name ?? code
  const billed = b.invoices.some((v) => v.status === 'unpaid' && v.plan === b.requested_plan)
  return (
    <>
      <PageHeader title="Gói và hóa đơn" note="Đổi gói và xem thông tin chuyển khoản." />
      <Card>
        <CardTitle>Gói dịch vụ</CardTitle>
        {b.prices_provisional && <Hint className="mb-2.5">Giá tạm tính, chưa phải giá chính thức.</Hint>}
        {b.requested_plan && !billed && <Hint className="mb-2.5">Đã nhận yêu cầu chuyển sang gói {planName(b.requested_plan)}. Hóa đơn sẽ hiện bên dưới sau khi hai bên thống nhất.</Hint>}
        <ul className="mt-4 grid gap-4 nav:grid-cols-3">
          {b.plans.map((p) => <PlanItem key={p.code} plan={p} current={p.code === b.plan} requested={p.code === b.requested_plan} />)}
        </ul>
      </Card>
      <Card>
        <CardTitle>Hóa đơn</CardTitle>
        {!b.invoices.length && <Empty>Chưa có hóa đơn. Hóa đơn xuất hiện ở đây khi bạn chuyển sang gói trả phí.</Empty>}
        {b.invoices.map((v) => <InvoiceItem key={v.code} invoice={v} plan={planName(v.plan)} bank={b.bank} />)}
      </Card>
    </>
  )
}

function PlanItem({ plan: p, current, requested }: { plan: Plan; current: boolean; requested: boolean }) {
  return (
    <li className={cn('flex flex-col items-start gap-1 rounded-xl border p-5', current && 'border-[#b9cdf7] bg-pale')}>
      <b className="font-head text-xl leading-[1.3] text-ink">{p.name}</b>
      <span className="font-head text-[25px] leading-[1.4] font-semibold text-ink">
        {p.price_vnd_month === null ? 'Liên hệ báo giá' : p.price_vnd_month ? `${vnd(p.price_vnd_month)}/tháng` : 'Miễn phí'}
      </span>
      <Hint className="mt-1 mb-3.5">{p.summary}</Hint>
      <div className="mt-auto">
        {current ? <Badge variant="ok">Đang dùng</Badge> : requested ? <Badge variant="warn">Đã yêu cầu</Badge> : p.price_vnd_month !== 0 && (
          <ActionButton variant="outline" label={`Yêu cầu gói ${p.name}`} run={async () => {
            await api('POST', '/billing/plan-request', { plan: p.code })
            notify(`Đã gửi yêu cầu gói ${p.name}.`)
            await refresh('billing')
          }}>Yêu cầu gói này</ActionButton>
        )}
      </div>
    </li>
  )
}

function InvoiceItem({ invoice: v, plan, bank }: { invoice: Invoice; plan: string; bank: Bank | null }) {
  const paid = v.status === 'paid'
  const late = !paid && v.due_on < isoDay(new Date())
  return (
    <section aria-label={`Hóa đơn ${v.code}`} className="mb-3.5 rounded-xl border px-3.5 py-4 last:mb-0 tab:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <b className="font-head text-[26px] leading-[1.35] text-ink">{vnd(v.amount_vnd)}</b>
          <Hint>Gói {plan}, hóa đơn {v.code}</Hint>
        </div>
        <Badge variant={paid ? 'ok' : late ? 'bad' : 'warn'}>{paid ? 'Đã thanh toán' : late ? 'Quá hạn' : 'Chờ thanh toán'}</Badge>
      </div>
      {paid ? v.paid_at && <Hint className="mt-2.5">Nhận tiền ngày {new Date(v.paid_at).toLocaleDateString('vi-VN')}</Hint> : (
        <>
          <p className="mt-2.5">Hạn thanh toán: {viDay(v.due_on)}.</p>
          {bank ? <Transfer invoice={v} bank={bank} /> : <Hint className="mt-2.5">Thông tin chuyển khoản sẽ được gửi qua email.</Hint>}
        </>
      )}
    </section>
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
      <dl className="mt-3.5 rounded-[10px] bg-muted px-3 py-0.5 max-tab:text-sm tab:px-[18px] tab:py-1">
        {rows.map((r) => (
          <div key={r.name} className="grid grid-cols-[86px_minmax(0,1fr)] items-center gap-2 border-b last:border-0 tab:grid-cols-[140px_minmax(0,1fr)] tab:gap-0">
            <dt className="text-muted-foreground">{r.name}</dt>
            <dd className="flex min-h-[46px] items-center justify-between gap-1.5 font-semibold wrap-anywhere text-ink tab:gap-3">
              <span>{r.value}</span>
              {r.copied && <Button variant="link" aria-label={`Sao chép ${r.name.toLowerCase()}`} onClick={() => copy(r.copied!, `Đã sao chép ${r.name.toLowerCase()}.`)}>Sao chép</Button>}
            </dd>
          </div>
        ))}
      </dl>
      <Hint className="mt-2.5">Ghi đúng nội dung chuyển khoản để khớp hóa đơn. Gói được kích hoạt sau khi chúng tôi xác nhận đã nhận tiền.</Hint>
    </>
  )
}
