import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ActionButton, Actions, Empty, Facts, Icon, PageHeader, Spark } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Hint, Input, NativeSelect } from '@/components/ui/form'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { api, customersQuery, reload } from '@/admin/lib/api'
import { count, dateTime, percent } from '@/lib/format'
import { confirm, notify } from '@/lib/notify'
import { useSession } from '@/admin/lib/session'
import type { Customer, CustomerKey } from '@/admin/lib/types'
import { cn } from '@/lib/utils'
import { siteUrl } from './signups'

export function CustomersView() {
  const customers = useQuery(customersQuery).data
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const list = (customers ?? [])
    .filter((c) => `${c.name} ${c.email ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => Number(!!b.requested_plan) - Number(!!a.requested_plan)) // khách chờ đổi gói lên đầu
  return (
    <>
      <PageHeader title="Khách hàng" note={customers && `${customers.length} khách`}>
        <Input type="search" aria-label="Tìm khách hàng" placeholder="Tìm theo tên hoặc email" value={find} onChange={(e) => setFind(e.target.value)} className="tab:w-[300px]" />
      </PageHeader>
      {customers && (
        <Card>
          {list.length ? (
            <Table className="max-tab:block">
              <thead className="max-tab:hidden">
                <tr>
                  <TableHead>Khách hàng</TableHead><TableHead>Gói</TableHead><TableHead className={numeric}>Lượt hỏi 30 ngày</TableHead><TableHead>Xu hướng</TableHead>
                  <TableHead className={numeric}>Có căn cứ</TableHead><TableHead>Tình trạng</TableHead><TableHead><span className="sr">Chi tiết</span></TableHead>
                </tr>
              </thead>
              {list.map((c) => <CustomerRow key={c.id} c={c} />)}
            </Table>
          ) : (
            <Empty>{q ? 'Không có khách nào khớp với từ tìm kiếm.' : 'Chưa có khách hàng. Duyệt một đăng ký để tạo khách đầu tiên.'}</Empty>
          )}
        </Card>
      )}
    </>
  )
}

function CustomerState({ c }: { c: Customer }) {
  if (c.status === 'suspended') return <Badge variant="bad">Tạm ngừng</Badge>
  if (c.requested_plan) return <Badge variant="warn">{c.request_billed ? 'Chờ thanh toán' : 'Muốn đổi gói'}</Badge>
  if (c.requests_30d) return <Badge variant="ok">Đang dùng</Badge>
  return <Badge>{c.last_request_at ? 'Không dùng 30 ngày' : 'Chưa dùng'}</Badge>
}

// Trên điện thoại mỗi khách là một khối, nhãn cột nằm ngay trước giá trị.
const cell = 'max-tab:border-0 max-tab:p-0 max-tab:text-left max-tab:whitespace-normal'
const Mini = ({ children }: { children: string }) => <span className="text-sm text-muted-foreground tab:hidden">{children} </span>

function CustomerRow({ c }: { c: Customer }) {
  const { canEdit, planName } = useSession()
  const [open, setOpen] = useState(false)
  return (
    <tbody className="max-tab:block">
      <tr className="max-tab:grid max-tab:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] max-tab:gap-x-3 max-tab:gap-y-0.5 max-tab:border-t max-tab:py-3.5">
        <TableCell className={cn(cell, 'min-w-[150px] wrap-anywhere whitespace-normal max-tab:col-span-2')}><b className="text-ink">{c.name}</b></TableCell>
        <TableCell className={cn(cell, 'max-tab:row-start-2')}><Mini>Gói</Mini>{planName(c.plan)}</TableCell>
        <TableCell className={cn(cell, numeric, 'max-tab:col-span-2 max-tab:row-start-2')}><Mini>Lượt hỏi 30 ngày</Mini>{count(c.requests_30d)}</TableCell>
        <TableCell className="max-tab:hidden"><Spark values={c.daily} /></TableCell>
        <TableCell className={cn(cell, numeric, 'max-tab:col-span-3')}><Mini>Có căn cứ</Mini>{c.requests_30d ? percent(c.answered_30d, c.requests_30d) : 'Chưa có'}</TableCell>
        <TableCell className={cn(cell, 'max-tab:col-span-3 max-tab:mt-1.5')}><CustomerState c={c} /></TableCell>
        <TableCell className={cn(cell, 'text-right max-tab:col-start-3 max-tab:row-start-1')}>
          <button type="button" aria-expanded={open} aria-controls={`kh-${c.id}`} aria-label={`Chi tiết ${c.name}`} onClick={() => setOpen(!open)}
            className="group grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted tab:ml-auto">
            <Icon name="down" className="transition-transform group-aria-expanded:rotate-180" />
          </button>
        </TableCell>
      </tr>
      <tr id={`kh-${c.id}`} hidden={!open} className="max-tab:block">
        <td colSpan={7} className="rounded-[10px] bg-muted px-3.5 pt-1 pb-5 max-tab:block tab:px-5">
          <Facts className="gap-x-8 tab:grid tab:grid-cols-2" rows={[
            ['Liên hệ', c.contact_name], ['Email', c.email], ['Điện thoại', c.phone], ['Trang web', c.origins.join(', ') || 'Chưa khai'],
            ['Hỏi gần nhất', c.last_request_at ? dateTime(c.last_request_at) : 'Chưa có'], ['Tạo lúc', dateTime(c.created_at)],
          ]} />
          <KeyList c={c} />
          {canEdit && <CustomerActions key={c.plan} c={c} />}
        </td>
      </tr>
    </tbody>
  )
}

/** Máy chủ chỉ lưu bản băm nên chỉ hiện được phần đầu của khóa. */
function KeyList({ c }: { c: Customer }) {
  const { canEdit } = useSession()
  return (
    <div>
      <h3 className="mt-[22px] mb-2 text-[17px]">Khóa ({c.keys.filter((k) => !k.revoked_at).length} đang dùng được)</h3>
      <Hint>Chỉ hiện phần đầu để nhận ra khóa. Khóa đầy đủ chỉ hiện một lần lúc tạo; khách làm mất thì cấp khóa mới.</Hint>
      <ul className="mt-2">
        {c.keys.map((k) => (
          <li key={k.id} className="flex items-center justify-between gap-3 border-b py-[11px] wrap-anywhere">
            <div>
              <code className="mr-2 font-mono text-sm font-semibold text-ink">{k.prefix}…</code>
              <Badge variant={k.revoked_at ? 'default' : 'ok'}>{k.revoked_at ? 'Đã thu hồi' : 'Đang dùng được'}</Badge>
              <Hint>
                {k.kind === 'sk' ? 'Khóa bí mật, để đăng nhập và gọi API' : 'Khóa công khai, để gắn khung chat'}{k.label && ` (${k.label})`}. Tạo {dateTime(k.created_at)}
                {k.revoked_at ? `, thu hồi ${dateTime(k.revoked_at)}` : k.last_used_at ? `, dùng gần nhất ${dateTime(k.last_used_at)}` : ', chưa dùng'}.
              </Hint>
            </div>
            {canEdit && !k.revoked_at && <ActionButton variant="destructive" className="flex-none" label={`Thu hồi khóa ${k.prefix} của ${c.name}`} run={() => revokeKey(c, k)}>Thu hồi</ActionButton>}
          </li>
        ))}
      </ul>
    </div>
  )
}

async function revokeKey(c: Customer, k: CustomerKey) {
  const secret = k.kind === 'sk'
  const last = c.keys.filter((x) => x.kind === k.kind && !x.revoked_at).length === 1
  const body = [
    secret ? 'Phần mềm đang dùng khóa này sẽ ngừng gọi được API ngay.' : 'Khung chat đang dùng khóa này sẽ ngừng chạy ngay.',
    last && (secret ? 'Đây là khóa bí mật cuối cùng, khách sẽ không đăng nhập được cho tới khi bạn cấp khóa mới.' : 'Đây là khóa công khai cuối cùng, khách phải tạo khóa mới rồi thay mã nhúng.'),
    'Không hoàn tác được.',
  ].filter(Boolean).join(' ')
  if (!(await confirm({ title: `Thu hồi khóa ${k.prefix}… của ${c.name}?`, body, action: 'Thu hồi khóa', danger: true }))) return
  await api('POST', `/customers/${c.id}/keys/${k.id}/revoke`)
  notify(`Đã thu hồi khóa ${k.prefix}….`)
  await reload()
}

function CustomerActions({ c }: { c: Customer }) {
  const { me, planName, issue } = useSession()
  const [plan, setPlan] = useState(c.plan)
  const url = `/customers/${c.id}`
  const off = c.status === 'suspended'
  return (
    <Actions>
      <NativeSelect aria-label={`Gói của ${c.name}`} value={plan} onChange={(e) => setPlan(e.target.value)} className="w-auto">
        {me.plans.map((p) => <option key={p.code} value={p.code}>Gói {p.name}</option>)}
      </NativeSelect>
      <ActionButton variant="outline" run={async () => {
        if (plan === c.plan) return notify('Khách đang dùng gói này.', true)
        if (!(await confirm({ title: `Chuyển ${c.name} sang gói ${planName(plan)} ngay?`, body: 'Gói đổi luôn, không qua hóa đơn.', action: 'Đổi gói' }))) return
        await api('PUT', `${url}/plan`, { plan })
        notify(`Đã đổi gói của ${c.name}.`)
        await reload()
      }}>Đổi gói</ActionButton>
      <ActionButton variant="outline" run={async () => {
        if (!(await confirm({ title: `Tạo thêm một khóa bí mật cho ${c.name}?`, body: 'Khóa cũ vẫn dùng được tới khi bị thu hồi.', action: 'Tạo khóa' }))) return
        const k = await api<{ sk: string }>('POST', `${url}/login-key`)
        issue({
          title: `Khóa mới cho ${c.name}`, email: c.email,
          text: `Khóa đăng nhập mới của bạn:\n${k.sk}\n\nĐăng nhập ở ${siteUrl()}/dashboard. Nếu khóa cũ bị lộ, hãy thu hồi khóa đó ở mục Khóa và API.`,
        })
        await reload()
      }}>Cấp khóa đăng nhập mới</ActionButton>
      <ActionButton variant={off ? 'outline' : 'destructive'} run={async () => {
        if (!off && !(await confirm({ title: `Tạm ngừng ${c.name}?`, body: 'Widget, API và trang quản trị của khách dừng ngay. Dữ liệu được giữ lại.', action: 'Tạm ngừng', danger: true }))) return
        await api('PUT', `${url}/status`, { status: off ? 'active' : 'suspended' })
        notify(`${off ? 'Đã mở lại' : 'Đã tạm ngừng'} ${c.name}.`)
        await reload()
      }}>{off ? 'Mở lại' : 'Tạm ngừng'}</ActionButton>
    </Actions>
  )
}
