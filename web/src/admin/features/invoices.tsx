import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Page, PageHeader, useSubmit } from '@/components/common'
import { StatusBadge, type Tone } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { api, customersQuery, invoicesQuery, reload } from '@/admin/lib/api'
import { count, dateTime, isoDay, viDay, vnd } from '@/lib/format'
import { useSession, type InvoiceDraft } from '@/admin/lib/session'
import type { Invoice } from '@/admin/lib/types'

type FormProps = { draft: InvoiceDraft; onDraft: (d: InvoiceDraft) => void; suggest: (plan: string) => string }

export function InvoicesView(props: FormProps) {
  const { canEdit } = useSession()
  const invoices = useQuery(invoicesQuery).data
  return (
    <Page>
      <PageHeader title="Hóa đơn" note="Lập hóa đơn và theo dõi thanh toán." />
      {canEdit && <InvoiceForm {...props} />}
      {invoices && (
        <Card>
          <CardHeader><CardTitle><h2>Hóa đơn</h2></CardTitle></CardHeader>
          <CardContent>
            <ItemGroup>{invoices.map((v) => <InvoiceItem key={v.code} v={v} />)}</ItemGroup>
            {!invoices.length && <EmptyNote>Chưa có hóa đơn nào.</EmptyNote>}
          </CardContent>
        </Card>
      )}
    </Page>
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
      return toast.error('Nhập số tiền lớn hơn 0.')
    }
    const r = await api<{ code: string }>('POST', '/invoices', { customer_id: customer, plan: draft.plan, amount_vnd, due_on: draft.due })
    set({ customer: '' })
    toast.success(`Đã lập hóa đơn ${r.code}. Khách thấy ở mục Gói và hóa đơn.`)
    await reload()
  })
  return (
    <Card>
      <CardHeader><CardTitle><h2>Lập hóa đơn</h2></CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            <div className="grid gap-6 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="invoice-customer">Khách hàng</FieldLabel>
                <NativeSelect id="invoice-customer" required value={customer} onChange={(e) => set({ customer: e.target.value })}>
                  <NativeSelectOption value="">Chọn khách hàng</NativeSelectOption>
                  {customers.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="invoice-plan">Gói</FieldLabel>
                <NativeSelect id="invoice-plan" required value={draft.plan} onChange={(e) => set({ plan: e.target.value, amount: suggest(e.target.value) })}>
                  {me.plans.filter((x) => x.price_vnd_month !== 0).map((x) => <NativeSelectOption key={x.code} value={x.code}>{x.name}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="invoice-amount">Số tiền (đồng)</FieldLabel>
                <Input id="invoice-amount" inputMode="numeric" required value={draft.amount} onChange={(e) => set({ amount: e.target.value })}
                  onBlur={() => set({ amount: amountOf(draft.amount) ? count(amountOf(draft.amount)) : '' })} />
              </Field>
              {/* Ô ngày hiện theo ngôn ngữ trình duyệt, nên ghi thêm ngày kiểu Việt Nam bên dưới. */}
              <Field>
                <FieldLabel htmlFor="invoice-due">Hạn thanh toán</FieldLabel>
                <Input id="invoice-due" aria-describedby="invoice-due-hint" type="date" required min={isoDay(new Date())} value={draft.due} onChange={(e) => set({ due: e.target.value })} />
                <FieldDescription id="invoice-due-hint">{draft.due && `Tức là ngày ${viDay(draft.due)}`}</FieldDescription>
              </Field>
            </div>
            <Button type="submit" disabled={busy} className="self-start">Lập hóa đơn</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function InvoiceItem({ v }: { v: Invoice }) {
  const { canEdit, planName, openTask } = useSession()
  const [tone, state]: [Tone, string] =
    v.status === 'paid' ? ['ok', 'Đã thanh toán'] : v.status === 'void' ? ['default', 'Đã hủy'] : v.overdue ? ['bad', 'Quá hạn'] : ['warn', 'Chờ thanh toán']
  return (
    <Item role="listitem" variant="outline" aria-label={`Hóa đơn ${v.code}`}>
      <ItemContent className="min-w-52">
        <ItemTitle className="line-clamp-none flex flex-wrap"><span className="font-head text-xl font-semibold">{vnd(v.amount_vnd)}</span><StatusBadge tone={tone}>{state}</StatusBadge></ItemTitle>
        <p className="font-medium wrap-anywhere">{v.customer}</p>
        <ItemDescription className="line-clamp-none">
          Gói {planName(v.plan)}, nội dung chuyển khoản {v.code}. {v.status === 'paid' && v.paid_at ? `Nhận tiền ${dateTime(v.paid_at)}` : `Hạn thanh toán ${viDay(v.due_on)}`}
        </ItemDescription>
      </ItemContent>
      {v.status === 'unpaid' && canEdit && (
        <ItemActions><ActionButton variant="outline" size="sm" label={`Đối chiếu tiền cho hóa đơn ${v.code}`} run={() => openTask(`hd:${v.code}`)}>Đối chiếu tiền</ActionButton></ItemActions>
      )}
    </Item>
  )
}
