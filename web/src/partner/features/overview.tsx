import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ChevronDownIcon, CircleCheckIcon, TriangleAlertIcon } from 'lucide-react'
import { EmptyNote, Page } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item'
import { Progress, ProgressLabel, ProgressValue } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
    <Page>
      <UsageHeader title="Tổng quan" days={days} onDays={setDays} />
      {period && <UsageTiles {...period} />}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader><CardTitle><h2>Lượt hỏi mỗi ngày</h2></CardTitle></CardHeader>
          <CardContent>
            {period && (period.now.sums.total ? (
              <>
                <UsageChart key={days} {...period} />
                <UsageTable rows={usage.rows.filter((r) => r.day >= period.list[0])} />
              </>
            ) : <EmptyNote>Chưa có lượt hỏi nào trong khoảng này. Số liệu xuất hiện ngay sau câu hỏi đầu tiên trên khung chat hoặc API.</EmptyNote>)}
          </CardContent>
        </Card>
        <div className="grid gap-6">
          <Card>
            <CardHeader><CardTitle><h2>Tình trạng khung chat</h2></CardTitle></CardHeader>
            <CardContent>{keys && <Setup tenant={tenant} keys={keys} />}</CardContent>
          </Card>
          <Reasons list={period ? usage.reasons.filter((r) => r.day >= period.list[0]) : []} />
        </div>
      </div>
    </Page>
  )
}

const numeric = 'text-right tabular-nums'

function UsageTable({ rows }: { rows: Usage['rows'] }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2.5 self-start" />}>Xem dạng bảng<ChevronDownIcon className="group-aria-expanded/button:rotate-180" /></CollapsibleTrigger>
      <CollapsibleContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ngày</TableHead><TableHead>Kết quả</TableHead><TableHead className={numeric}>Số lượt</TableHead>
              <TableHead className={numeric}>Hữu ích</TableHead><TableHead className={numeric}>Chưa tốt</TableHead><TableHead className={numeric}>Thời gian TB</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.toReversed().map((r) => (
              <TableRow key={`${r.day} ${r.status}`}>
                <TableCell>{viDay(r.day)}</TableCell><TableCell>{STATUS[r.status] ?? r.status}</TableCell><TableCell className={numeric}>{r.n}</TableCell>
                <TableCell className={numeric}>{r.helpful}</TableCell><TableCell className={numeric}>{r.unhelpful}</TableCell><TableCell className={numeric}>{seconds(r.avg_ms)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CollapsibleContent>
    </Collapsible>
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
    <ItemGroup className="gap-0">
      {steps.map((s) => (
        <Item key={s.done} role="listitem" size="sm" className="flex-nowrap px-0">
          <ItemMedia variant="icon" className={s.ok ? 'text-ok' : 'text-warn'}>{s.ok ? <CircleCheckIcon /> : <TriangleAlertIcon />}</ItemMedia>
          <ItemContent>
            <ItemTitle>{s.ok ? s.done : s.todo}</ItemTitle>
            {s.ok && s.note && <ItemDescription className="wrap-anywhere">{s.note}</ItemDescription>}
          </ItemContent>
          {!s.ok && <ItemActions><a href={s.href} aria-label={`Thêm: ${s.todo}`} className={buttonVariants({ variant: 'outline', size: 'sm', className: 'text-foreground' })}>Thêm</a></ItemActions>}
        </Item>
      ))}
    </ItemGroup>
  )
}

function Reasons({ list }: { list: Usage['reasons'] }) {
  const sums = new Map<string, number>()
  for (const r of list) sums.set(r.reason, (sums.get(r.reason) ?? 0) + r.n)
  const rows = [...sums].sort((a, b) => b[1] - a[1])
  const total = rows.reduce((n, r) => n + r[1], 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Khách đánh giá chưa tốt</h2></CardTitle>
        {total > 0 && <CardAction><StatusBadge tone="warn">{total} lượt</StatusBadge></CardAction>}
      </CardHeader>
      <CardContent className={cn(total > 0 && 'gap-5')}>
        {!total && <p className="text-muted-foreground">Chưa có đánh giá chưa tốt nào trong khoảng này.</p>}
        {rows.map(([reason, n]) => (
          <Progress key={reason} value={n} max={total} getAriaValueText={() => `${n} lượt`}>
            <ProgressLabel>{REASONS[reason] ?? reason}</ProgressLabel>
            <ProgressValue>{() => n}</ProgressValue>
          </Progress>
        ))}
      </CardContent>
    </Card>
  )
}
