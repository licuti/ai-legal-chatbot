import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Empty } from '@/components/common'
import { Card, CardTitle } from '@/components/ui/card'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { UsageChart, UsageHeader, UsageTiles } from '@/components/usage'
import { overviewQuery } from '@/admin/lib/api'
import { count, percent, seconds } from '@/lib/format'
import { periods } from '@/lib/stats'
import type { Overview } from '@/admin/lib/types'

export function StatsView() {
  const [days, setDays] = useState(30)
  const data = useQuery(overviewQuery(days)).data
  return (
    <>
      <UsageHeader title="Thống kê" days={days} onDays={setDays} />
      {data && <Stats key={days} data={data} days={days} />}
    </>
  )
}

function Stats({ data, days }: { data: Overview; days: number }) {
  const period = periods(data.rows, days)
  return (
    <>
      <UsageTiles {...period} />
      <Card>
        <CardTitle>Lượt hỏi của mọi khách</CardTitle>
        {period.now.sums.total ? (
          <UsageChart {...period} />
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
