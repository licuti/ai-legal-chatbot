import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { isoDay } from '@/lib/format'
import { App } from './app'
import { saveKey } from './lib/api'
import { snippet, textOn } from './lib/snippet'

const KEY = 'sk_live_thu'
let data: Record<string, any>
let calls: { method: string; path: string; body: unknown; key: string }[]
let replies: Record<string, { status: number; body?: unknown }>

beforeEach(() => {
  calls = []
  replies = {}
  sessionStorage.clear()
  saveKey(KEY)
  const today = isoDay(new Date())
  data = {
    '': {
      id: 't1', name: 'Công ty A', status: 'active', can_customize: true, origins: ['https://a.example'], config: { tone: 'lịch sự', disclaimer: null, handoff: { Hotline: '0900' } },
      fields: [{ code: 'lao_dong', name: 'Lao động', status: 'experimental', enabled: true }, { code: 'dat_dai', name: 'Đất đai', status: 'not_available', enabled: false }],
    },
    '/keys': { keys: [
      { id: 'k1', kind: 'sk', prefix: 'sk_live_aaaa', label: '', last_used_at: null, revoked_at: null, current: true },
      { id: 'k2', kind: 'sk', prefix: 'sk_live_bbbb', label: 'Cũ', last_used_at: null, revoked_at: null, current: false },
    ] },
    '/billing': {
      plan: 'trial', prices_provisional: true, questions_today: { used: 12, limit: 50 }, requested_plan: null, bank: { bank: 'NH Mẫu', account: '000111', holder: 'CTY MAU' },
      plans: [{ code: 'trial', name: 'Dùng thử', price_vnd_month: 0, summary: 'a', daily_questions: 50 }, { code: 'widget', name: 'Cơ bản', price_vnd_month: 990000, summary: 'b', daily_questions: 300 }],
      invoices: [{ code: 'HD-1', plan: 'widget', amount_vnd: 990000, status: 'unpaid', due_on: '2020-01-01', paid_at: null }],
    },
    '/usage': {
      rows: [{ day: today, status: 'answered', n: 7, helpful: 2, unhelpful: 3, avg_ms: 1500 }],
      reasons: [{ day: today, reason: 'incorrect', n: 2 }, { day: today, reason: 'unclear', n: 1 }],
    },
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = url.replace('/v1/tenant', '')
    const method = init.method!
    const key = (init.headers as Record<string, string>).Authorization
    if (method !== 'GET') calls.push({ method, path, key, body: init.body ? JSON.parse(init.body as string) : undefined })
    if (path === '/config') return new Response(init.body as string)
    const custom = replies[`${method} ${path}`]
    return new Response(JSON.stringify(custom?.body ?? data[path.split('?')[0]] ?? {}), { status: custom?.status ?? 200 })
  }))
})

const user = userEvent.setup()
const go = async (name: string) => user.click(within(await screen.findByRole('navigation')).getByRole('link', { name }))
const dialog = () => screen.findByRole('alertdialog')
const sent = () => calls.map(({ method, path, body }) => ({ method, path, body }))

it('chỉ nhận khóa bí mật khi đăng nhập, rồi gửi đúng khóa đó', async () => {
  saveKey(null)
  render(<App />)
  const input = screen.getByLabelText('Khóa bí mật')
  await user.type(input, 'pk_live_x')
  await user.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  await screen.findByText(/^Cần khóa bí mật/)
  expect(fetch).not.toHaveBeenCalled()
  await user.clear(input)
  await user.type(input, `  ${KEY} `)
  await user.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  await screen.findByText('Công ty A')
  expect(vi.mocked(fetch).mock.calls[0][1]!.headers).toMatchObject({ Authorization: `Bearer ${KEY}` })
  expect(sessionStorage.getItem('legal_dash_sk')).toBe(KEY)
})

it('khóa sai thì báo rõ và không giữ khóa lại', async () => {
  replies['GET '] = { status: 401 }
  render(<App />)
  await screen.findByText('Khóa không hợp lệ hoặc đã bị thu hồi.')
  screen.getByLabelText('Khóa bí mật')
  expect(sessionStorage.getItem('legal_dash_sk')).toBeNull()
})

it('khóa bị thu hồi giữa chừng thì về trang đăng nhập và xóa khóa', async () => {
  render(<App />)
  await go('Khung chat')
  replies['POST /origins'] = { status: 401 }
  await user.type(screen.getByLabelText('Địa chỉ trang web mới'), 'https://b.example')
  await user.click(screen.getByRole('button', { name: 'Thêm trang web' }))
  await screen.findByLabelText('Khóa bí mật')
  expect(sessionStorage.getItem('legal_dash_sk')).toBeNull()
  await screen.findByText(/đã bị thu hồi/)
  expect(screen.queryByText('Công ty A')).toBeNull()
})

it('lưu kênh liên hệ, bỏ dòng còn thiếu', async () => {
  render(<App />)
  await go('Câu trả lời')
  await user.click(screen.getByRole('button', { name: 'Thêm kênh' }))
  await user.type(screen.getAllByLabelText('Tên kênh')[1], 'Zalo')
  await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
  await waitFor(() => expect(sent()).toEqual([{ method: 'PUT', path: '/config', body: { tone: 'lịch sự', disclaimer: '', handoff: { Hotline: '0900' } } }]))
})

it('gói không có phong thái riêng thì báo trước khi nhập', async () => {
  data[''].can_customize = false
  render(<App />)
  await go('Câu trả lời')
  screen.getByText(/chưa đặt được nội dung mới/)
})

it('trang gói nêu số câu đã dùng, hết lượt thì nói rõ', async () => {
  data['/billing'].questions_today = { used: 50, limit: 50 }
  render(<App />)
  await go('Gói và hóa đơn')
  screen.getByText('50/50 câu')
  screen.getByText('Hết lượt')
  screen.getByText('Tối đa 300 câu hỏi mỗi ngày')
})

it('không cho tắt hết lĩnh vực, không bật được lĩnh vực chưa mở', async () => {
  render(<App />)
  await go('Câu trả lời')
  const locked = screen.getByRole('checkbox', { name: /Đất đai/ })
  expect(locked.getAttribute('aria-disabled')).toBe('true')
  await user.click(locked)
  expect(locked.getAttribute('aria-checked')).toBe('false')
  await user.click(screen.getByRole('checkbox', { name: /Lao động/ }))
  await user.click(screen.getByRole('button', { name: 'Lưu lĩnh vực' }))
  await screen.findByText(/ít nhất một lĩnh vực/)
  expect(calls).toEqual([])
})

it('hỏi lại trước khi xóa trang web hoặc thu hồi khóa, và không có nút thu hồi khóa đang dùng', async () => {
  render(<App />)
  await go('Khung chat')
  await user.click(screen.getByRole('button', { name: 'Xóa https://a.example' }))
  await user.click(within(await dialog()).getByRole('button', { name: 'Không' }))
  expect(calls).toEqual([])
  await go('Khóa và API')
  expect(screen.queryByRole('button', { name: 'Thu hồi khóa sk_live_aaaa' })).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'Thu hồi khóa sk_live_bbbb' }))
  await user.click(within(await dialog()).getByRole('button', { name: 'Thu hồi khóa' }))
  await waitFor(() => expect(sent()).toEqual([{ method: 'DELETE', path: '/keys/k2', body: undefined }]))
})

it('khóa công khai vừa tạo được điền vào mã nhúng, chuyển mục không mất chữ đang nhập', async () => {
  replies['POST /keys'] = { status: 201, body: { key: 'pk_live_moi' } }
  render(<App />)
  await go('Khung chat')
  await user.type(screen.getByLabelText('Tên khung chat'), 'Hỏi "luật"')
  const code = () => (screen.getByLabelText(/Dán đoạn này/) as HTMLTextAreaElement).value
  expect(code()).toContain('pk_live_...')
  expect(screen.queryByRole('button', { name: /Sao chép mã nhúng/ })).toBeNull()
  await go('Khóa và API')
  await user.click(screen.getByRole('button', { name: 'Tạo khóa' }))
  await screen.findByText('pk_live_moi')
  await go('Khung chat')
  expect(code()).toContain('data-key="pk_live_moi" data-title="Hỏi &quot;luật&quot;"')
  screen.getByRole('button', { name: /Sao chép mã nhúng/ })
})

it('tổng quan nêu lý do chưa tốt và việc còn thiếu; hóa đơn quá hạn có thông tin chuyển khoản', async () => {
  render(<App />)
  await screen.findByText('3 lượt')
  screen.getByText('Chưa có khóa công khai')
  screen.getByText('Sai nội dung')
  await go('Gói và hóa đơn')
  const invoice = screen.getByRole('region', { name: 'Hóa đơn HD-1' })
  within(invoice).getByText('Quá hạn')
  within(invoice).getByText('000111')
  await user.click(screen.getByRole('button', { name: 'Yêu cầu gói Cơ bản' }))
  await waitFor(() => expect(sent()).toEqual([{ method: 'POST', path: '/billing/plan-request', body: { plan: 'widget' } }]))
})

it('mã nhúng chỉ ghi phần khác mặc định và không cho chữ thoát khỏi thuộc tính', () => {
  const look = { title: '', welcome: '', color: '#1a4fcf', side: 'right' as const }
  expect(snippet('https://x', 'pk_1', look)).toBe('<script src="https://x/widget.js" data-key="pk_1" async></script>')
  expect(snippet('https://x', 'pk_1', { title: '"><b>&', welcome: 'a\n  b', color: '#000000', side: 'left' }))
    .toBe('<script src="https://x/widget.js" data-key="pk_1" data-title="&quot;>&lt;b>&amp;" data-welcome="a b" data-color="#000000" data-position="left" async></script>')
  expect([textOn('#1a4fcf'), textOn('#ffee00')]).toEqual(['#fff', '#111827'])
})

const current = async () => within(await screen.findByRole('navigation')).getByRole('link', { current: 'page' }).textContent

it('mở thẳng địa chỉ con vào đúng mục, nút lùi quay về mục trước', async () => {
  history.replaceState(null, '', '/dashboard/khoa-api')
  render(<App />)
  expect(await current()).toBe('Khóa và API')
  await go('Khung chat')
  expect(location.pathname).toBe('/dashboard/widget')
  history.back()
  await waitFor(async () => expect(await current()).toBe('Khóa và API'))
})

it('liên kết cũ có dấu # được đổi sang địa chỉ mới, địa chỉ lạ thì về mục đầu', async () => {
  history.replaceState(null, '', '/dashboard#thanh-toan')
  const { unmount } = render(<App />)
  expect(await current()).toBe('Gói và hóa đơn')
  expect(location.pathname + location.hash).toBe('/dashboard/thanh-toan')
  unmount()
  history.replaceState(null, '', '/dashboard/khong-co')
  render(<App />)
  expect(await current()).toBe('Tổng quan')
})
