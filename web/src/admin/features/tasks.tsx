import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Facts, Page, PageHeader, QueueItem, revealDetail, Split } from '@/components/common'
import { StatusBadge, type Tone } from '@/components/status-badge'
import { buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'
import { ItemGroup } from '@/components/ui/item'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tile, Tiles } from '@/components/usage'
import { api, customersQuery, invoicesQuery, reload } from '@/admin/lib/api'
import { count, dateTime, percent, viDay, vnd } from '@/lib/format'
import { confirm } from '@/lib/confirm'
import { useSession } from '@/admin/lib/session'
import type { Task, TaskKind } from '@/admin/lib/tasks'
import type { Customer, Invoice, Signup } from '@/admin/lib/types'
import { welcomeText } from './signups'

const FILTERS: { kind: TaskKind | 'tat-ca'; name: string }[] = [
  { kind: 'tat-ca', name: 'Tất cả' }, { kind: 'dang-ky', name: 'Đăng ký' }, { kind: 'tien', name: 'Thanh toán' },
]

export function TasksView({ tasks, selected, onSelect, filter, onFilter }: {
  tasks: Task[]; selected: string; onSelect: (id: string) => void; filter: TaskKind | ''; onFilter: (k: TaskKind | '') => void
}) {
  const { canEdit } = useSession()
  const list = tasks.filter((t) => !filter || t.kind === filter)
  const now = list.find((t) => t.id === selected) ?? list[0]
  return (
    <Page>
      <PageHeader title="Việc cần làm" note={new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}>
        {canEdit && <a className={buttonVariants()} href="/admin/hoa-don"><PlusIcon />Lập hóa đơn</a>}
      </PageHeader>
      <Kpis />
      <Split
        id="task-detail"
        queue={
          <>
            <div className="border-b p-4">
              <ToggleGroup aria-label="Lọc việc" variant="outline" spacing={0} value={[filter || 'tat-ca']}
                onValueChange={([kind]) => kind && onFilter(kind === 'tat-ca' ? '' : kind as TaskKind)}>
                {FILTERS.map((f) => <ToggleGroupItem key={f.kind} value={f.kind}>{f.name}</ToggleGroupItem>)}
              </ToggleGroup>
            </div>
            <ItemGroup className="gap-0">
              {list.map((t) => (
                <QueueItem key={t.id} current={t === now} icon={t.icon} tone={t.kind === 'tien' ? 'ok' : undefined} title={t.name} note={t.note} late={t.late}
                  when={t.at && <time dateTime={t.at} className="text-xs">{new Date(t.at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}</time>}
                  onPick={() => { onSelect(t.id); revealDetail('task-detail') }} />
              ))}
            </ItemGroup>
          </>
        }
      >
        {now?.type === 'invoice' && <InvoiceTask key={now.id} v={now.invoice} />}
        {now?.type === 'signup' && <SignupTask key={now.id} s={now.signup} />}
        {now?.type === 'plan' && <PlanTask key={now.id} c={now.customer} />}
        {!now && <EmptyNote>{tasks.length ? 'Không có việc nào thuộc nhóm này.' : 'Không có việc nào đang chờ.'}</EmptyNote>}
      </Split>
    </Page>
  )
}

function Kpis() {
  const customers = useQuery(customersQuery).data
  const invoices = useQuery(invoicesQuery).data
  if (!customers || !invoices) return null
  const paused = customers.filter((c) => c.status === 'suspended').length
  const sum = (f: (c: Customer) => number) => customers.reduce((n, c) => n + f(c), 0)
  const asked = sum((c) => c.requests_30d)
  const answered = sum((c) => c.answered_30d)
  const daily = (customers[0]?.daily ?? []).map((_, i) => sum((c) => c.daily[i] ?? 0))
  const unpaid = invoices.filter((v) => v.status === 'unpaid')
  return (
    <Tiles>
      <Tile label="Khách đang mở" value={String(customers.length - paused)} note={paused ? `${paused} khách tạm ngừng` : 'Không có khách tạm ngừng'} />
      <Tile label="Lượt hỏi 30 ngày" value={count(asked)} note="Của mọi khách" values={daily} />
      <Tile label="Có căn cứ" value={percent(answered, asked)} note={`${count(answered)} lượt trong 30 ngày`} />
      <Tile label="Chờ thanh toán" value={vnd(unpaid.reduce((n, v) => n + v.amount_vnd, 0))} note={`${unpaid.length} hóa đơn`} />
    </Tiles>
  )
}

function Heading({ tone, tag, name, when }: { tone?: Tone; tag: string; name: string; when?: string }) {
  return (
    <div className="grid justify-items-start gap-2">
      <StatusBadge tone={tone}>{tag}</StatusBadge>
      <h2 className="text-2xl wrap-anywhere">{name}</h2>
      {when && <p className="text-muted-foreground">{when}</p>}
    </div>
  )
}
/** Hàng nút ở đáy phần chi tiết. */
const Buttons = (props: React.ComponentProps<'div'>) => <div className="mt-auto flex flex-wrap gap-2 pt-4" {...props} />

function InvoiceTask({ v }: { v: Invoice }) {
  const { canEdit, planName } = useSession()
  const [seen, setSeen] = useState(false)
  return (
    <>
      <Heading tone={v.overdue ? 'bad' : 'warn'} tag={v.overdue ? 'Hóa đơn quá hạn' : 'Hóa đơn chưa thanh toán'} name={v.customer} when={`Lập lúc ${dateTime(v.created_at)}`} />
      <dl className="grid gap-4 rounded-lg bg-muted p-4 md:grid-cols-2">
        {[['Số tiền', vnd(v.amount_vnd)], ['Nội dung chuyển khoản', v.code]].map(([name, value]) => (
          <div key={name}><dt className="text-muted-foreground">{name}</dt><dd className="font-head text-2xl font-semibold text-foreground">{value}</dd></div>
        ))}
      </dl>
      <Facts rows={[['Gói sẽ kích hoạt', planName(v.plan)], ['Hạn thanh toán', viDay(v.due_on)]]} />
      {canEdit && (
        <>
          <FieldLabel htmlFor="seen-money">
            <Field orientation="horizontal">
              <Checkbox id="seen-money" checked={seen} onCheckedChange={setSeen} />
              <FieldContent>
                Tôi đã thấy khoản tiền này trong tài khoản ngân hàng, đúng số tiền và nội dung.
                <FieldDescription>Xác nhận rồi thì không hoàn tác được.</FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
          <Buttons>
            <ActionButton disabled={!seen} label={`Xác nhận đã nhận tiền ${v.code}`} run={async () => {
              await api('POST', `/invoices/${v.code}/paid`)
              toast.success(`Đã xác nhận. Gói ${planName(v.plan)} của ${v.customer} đã kích hoạt.`)
              await reload()
            }}>Xác nhận đã nhận tiền</ActionButton>
            <ActionButton variant="destructive" label={`Hủy hóa đơn ${v.code}`} run={async () => {
              if (!(await confirm({ title: `Hủy hóa đơn ${v.code} của ${v.customer}?`, action: 'Hủy hóa đơn', danger: true }))) return
              await api('POST', `/invoices/${v.code}/void`)
              toast.success(`Đã hủy hóa đơn ${v.code}.`)
              await reload()
            }}>Hủy hóa đơn</ActionButton>
          </Buttons>
        </>
      )}
    </>
  )
}

function SignupTask({ s }: { s: Signup }) {
  const { canEdit, issue } = useSession()
  return (
    <>
      <Heading tag="Đăng ký dùng thử" name={s.org_name} when={`Gửi lúc ${dateTime(s.created_at)}`} />
      <Facts rows={[['Người liên hệ', s.contact_name], ['Email', s.email], ['Điện thoại', s.phone], ['Trang web', s.website || 'Chưa khai'], ['Lĩnh vực', s.fields.join(', ')], ['Mục đích', s.note]]} />
      {canEdit && (
        <Buttons>
          <ActionButton label={`Duyệt ${s.org_name}`} run={async () => {
            const k = await api<{ email: string; sk: string; pk: string }>('POST', `/signups/${s.id}/approve`)
            issue({ title: `Đã duyệt ${s.org_name}`, email: k.email, text: welcomeText(s.contact_name, k.sk, k.pk) })
            await reload()
          }}>Duyệt và tạo khóa</ActionButton>
          <ActionButton variant="destructive" label={`Từ chối ${s.org_name}`} run={async () => {
            if (!(await confirm({ title: `Từ chối đăng ký của ${s.org_name}?`, body: 'Hệ thống không tự báo cho người đăng ký.', action: 'Từ chối', danger: true }))) return
            await api('POST', `/signups/${s.id}/reject`)
            toast.success(`Đã từ chối ${s.org_name}.`)
            await reload()
          }}>Từ chối</ActionButton>
        </Buttons>
      )}
    </>
  )
}

function PlanTask({ c }: { c: Customer }) {
  const { me, canEdit, planName, prefillInvoice } = useSession()
  const wanted = c.requested_plan!
  const price = me.plans.find((p) => p.code === wanted)?.price_vnd_month
  return (
    <>
      <Heading tone="warn" tag="Yêu cầu đổi gói" name={c.name} />
      <Facts rows={[['Gói hiện tại', planName(c.plan)], ['Gói muốn đổi', planName(wanted) + (price ? `, ${vnd(price)} mỗi tháng` : '')], ['Email', c.email], ['Lượt hỏi 30 ngày', count(c.requests_30d)]]} />
      {canEdit && (
        <Buttons>
          <ActionButton label={`Lập hóa đơn cho ${c.name}`} run={() => prefillInvoice(c.id, wanted)}>Lập hóa đơn</ActionButton>
        </Buttons>
      )}
    </>
  )
}
