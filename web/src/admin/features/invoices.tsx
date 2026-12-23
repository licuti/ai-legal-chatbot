import { useQuery } from '@tanstack/react-query'
import { ActionButton, Actions, Empty, PageHeader, useSubmit } from '@/components/common'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Field, Hint, Input, NativeSelect } from '@/components/ui/form'
import { api, customersQuery, invoicesQuery, reload } from '@/admin/lib/api'
import { count, dateTime, isoDay, viDay, vnd } from '@/lib/format'
import { notify } from '@/lib/notify'
import { useSession, type InvoiceDraft } from '@/admin/lib/session'
import type { Invoice } from '@/admin/lib/types'

type FormProps = { draft: InvoiceDraft; onDraft: (d: InvoiceDraft) => void; suggest: (plan: string) => string }

export function InvoicesView(props: FormProps) {
  const { canEdit } = useSession()
  const invoices = useQuery(invoicesQuery).data
  return (
    <>
      <PageHeader title="Hóa đơn" note="Lập hóa đơn và theo dõi thanh toán." />
      {canEdit && <InvoiceForm {...props} />}
      {invoices && (
        <Card>
          <CardTitle>Hóa đơn</CardTitle>
          {invoices.map((v) => <InvoiceItem key={v.code} v={v} />)}
          {!invoices.length && <Empty>Chưa có hóa đơn nào.</Empty>}
        </Card>
      )}
    </>
  )
}

const amountOf = (text: string) => parseInt(text.replace(/\D/g, ''), 10) || 0

function InvoiceForm({ draft, onDraft, suggest }: FormProps) {
  const { me } = useSession()
  const customers = useQuery(customersQuery).data ?? []
  const customer = customers.some((c) => c.id === draft.customer) ? draft.customer : ''
  const set = (change: Partial<InvoiceDraft>) => onDraft({ ...draft, ...change })
  const { busy, submit } = useSubmit(async () => {
    const amount_vnd = amountOf(draft.amount)
    if (!amount_vnd) {
      document.getElementById('invoice-amount')?.focus()
      return notify('Nhập số tiền lớn hơn 0.', true)
    }
    const r = await api<{ code: string }>('POST', '/invoices', { customer_id: customer, plan: draft.plan, amount_vnd, due_on: draft.due })
    set({ customer: '' })
    notify(`Đã lập hóa đơn ${r.code}. Khách thấy ở mục Gói và hóa đơn.`)
    await reload()
  })
  return (
    <Card>
      <CardTitle>Lập hóa đơn</CardTitle>
      <form onSubmit={submit}>
        <div className="grid gap-3.5 tab:grid-cols-2 tab:gap-4">
          <Field label="Khách hàng">
            {(p) => (
              <NativeSelect {...p} required value={customer} onChange={(e) => set({ customer: e.target.value })}>
                <option value="">Chọn khách hàng</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field label="Gói">
            {(p) => (
              <NativeSelect {...p} required value={draft.plan} onChange={(e) => set({ plan: e.target.value, amount: suggest(e.target.value) })}>
                {me.plans.filter((x) => x.price_vnd_month !== 0).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
              </NativeSelect>
            )}
          </Field>
          <Field label="Số tiền (đồng)" id="invoice-amount">
            {(p) => (
              <Input {...p} inputMode="numeric" required value={draft.amount} onChange={(e) => set({ amount: e.target.value })}
                onBlur={() => set({ amount: amountOf(draft.amount) ? count(amountOf(draft.amount)) : '' })} />
            )}
          </Field>
          {/* Ô ngày hiện theo ngôn ngữ trình duyệt, nên ghi thêm ngày kiểu Việt Nam bên dưới. */}
          <Field label="Hạn thanh toán" hint={draft.due && `Tức là ngày ${viDay(draft.due)}`}>
            {(p) => <Input {...p} type="date" required min={isoDay(new Date())} value={draft.due} onChange={(e) => set({ due: e.target.value })} />}
          </Field>
        </div>
        <Button type="submit" disabled={busy} className="mt-[18px]">Lập hóa đơn</Button>
      </form>
    </Card>
  )
}

function InvoiceItem({ v }: { v: Invoice }) {
  const { canEdit, planName, openTask } = useSession()
  const [tone, state]: [BadgeVariant, string] =
    v.status === 'paid' ? ['ok', 'Đã thanh toán'] : v.status === 'void' ? ['default', 'Đã hủy'] : v.overdue ? ['bad', 'Quá hạn'] : ['warn', 'Chờ thanh toán']
  return (
    <section aria-label={`Hóa đơn ${v.code}`} className="mb-3.5 rounded-xl border px-5 py-[18px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <b className="font-head text-2xl leading-[1.35] text-ink">{vnd(v.amount_vnd)}</b>
          <div>{v.customer}</div>
          <Hint>Gói {planName(v.plan)}, nội dung chuyển khoản {v.code}</Hint>
        </div>
        <Badge variant={tone}>{state}</Badge>
      </div>
      <Hint>{v.status === 'paid' && v.paid_at ? `Nhận tiền ${dateTime(v.paid_at)}` : `Hạn thanh toán ${viDay(v.due_on)}`}</Hint>
      {v.status === 'unpaid' && canEdit && (
        <Actions><ActionButton variant="outline" label={`Đối chiếu tiền cho hóa đơn ${v.code}`} run={() => openTask(`hd:${v.code}`)}>Đối chiếu tiền</ActionButton></Actions>
      )}
    </section>
  )
}
