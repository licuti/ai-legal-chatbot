import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Empty, Icon } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Card, CardTitle } from '@/components/ui/card'
import { Hint } from '@/components/ui/form'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { UsageChart, UsageHeader, UsageTiles } from '@/components/usage'
import { seconds, viDay } from '@/lib/format'
import { periods } from '@/lib/stats'
import { cn } from '@/lib/utils'
import { keysQuery, usageQuery } from '../lib/api'
import type { ApiKey, Tenant, Usage } from '../lib/types'

const STATUS: Record<string, string> = {
  answered: 'Trả lời có căn cứ', insufficient_basis: 'Chưa đủ căn cứ', needs_clarification: 'Hỏi lại để làm rõ', small_talk: 'Chào hỏi',
  handoff_recommended: 'Nên gặp người tư vấn', llm_error: 'Lỗi tạo câu trả lời', aborted: 'Người hỏi dừng giữa chừng',
}
const REASONS: Record<string, string> = {
  incorrect: 'Sai nội dung', incomplete: 'Thiếu thông tin', unclear: 'Khó hiểu', other: 'Lý do khác', none: 'Không nêu lý do',
}

export function OverviewView({ tenant }: { tenant: Tenant }) {
  const [days, setDays] = useState(30)
  const usage = useQuery(usageQuery(days)).data
  const keys = useQuery(keysQuery).data
  const period = usage && periods(usage.rows, days)
  return (
    <>
      <UsageHeader title="Tổng quan" days={days} onDays={setDays} />
      {period && <UsageTiles {...period} />}
      <div className="grid items-start gap-x-5 wide:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Card>
          <CardTitle>Lượt hỏi mỗi ngày</CardTitle>
          {period && (period.now.sums.total ? (
            <>
              <UsageChart key={days} {...period} />
              <UsageTable rows={usage.rows.filter((r) => r.day >= period.list[0])} />
            </>
          ) : <Empty>Chưa có lượt hỏi nào trong khoảng này. Số liệu xuất hiện ngay sau câu hỏi đầu tiên trên khung chat hoặc API.</Empty>)}
        </Card>
        <div className="min-w-0">
          <Card>
            <CardTitle>Tình trạng khung chat</CardTitle>
            {keys && <Setup tenant={tenant} keys={keys} />}
          </Card>
          <Reasons list={period ? usage.reasons.filter((r) => r.day >= period.list[0]) : []} />
        </div>
      </div>
    </>
  )
}

function UsageTable({ rows }: { rows: Usage['rows'] }) {
  return (
    <details>
      <summary className="py-3 font-medium text-primary">Xem dạng bảng</summary>
      <div className="overflow-x-auto">
        <Table>
          <thead>
            <tr>
              <TableHead>Ngày</TableHead><TableHead>Kết quả</TableHead><TableHead className={numeric}>Số lượt</TableHead>
              <TableHead className={numeric}>Hữu ích</TableHead><TableHead className={numeric}>Chưa tốt</TableHead><TableHead className={numeric}>Thời gian TB</TableHead>
            </tr>
          </thead>
          <tbody>
            {rows.toReversed().map((r) => (
              <tr key={`${r.day} ${r.status}`}>
                <TableCell>{viDay(r.day)}</TableCell><TableCell>{STATUS[r.status] ?? r.status}</TableCell><TableCell className={numeric}>{r.n}</TableCell>
                <TableCell className={numeric}>{r.helpful}</TableCell><TableCell className={numeric}>{r.unhelpful}</TableCell><TableCell className={numeric}>{seconds(r.avg_ms)}</TableCell>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </details>
  )
}

function Setup({ tenant, keys }: { tenant: Tenant; keys: ApiKey[] }) {
  const fields = tenant.fields.filter((f) => f.enabled).map((f) => f.name)
  const ways = Object.keys(tenant.config.handoff)
  const steps = [
    { ok: tenant.origins.length > 0, done: 'Trang web đã khai', note: tenant.origins.join(', '), todo: 'Chưa khai trang web', href: '/dashboard/widget' },
    { ok: keys.some((k) => k.kind === 'pk' && !k.revoked_at), done: 'Đã có khóa công khai', todo: 'Chưa có khóa công khai', href: '/dashboard/widget' },
    { ok: fields.length > 0, done: 'Lĩnh vực đang bật', note: fields.join(', '), todo: 'Chưa bật lĩnh vực nào', href: '/dashboard/cau-tra-loi' },
    { ok: ways.length > 0, done: 'Liên hệ người tư vấn', note: ways.join(', '), todo: 'Chưa có liên hệ người tư vấn', href: '/dashboard/cau-tra-loi' },
  ]
  return (
    <ul>
      {steps.map((s) => (
        <li key={s.done} className="flex items-center gap-3 border-b py-[11px] wrap-anywhere last:border-0 last:pb-0">
          <Icon name={s.ok ? 'check' : 'warn'} className={s.ok ? 'text-ok' : 'text-warn'} />
          <div>
            <b className="text-ink">{s.ok ? s.done : s.todo}</b>
            {s.ok && s.note && <small className="block text-sm text-muted-foreground">{s.note}</small>}
          </div>
          {!s.ok && <a href={s.href} aria-label={`Thêm: ${s.todo}`} className="ml-auto flex-none underline">Thêm</a>}
        </li>
      ))}
    </ul>
  )
}

function Reasons({ list }: { list: Usage['reasons'] }) {
  const sums = new Map<string, number>()
  for (const r of list) sums.set(r.reason, (sums.get(r.reason) ?? 0) + r.n)
  const rows = [...sums].sort((a, b) => b[1] - a[1])
  const total = rows.reduce((n, r) => n + r[1], 0)
  return (
    <Card>
      <div className={cn('flex flex-wrap items-center justify-between gap-3', total > 0 && 'mb-4')}>
        <CardTitle className="mb-0">Khách đánh giá chưa tốt</CardTitle>
        {total > 0 && <Badge variant="warn">{total} lượt</Badge>}
      </div>
      {!total && <Hint className="mt-3">Chưa có đánh giá chưa tốt nào trong khoảng này.</Hint>}
      <ul>
        {rows.map(([reason, n]) => (
          <li key={reason} className="grid grid-cols-[104px_minmax(40px,1fr)_28px] items-center gap-2.5 border-t py-[13px] first:border-0 tab:grid-cols-[130px_minmax(40px,1fr)_34px] tab:gap-3.5">
            <b className="text-ink">{REASONS[reason] ?? reason}</b>
            <div className="h-[9px] overflow-hidden rounded-[5px] bg-[#e6ebf6]"><i className="block h-full bg-primary" style={{ width: `${(n / rows[0][1]) * 100}%` }} /></div>
            <span className={numeric}>{n}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
