import { describe, expect, it } from 'vitest'
import { aiAlerts } from '@/admin/features/ai'
import { decimal, decimalText } from './format'
import { nearby, positionOf, reviewRows } from '@/admin/lib/law-review'
import { delta, periods } from './stats'
import { buildTasks } from '@/admin/lib/tasks'
import type { AiConfig, AiOverview, Customer, Finding, Invoice, Signup } from '@/admin/lib/types'

const row = (day: string, status: string, n: number) => ({ day, status, n, helpful: 1, unhelpful: 0 })

describe('thống kê', () => {
  const today = new Date(2026, 11, 23)
  it('chia đúng hai kỳ liền nhau và bỏ ngày cũ hơn', () => {
    const p = periods([row('2026-12-23', 'answered', 3), row('2026-12-17', 'la_gi_do', 2), row('2026-12-16', 'answered', 5), row('2026-12-09', 'answered', 9)], 7, today)
    expect(p.list).toHaveLength(7)
    expect([p.list[0], p.list[6]]).toEqual(['2026-12-17', '2026-12-23'])
    expect(p.now.sums).toEqual({ total: 5, answered: 3, failed: 2 }) // trạng thái lạ tính là lỗi
    expect(p.prev.sums.total).toBe(5)
    expect(p.now.votes).toBe(2)
  })
  it('so với kỳ trước', () => {
    expect(delta(15, 10, '%', true)).toEqual({ text: 'Tăng 50% so với kỳ trước', tone: 'up' })
    expect(delta(0.5, 0.6, 'điểm', true)).toEqual({ text: 'Giảm 10 điểm so với kỳ trước', tone: 'down' })
    expect(delta(5, 0, '%', true)).toBeNull()
    expect(delta(5, 4, '%', null)?.tone).toBe('')
  })
})

it('đọc số thập phân kiểu Việt Nam', () => {
  expect([decimal(' 0,5 '), decimal(''), decimal('abc')]).toEqual([0.5, null, NaN])
  expect([decimalText(0.5), decimalText(null)]).toEqual(['0,5', ''])
})

it('hàng việc: quá hạn lên đầu, bỏ việc đã xong và yêu cầu đã lập hóa đơn', () => {
  const inv = (code: string, status: string, overdue: boolean) => ({ code, status, overdue, customer: 'A', amount_vnd: 1, created_at: '' }) as Invoice
  const cus = (id: string, request_billed: boolean) => ({ id, name: id, plan: 'trial', requested_plan: 'api', request_billed }) as Customer
  const tasks = buildTasks(
    [inv('1', 'unpaid', false), inv('2', 'paid', true), inv('3', 'unpaid', true)],
    [{ id: 's', status: 'pending', email: 'a@b.vn' }, { id: 'x', status: 'approved' }] as Signup[],
    [cus('c', false), cus('d', true)], (c) => c)
  expect(tasks.map((t) => t.id)).toEqual(['hd:3', 'hd:1', 'dk:s', 'dg:c'])
})

describe('rà soát văn bản luật', () => {
  const f = (id: number, level: Finding['level'], more: Partial<Finding> = {}) =>
    ({ id, level, kind: 'typo', article: '', quote: '', suggestion: '', reason: 'r', source: 'ai', can_accept: false, ...more })
  const articles = [{ article: '1', text: 'Điều 1. A', path: [] }, { article: '2', text: 'Điều 2. B', path: [] }, { article: '2', text: 'Điều 2. C', path: [] }]
  it('gói các chỗ sửa dấu nằm sau mục bắt buộc', () => {
    expect(reviewRows([f(1, 'must'), f(2, 'check'), f(3, 'safe'), f(4, 'safe')]).map((r) => r.id)).toEqual(['f1', 'safe', 'f2'])
  })
  it('hai Điều trùng số thì lấy Điều có câu được trích', () => {
    expect(positionOf(articles, f(1, 'must', { article: '2', quote: 'C' }))).toBe(2)
    expect(positionOf(articles, f(1, 'must', { article: '2', quote: 'không có' }))).toBe(1)
    expect(positionOf(articles, f(1, 'must'))).toBe(-1)
  })
  it('tìm các Điều được nhắc trong cảnh báo', () => {
    expect(nearby(articles, 'Thiếu Điều 9 sau Điều 1, trước Điều 1')).toEqual([0])
  })
})

it('cảnh báo chi phí AI', () => {
  const base = {
    active: 'env', previous: null, backup: null, monthly_limit_usd: 10, warn_percent: 80, spent_usd: 8,
    env: { id: 'env', label: 'm', price_in: null } as AiConfig, configs: [], usage: [],
  } satisfies AiOverview
  expect(aiAlerts(base).map((a) => !!a.counts)).toEqual([true, false]) // gần giới hạn; thiếu đơn giá thì chỉ nhắc
  expect(aiAlerts({ ...base, spent_usd: 10 })[0].bad).toBe(true)
  expect(aiAlerts({ ...base, monthly_limit_usd: null })).toEqual([])
})
