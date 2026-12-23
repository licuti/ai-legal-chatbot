import { isoDay } from './format'

export type UsageRow = { day: string; status: string; n: number; helpful: number; unhelpful: number }

// Màu gắn cố định với từng nhóm kết quả, không đổi theo thứ hạng.
export const GROUPS = [
  { id: 'answered', name: 'Trả lời có căn cứ', color: 'var(--chart-1)', statuses: ['answered'] },
  { id: 'nobasis', name: 'Chưa đủ căn cứ', color: 'var(--chart-2)', statuses: ['insufficient_basis'] },
  { id: 'clarify', name: 'Hỏi lại để làm rõ', color: 'var(--chart-3)', statuses: ['needs_clarification'] },
  { id: 'smalltalk', name: 'Chào hỏi', color: 'var(--chart-4)', statuses: ['small_talk'] },
  { id: 'handoff', name: 'Nên gặp người tư vấn', color: 'var(--chart-5)', statuses: ['handoff_recommended'] },
  { id: 'failed', name: 'Lỗi hoặc bị dừng', color: 'var(--chart-6)', statuses: [] as string[] },
] as const
export type GroupId = (typeof GROUPS)[number]['id']
const groupOf = (status: string): GroupId => GROUPS.find((g) => (g.statuses as readonly string[]).includes(status))?.id ?? 'failed'

export type Sums = { total: number } & Partial<Record<GroupId, number>>
export type Period = { sums: Sums; byDay: Record<string, Sums>; helpful: number; votes: number }

function add(s: Sums, g: GroupId, n: number) {
  s.total += n
  s[g] = (s[g] ?? 0) + n
}

export function lastDays(days: number, today = new Date()): string[] {
  return Array.from({ length: days }, (_, i) =>
    isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i))))
}

/** Gộp số liệu theo kỳ: `rows` phủ hai kỳ liền nhau, mỗi kỳ `days` ngày lịch, để so kỳ này với kỳ trước. */
export function periods(rows: UsageRow[], days: number, today = new Date()) {
  const both = lastDays(days * 2, today)
  const list = both.slice(days)
  const blank = (): Period => ({ sums: { total: 0 }, byDay: {}, helpful: 0, votes: 0 })
  const now = blank()
  const prev = blank()
  for (const r of rows) {
    if (r.day < both[0]) continue
    const p = r.day >= list[0] ? now : prev
    const g = groupOf(r.status)
    add(p.sums, g, r.n)
    add((p.byDay[r.day] ??= { total: 0 }), g, r.n)
    p.helpful += r.helpful
    p.votes += r.helpful + r.unhelpful
  }
  return { now, prev, list }
}

export type Periods = ReturnType<typeof periods>

export type Delta = { text: string; tone: 'up' | 'down' | '' }
/** So với kỳ trước. `goodUp`: tăng là tốt (true), xấu (false) hoặc không đánh giá (null). */
export function delta(now: number | null, prev: number | null, unit: '%' | 'điểm', goodUp: boolean | null): Delta | null {
  if (now === null || prev === null || (unit === '%' && !prev)) return null
  const d = unit === '%' ? Math.round(((now - prev) / prev) * 100) : Math.round(now * 100) - Math.round(prev * 100)
  if (!d) return { text: 'Bằng kỳ trước', tone: '' }
  return {
    text: `${d > 0 ? 'Tăng' : 'Giảm'} ${Math.abs(d)}${unit === '%' ? '%' : ' điểm'} so với kỳ trước`,
    tone: goodUp === null ? '' : d > 0 === goodUp ? 'up' : 'down',
  }
}
export const ratio = (a: number, b: number) => (b ? a / b : null)
