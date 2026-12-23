import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { EmptyNote, Page } from '@/components/common'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { UsageChart, UsageHeader, UsageTiles } from '@/components/usage'
import { overviewQuery } from '@/admin/lib/api'
import { count, percent, seconds } from '@/lib/format'
import { periods } from '@/lib/stats'
import type { Overview } from '@/admin/lib/types'

export function StatsView() {
  const [days, setDays] = useState(30)
  const data = useQuery(overviewQuery(days)).data
  return (
    <Page>
      <UsageHeader title="Thống kê" days={days} onDays={setDays} />
      {data && <Stats key={days} data={data} days={days} />}
    </Page>
  )
}

const numeric = 'text-right tabular-nums'

function Stats({ data, days }: { data: Overview; days: number }) {
  const period = periods(data.rows, days)
  return (
    <>
      <UsageTiles {...period} />
      <Card>
        <CardHeader><CardTitle><h2>Lượt hỏi của mọi khách</h2></CardTitle></CardHeader>
        <CardContent>{period.now.sums.total ? <UsageChart {...period} /> : <EmptyNote>Chưa có lượt hỏi nào trong khoảng này.</EmptyNote>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle><h2>Khách hỏi nhiều nhất</h2></CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Khách hàng</TableHead><TableHead className={numeric}>Lượt hỏi</TableHead><TableHead className={numeric}>Có căn cứ</TableHead><TableHead className={numeric}>Thời gian TB</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {data.top.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="min-w-32 font-medium whitespace-normal text-foreground">{r.name}</TableCell>
                  <TableCell className={numeric}>{count(r.n)}</TableCell>
                  <TableCell className={numeric}>{percent(r.answered, r.n)}</TableCell>
                  <TableCell className={numeric}>{seconds(r.avg_ms)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}
