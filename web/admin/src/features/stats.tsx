import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Empty, PageHeader, Tile, Tiles } from '@/components/common'
import { Card, CardTitle } from '@/components/ui/card'
import { Hint, NativeSelect } from '@/components/ui/form'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { overviewQuery } from '@/lib/api'
import { count, isoDay, percent, seconds, viDay } from '@/lib/format'
import { delta, GROUPS, periods, ratio, type GroupId, type Sums } from '@/lib/stats'
import type { Overview } from '@/lib/types'
import { cn } from '@/lib/utils'

export function StatsView() {
  const [days, setDays] = useState(30)
  const data = useQuery(overviewQuery(days)).data
  const from = new Date()
  from.setDate(from.getDate() - days + 1)
  return (
    <>
      <PageHeader title="Thống kê" note={`Từ ${viDay(isoDay(from))} đến ${viDay(isoDay(new Date()))}`}>
        <NativeSelect aria-label="Khoảng thời gian" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-auto">
          <option value={7}>7 ngày qua</option><option value={30}>30 ngày qua</option><option value={90}>90 ngày qua</option>
        </NativeSelect>
      </PageHeader>
      {data && <Stats key={days} data={data} days={days} />}
    </>
  )
}

function Stats({ data, days }: { data: Overview; days: number }) {
  const { now, prev, list } = periods(data.rows, days)
  const n = (s: Sums, g: GroupId) => s[g] ?? 0
  const daily = (g: GroupId | 'total') => list.map((d) => now.byDay[d]?.[g] ?? 0)
  const answered = n(now.sums, 'answered')
  return (
    <>
      <Tiles>
        <Tile label="Lượt hỏi" value={count(now.sums.total)} note={delta(now.sums.total, prev.sums.total, '%', true)} values={daily('total')} />
        <Tile label="Có căn cứ" value={percent(answered, now.sums.total)} values={daily('answered')}
          note={delta(ratio(answered, now.sums.total), ratio(n(prev.sums, 'answered'), prev.sums.total), 'điểm', true) ?? `${count(answered)} lượt`} />
        <Tile label="Chuyển người tư vấn" value={count(n(now.sums, 'handoff'))} note={delta(n(now.sums, 'handoff'), n(prev.sums, 'handoff'), '%', null)} values={daily('handoff')} />
        <Tile label="Đánh giá hữu ích" value={percent(now.helpful, now.votes)} note={now.votes ? `${now.helpful} trên ${now.votes} đánh giá` : 'Chưa có đánh giá'} />
      </Tiles>
      <Card>
        <CardTitle>Lượt hỏi của mọi khách</CardTitle>
        {now.sums.total ? (
          <>
            <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
              {GROUPS.filter((g) => now.sums[g.id]).map((g) => <li key={g.id}><i className={cn('mr-[7px] inline-block size-[11px] rounded-[3px]', g.color)} />{g.name}</li>)}
            </ul>
            <Chart byDay={now.byDay} list={list} />
          </>
        ) : <Empty>Chưa có lượt hỏi nào trong khoảng này.</Empty>}
      </Card>
      <Card>
        <CardTitle>Khách hỏi nhiều nhất</CardTitle>
        <div className="overflow-x-auto">
          <Table>
            <thead><tr><TableHead>Khách hàng</TableHead><TableHead className={numeric}>Lượt hỏi</TableHead><TableHead className={numeric}>Có căn cứ</TableHead><TableHead className={numeric}>Thời gian TB</TableHead></tr></thead>
            <tbody>
              {data.top.map((r, i) => (
                <tr key={i}>
                  <TableCell className="max-tab:min-w-[130px] max-tab:whitespace-normal"><b>{r.name}</b></TableCell>
                  <TableCell className={numeric}>{count(r.n)}</TableCell>
                  <TableCell className={numeric}>{percent(r.answered, r.n)}</TableCell>
                  <TableCell className={numeric}>{seconds(r.avg_ms)}</TableCell>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>
    </>
  )
}

function Chart({ byDay, list }: { byDay: Record<string, Sums>; list: string[] }) {
  const [day, setDay] = useState('')
  // Ngày tính theo múi giờ máy chủ nên có thể lệch một ngày so với máy này: không bỏ sót dữ liệu.
  const all = [...new Set([...list, ...Object.keys(byDay)])].sort()
  const max = Math.max(1, ...Object.values(byDay).map((v) => v.total))
  const v = byDay[day]
  const tip = !day
    ? `Từ ${viDay(all[0])} đến ${viDay(all[all.length - 1])}. Chọn từng cột để xem chi tiết.`
    : `${viDay(day)}: ${v ? `${v.total} lượt (${GROUPS.filter((g) => v[g.id]).map((g) => `${g.name.toLowerCase()} ${v[g.id]}`).join(', ')})` : 'không có lượt hỏi'}`
  return (
    <div aria-hidden="true">
      <div onMouseLeave={() => setDay('')} className="relative flex h-[210px] items-end gap-0.5 border-b border-b-input nav:gap-[3px]">
        <span className="absolute inset-x-0 top-0 border-t" /><span className="absolute inset-x-0 top-1/2 border-t" />
        <span className="absolute top-0 left-0 z-1 -translate-y-1/2 bg-card pr-1.5 text-[13px] leading-none text-muted-foreground">{max}</span>
        {all.map((d) => (
          <div key={d} data-day={d} onMouseEnter={() => setDay(d)} onClick={() => setDay(d)}
            className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 hover:bg-primary/8">
            {GROUPS.toReversed().map((g) => byDay[d]?.[g.id] && (
              <i key={g.id} className={cn('min-h-0.5 w-full max-w-[30px] flex-none first:rounded-t', g.color)} style={{ height: `calc(${(byDay[d][g.id]! / max) * 100}% - 2px)` }} />
            ))}
          </div>
        ))}
      </div>
      <Hint className="mt-2 mb-3 min-h-[22px]">{tip}</Hint>
    </div>
  )
}
