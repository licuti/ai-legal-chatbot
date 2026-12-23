import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { count, isoDay, percent, viDay } from '@/lib/format'
import { delta, GROUPS, ratio, type Delta, type GroupId, type Periods, type Sums } from '@/lib/stats'
import { cn } from '@/lib/utils'
import { PageHeader } from './common'
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from './ui/chart'
import { NativeSelect, NativeSelectOption } from './ui/native-select'

/** Đầu trang của mục số liệu: khoảng ngày đang xem và ô chọn 7, 30 hoặc 90 ngày. */
export function UsageHeader({ title, days, onDays }: { title: string; days: number; onDays: (days: number) => void }) {
  const from = new Date()
  from.setDate(from.getDate() - days + 1)
  return (
    <PageHeader title={title} note={`Từ ${viDay(isoDay(from))} đến ${viDay(isoDay(new Date()))}`}>
      <NativeSelect aria-label="Khoảng thời gian" value={days} onChange={(e) => onDays(Number(e.target.value))} className="bg-background">
        {[7, 30, 90].map((n) => <NativeSelectOption key={n} value={n}>{n} ngày qua</NativeSelectOption>)}
      </NativeSelect>
    </PageHeader>
  )
}

export function Spark({ values }: { values: number[] }) {
  return (
    <div aria-hidden="true">
      <LineChart width={92} height={34} data={values.map((v) => ({ v }))} margin={{ top: 3, right: 2, bottom: 3, left: 2 }} accessibilityLayer={false}>
        <Line dataKey="v" type="linear" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </div>
  )
}

/** Hàng ô số liệu, bốn ô một hàng trên màn hình rộng. */
export const Tiles = (props: React.ComponentProps<'div'>) => <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" {...props} />

export function Tile({ label, value, note, values }: { label: string; value: string; note?: string | Delta | null; values?: number[] }) {
  const n = typeof note === 'string' ? { text: note, tone: '' } : note
  return (
    <Card size="sm">
      {/* Điện thoại không vẽ đường nhỏ, nên cũng bỏ cột dành cho nó. */}
      <CardHeader className="max-md:has-data-[slot=card-action]:grid-cols-1">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="font-head text-2xl font-semibold text-foreground group-data-[size=sm]/card:text-2xl">{value}</CardTitle>
        {values && <CardAction className="max-md:hidden"><Spark values={values} /></CardAction>}
      </CardHeader>
      {n && <CardFooter className={cn('text-muted-foreground', n.tone === 'up' && 'font-medium text-ok', n.tone === 'down' && 'font-medium text-destructive')}>{n.text}</CardFooter>}
    </Card>
  )
}

export function UsageTiles({ now, prev, list }: Periods) {
  const n = (s: Sums, g: GroupId) => s[g] ?? 0
  const daily = (g: GroupId | 'total') => list.map((d) => now.byDay[d]?.[g] ?? 0)
  const answered = n(now.sums, 'answered')
  return (
    <Tiles>
      <Tile label="Lượt hỏi" value={count(now.sums.total)} note={delta(now.sums.total, prev.sums.total, '%', true)} values={daily('total')} />
      <Tile label="Có căn cứ" value={percent(answered, now.sums.total)} values={daily('answered')}
        note={delta(ratio(answered, now.sums.total), ratio(n(prev.sums, 'answered'), prev.sums.total), 'điểm', true) ?? `${count(answered)} lượt`} />
      <Tile label="Chuyển người tư vấn" value={count(n(now.sums, 'handoff'))} note={delta(n(now.sums, 'handoff'), n(prev.sums, 'handoff'), '%', null)} values={daily('handoff')} />
      <Tile label="Đánh giá hữu ích" value={percent(now.helpful, now.votes)} note={now.votes ? `${now.helpful} trên ${now.votes} đánh giá` : 'Chưa có đánh giá'} />
    </Tiles>
  )
}

const CONFIG = Object.fromEntries(GROUPS.map((g) => [g.id, { label: g.name }]))

/** Biểu đồ cột theo ngày, kèm chú giải các nhóm kết quả có trong kỳ. */
export function UsageChart({ now, list }: Pick<Periods, 'now' | 'list'>) {
  // Ngày tính theo múi giờ máy chủ nên có thể lệch một ngày so với máy này: không bỏ sót dữ liệu.
  const days = [...new Set([...list, ...Object.keys(now.byDay)])].sort()
  const shown = GROUPS.filter((g) => now.sums[g.id])
  const data = days.map((day) => ({ day, ...Object.fromEntries(shown.map((g) => [g.id, now.byDay[day]?.[g.id] ?? 0])) }))
  return (
    <ChartContainer config={CONFIG} className="aspect-auto h-72 w-full">
      <BarChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={(d: string) => viDay(d).slice(0, 5)} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
        <ChartTooltip content={<ChartTooltipContent className="min-w-52" labelFormatter={(d) => viDay(String(d))} />} />
        <ChartLegend itemSorter={null} content={<ChartLegendContent className="flex-wrap gap-y-1" />} />
        {shown.map((g) => <Bar key={g.id} dataKey={g.id} stackId="n" fill={g.color} maxBarSize={30} isAnimationActive={false} />)}
      </BarChart>
    </ChartContainer>
  )
}
