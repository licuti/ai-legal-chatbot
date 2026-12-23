import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Facts, Page, PageHeader } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Spark } from '@/components/usage'
import { api, customersQuery, reload } from '@/admin/lib/api'
import { count, dateTime, percent } from '@/lib/format'
import { confirm } from '@/lib/confirm'
import { useSession } from '@/admin/lib/session'
import type { Customer, CustomerKey } from '@/admin/lib/types'
import { siteUrl } from './signups'

export function CustomersView() {
  const customers = useQuery(customersQuery).data
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const list = (customers ?? [])
    .filter((c) => `${c.name} ${c.email ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => Number(!!b.requested_plan) - Number(!!a.requested_plan)) // khách chờ đổi gói lên đầu
  return (
    <Page>
      <PageHeader title="Khách hàng" note={customers && `${customers.length} khách`}>
        <InputGroup className="bg-background md:w-72">
          <InputGroupInput type="search" aria-label="Tìm khách hàng" placeholder="Tìm theo tên hoặc email" value={find} onChange={(e) => setFind(e.target.value)} />
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
        </InputGroup>
      </PageHeader>
      {customers && (
        <Card>
          <CardContent>
            {list.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Khách hàng</TableHead><TableHead className={wide}>Gói</TableHead><TableHead className={`${wide} ${numeric}`}>Lượt hỏi 30 ngày</TableHead><TableHead className={wide}>Xu hướng</TableHead>
                    <TableHead className={`${wide} ${numeric}`}>Có căn cứ</TableHead><TableHead>Tình trạng</TableHead><TableHead><span className="sr-only">Chi tiết</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>{list.map((c) => <CustomerRow key={c.id} c={c} />)}</TableBody>
              </Table>
            ) : (
              <EmptyNote>{q ? 'Không có khách nào khớp với từ tìm kiếm.' : 'Chưa có khách hàng. Duyệt một đăng ký để tạo khách đầu tiên.'}</EmptyNote>
            )}
          </CardContent>
        </Card>
      )}
    </Page>
  )
}

// Các cột ẩn trên điện thoại đều có trong phần chi tiết của từng khách.
const wide = 'max-md:hidden'
const numeric = 'text-right tabular-nums'

function CustomerState({ c }: { c: Customer }) {
  if (c.status === 'suspended') return <StatusBadge tone="bad">Tạm ngừng</StatusBadge>
  if (c.requested_plan) return <StatusBadge tone="warn">{c.request_billed ? 'Chờ thanh toán' : 'Muốn đổi gói'}</StatusBadge>
  if (c.requests_30d) return <StatusBadge tone="ok">Đang dùng</StatusBadge>
  return <StatusBadge>{c.last_request_at ? 'Không dùng 30 ngày' : 'Chưa dùng'}</StatusBadge>
}

function CustomerRow({ c }: { c: Customer }) {
  const { canEdit, planName } = useSession()
  const [open, setOpen] = useState(false)
  const grounded = c.requests_30d ? percent(c.answered_30d, c.requests_30d) : 'Chưa có'
  return (
    <>
      <TableRow>
        <TableCell className="min-w-36 font-medium wrap-anywhere whitespace-normal text-foreground">{c.name}</TableCell>
        <TableCell className={wide}>{planName(c.plan)}</TableCell>
        <TableCell className={`${wide} ${numeric}`}>{count(c.requests_30d)}</TableCell>
        <TableCell className={wide}><Spark values={c.daily} /></TableCell>
        <TableCell className={`${wide} ${numeric}`}>{grounded}</TableCell>
        <TableCell><CustomerState c={c} /></TableCell>
        <TableCell className="text-right">
          <Button variant="ghost" size="icon" aria-expanded={open} aria-controls={`kh-${c.id}`} aria-label={`Chi tiết ${c.name}`} onClick={() => setOpen(!open)}>
            <ChevronDownIcon className="transition-transform group-aria-expanded/button:rotate-180" />
          </Button>
        </TableCell>
      </TableRow>
      <TableRow id={`kh-${c.id}`} hidden={!open} className="hover:bg-transparent">
        <TableCell colSpan={7} className="whitespace-normal">
          <div className="grid gap-6 rounded-lg bg-muted p-4">
            <Facts className="gap-x-8 md:grid md:grid-cols-2" rows={[
              ['Liên hệ', c.contact_name], ['Email', c.email], ['Điện thoại', c.phone], ['Trang web', c.origins.join(', ') || 'Chưa khai'],
              ['Gói', planName(c.plan)], ['Lượt hỏi 30 ngày', count(c.requests_30d)], ['Có căn cứ', grounded],
              ['Hỏi gần nhất', c.last_request_at ? dateTime(c.last_request_at) : 'Chưa có'], ['Tạo lúc', dateTime(c.created_at)],
            ]} />
            <KeyList c={c} />
            {canEdit && <CustomerActions key={c.plan} c={c} />}
          </div>
        </TableCell>
      </TableRow>
    </>
  )
}

/** Máy chủ chỉ lưu bản băm nên chỉ hiện được phần đầu của khóa. */
function KeyList({ c }: { c: Customer }) {
  const { canEdit } = useSession()
  return (
    <div className="grid gap-3">
      <div>
        <h3 className="text-base">Khóa ({c.keys.filter((k) => !k.revoked_at).length} đang dùng được)</h3>
        <p className="text-muted-foreground">Chỉ hiện phần đầu để nhận ra khóa. Khóa đầy đủ chỉ hiện một lần lúc tạo; khách làm mất thì cấp khóa mới.</p>
      </div>
      <ItemGroup className="gap-2">
        {c.keys.map((k) => (
          <Item key={k.id} role="listitem" variant="outline" size="sm" className="bg-card">
            <ItemContent className="min-w-48">
              <ItemTitle className="line-clamp-none flex flex-wrap">
                <code className="font-mono">{k.prefix}…</code>
                <StatusBadge tone={k.revoked_at ? 'default' : 'ok'}>{k.revoked_at ? 'Đã thu hồi' : 'Đang dùng được'}</StatusBadge>
              </ItemTitle>
              <ItemDescription className="line-clamp-none">
                {k.kind === 'sk' ? 'Khóa bí mật, để đăng nhập và gọi API' : 'Khóa công khai, để gắn khung chat'}{k.label && ` (${k.label})`}. Tạo {dateTime(k.created_at)}
                {k.revoked_at ? `, thu hồi ${dateTime(k.revoked_at)}` : k.last_used_at ? `, dùng gần nhất ${dateTime(k.last_used_at)}` : ', chưa dùng'}.
              </ItemDescription>
            </ItemContent>
            {canEdit && !k.revoked_at && (
              <ItemActions><ActionButton variant="destructive" size="sm" label={`Thu hồi khóa ${k.prefix} của ${c.name}`} run={() => revokeKey(c, k)}>Thu hồi</ActionButton></ItemActions>
            )}
          </Item>
        ))}
      </ItemGroup>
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
  toast.success(`Đã thu hồi khóa ${k.prefix}….`)
  await reload()
}

function CustomerActions({ c }: { c: Customer }) {
  const { me, planName, issue } = useSession()
  const [plan, setPlan] = useState(c.plan)
  const url = `/customers/${c.id}`
  const off = c.status === 'suspended'
  return (
    <div className="flex flex-wrap gap-2">
      <NativeSelect aria-label={`Gói của ${c.name}`} value={plan} onChange={(e) => setPlan(e.target.value)} className="bg-background">
        {me.plans.map((p) => <NativeSelectOption key={p.code} value={p.code}>Gói {p.name}</NativeSelectOption>)}
      </NativeSelect>
      <ActionButton variant="outline" run={async () => {
        if (plan === c.plan) return toast.error('Khách đang dùng gói này.')
        if (!(await confirm({ title: `Chuyển ${c.name} sang gói ${planName(plan)} ngay?`, body: 'Gói đổi luôn, không qua hóa đơn.', action: 'Đổi gói' }))) return
        await api('PUT', `${url}/plan`, { plan })
        toast.success(`Đã đổi gói của ${c.name}.`)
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
        toast.success(`${off ? 'Đã mở lại' : 'Đã tạm ngừng'} ${c.name}.`)
        await reload()
      }}>{off ? 'Mở lại' : 'Tạm ngừng'}</ActionButton>
    </div>
  )
}
