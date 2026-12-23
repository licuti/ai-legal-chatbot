import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { App } from './app'

const plans = [{ code: 'trial', name: 'Dùng thử', price_vnd_month: 0 }, { code: 'widget', name: 'Cơ bản', price_vnd_month: 990000 }]
const at = '2026-12-20T03:00:00Z'
let role: string
let data: Record<string, unknown>
let calls: { method: string; path: string; body: unknown }[]
let replies: Record<string, { status?: number; body: unknown }>

const upload = {
  id: 'u1', filename: 'luat.txt', title: 'Luật Thử', doc_number: '1/2099', doc_type: 'luat', effective_from: '2099-01-01', fields: ['lao_dong'],
  source_url: '', source_quality: 'official_text', status: 'draft', uploaded_by: 'chu', created_at: at, review_status: 'done', review_done: 1, review_total: 1,
  articles: [{ article: '1', text: 'Điều 1. <img src=x onerror=alert(1)>\nNội dung', path: [] }], other_versions: [],
  findings: [{ id: 7, source: 'machine', level: 'must', kind: 'junk', article: '1', quote: 'Nội dung', suggestion: '', reason: 'Có ký tự lạ', can_accept: false }],
}

beforeEach(() => {
  role = 'owner'
  calls = []
  replies = {}
  data = {
    '/signups': { signups: [{ id: 's1', org_name: 'Công ty Mới', contact_name: 'An', email: 'an@example.com', phone: '', website: '', fields: ['Lao động'], note: '', status: 'pending', created_at: at }] },
    '/customers': { customers: [{ id: 'c1', name: 'Công ty A', status: 'active', plan: 'trial', created_at: at, contact_name: 'Bình', email: 'a@example.com', phone: '', requested_plan: 'widget', request_billed: false, origins: [], requests_30d: 0, answered_30d: 0, last_request_at: null, daily: [0, 0],
      keys: [{ id: 'k1', kind: 'sk', prefix: 'sk_live_abcd', label: '', created_at: at, last_used_at: null, revoked_at: null }] }] },
    '/invoices': { invoices: [{ code: 'HD-1', plan: 'widget', amount_vnd: 990000, status: 'unpaid', due_on: '2026-12-01', paid_at: null, created_at: at, overdue: true, customer: 'Công ty B' }] },
    '/log': { log: [{ username: 'chu', action: 'set_plan', target: 'Công ty A: widget', created_at: at }] },
    '/laws': { documents: [], drafts: [{ id: 'u1', filename: 'luat.txt', title: 'Luật Thử', doc_number: '1/2099', review_status: 'done', open_findings: 1 }], fields: [{ code: 'lao_dong', name: 'Lao động' }], doc_types: [{ code: 'luat', name: 'Luật' }] },
    '/laws/uploads/u1': upload,
    '/ai': { active: 'env', previous: null, backup: null, monthly_limit_usd: null, warn_percent: 80, spent_usd: 0, usage: [], configs: [],
      env: { id: 'env', label: 'mo-hinh', provider: 'other', base_url: 'https://a.example/v1', model: 'mo-hinh', key_hint: '9999', timeout_seconds: 60, max_tokens: 4000, reasoning_effort: '', price_in: null, price_out: null } },
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = url.replace('/v1/admin', '')
    const method = init.method!
    if (method !== 'GET') calls.push({ method, path, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body })
    const custom = replies[`${method} ${path}`]
    const body = custom?.body ?? (path === '/me' ? { username: 'chu', role, plans } : path.startsWith('/overview') ? { rows: [], top: [] } : (data[path] ?? { ok: true }))
    return new Response(JSON.stringify(body), { status: custom?.status ?? 200 })
  }))
})

const user = userEvent.setup()
const go = async (name: RegExp) => user.click(within(await screen.findByRole('navigation')).getByRole('link', { name }))
const dialog = () => screen.findByRole('alertdialog')

it('chỉ xác nhận được tiền sau khi tích đã thấy tiền', async () => {
  render(<App />)
  const pay = await screen.findByRole('button', { name: 'Xác nhận đã nhận tiền HD-1' })
  expect((pay as HTMLButtonElement).disabled).toBe(true)
  await user.click(screen.getByRole('checkbox', { name: /Tôi đã thấy khoản tiền/ }))
  await user.click(pay)
  await waitFor(() => expect(calls).toEqual([{ method: 'POST', path: '/invoices/HD-1/paid', body: undefined }]))
})

it('không gửi gì khi người dùng trả lời Không trong hộp hỏi lại', async () => {
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Hủy hóa đơn HD-1' }))
  await user.click(within(await dialog()).getByRole('button', { name: 'Không' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(calls).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Hủy hóa đơn HD-1' }))
  await user.click(within(await dialog()).getByRole('button', { name: 'Hủy hóa đơn' }))
  await waitFor(() => expect(calls).toHaveLength(1))
})

it('duyệt đăng ký thì hiện khóa một lần, ẩn đi là mất', async () => {
  replies['POST /signups/s1/approve'] = { body: { email: 'an@example.com', sk: 'sk_live_BIMAT', pk: 'pk_live_CONGKHAI' } }
  render(<App />)
  await user.click(await screen.findByRole('button', { name: /Công ty Mới/ }))
  await user.click(screen.getByRole('button', { name: 'Duyệt Công ty Mới' }))
  const box = (await screen.findByLabelText('Gửi tới an@example.com')) as HTMLTextAreaElement
  expect(box.value).toContain('sk_live_BIMAT')
  expect(box.value).toContain('[ĐIỀN ĐỊA CHỈ TRANG]')
  expect(location.pathname).toBe('/admin/dang-ky')
  await go(/Khách hàng/) // chuyển mục rồi quay lại vẫn còn
  await go(/Đăng ký/)
  await user.click(screen.getByRole('button', { name: 'Đã gửi, ẩn khóa' }))
  expect(document.body.innerHTML).not.toContain('BIMAT')
})

it('tài khoản chỉ xem không thấy nút thay đổi nào', async () => {
  role = 'viewer'
  render(<App />)
  await screen.findByText('Chỉ xem')
  await screen.findAllByText('Công ty B')
  for (const name of [/Xác nhận/, /Duyệt/, /Hủy/, /Thu hồi/, /Đổi gói/, /Tạm ngừng/, /Thêm cấu hình/, /Lưu/, /Từ chối/]) {
    expect(screen.queryAllByRole('button', { name, hidden: true })).toEqual([])
  }
  expect(document.querySelector('input[type=file]')).toBeNull()
})

it('hết phiên thì về trang đăng nhập và bỏ dữ liệu khách', async () => {
  render(<App />)
  await user.click(await screen.findByRole('checkbox', { name: /Tôi đã thấy/ }))
  replies['POST /invoices/HD-1/paid'] = { status: 401, body: { error: { code: 'login_required', message: 'x' } } }
  await user.click(screen.getByRole('button', { name: 'Xác nhận đã nhận tiền HD-1' }))
  await screen.findByRole('button', { name: 'Đăng nhập' })
  expect(screen.getByText('Phiên đã hết hạn, hãy đăng nhập lại.')).toBeTruthy()
  expect(document.body.textContent).not.toContain('Công ty B')
})

it('chưa bật trang quản trị thì nói rõ lý do', async () => {
  replies['GET /me'] = { status: 503, body: { error: { code: 'admin_disabled', message: 'Chưa cấu hình trang quản trị.' } } }
  render(<App />)
  await screen.findByText('Chưa cấu hình trang quản trị.')
})

it('lập hóa đơn từ yêu cầu đổi gói điền sẵn khách, gói và giá', async () => {
  replies['POST /invoices'] = { body: { code: 'HD-2' } }
  render(<App />)
  await user.click(await screen.findByRole('button', { name: /^Công ty A/ }))
  await user.click(screen.getByRole('button', { name: 'Lập hóa đơn cho Công ty A' }))
  expect(document.activeElement).toBe(screen.getByLabelText('Số tiền (đồng)'))
  await user.click(screen.getByRole('button', { name: 'Lập hóa đơn' }))
  await waitFor(() => expect(calls[0]?.body).toMatchObject({ customer_id: 'c1', plan: 'widget', amount_vnd: 990000 }))
})

it('thu hồi khóa cuối cùng thì cảnh báo khách mất đường đăng nhập', async () => {
  render(<App />)
  await go(/Khách hàng/)
  await user.click(await screen.findByRole('button', { name: 'Chi tiết Công ty A' }))
  await user.click(screen.getByRole('button', { name: /Thu hồi khóa sk_live_abcd/ }))
  expect((await dialog()).textContent).toContain('khóa bí mật cuối cùng')
})

it('văn bản luật: còn mục bắt buộc thì chưa đưa vào dùng được, sửa dở thì hỏi trước khi bỏ', async () => {
  render(<App />)
  await go(/Văn bản luật/)
  await user.click(await screen.findByRole('button', { name: 'Mở Luật Thử' }))
  const publish = await screen.findByRole('button', { name: 'Đưa vào sử dụng' })
  expect((publish as HTMLButtonElement).disabled).toBe(true)
  expect(document.querySelector('img[src=x]')).toBeNull() // chữ trong file chỉ hiện như chữ
  await user.click(screen.getByRole('button', { name: 'Sửa tay' }))
  const box = screen.getByLabelText('Nội dung') as HTMLTextAreaElement
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe('Nội dung')
  await user.type(box, ' thêm')
  await user.click(screen.getByRole('button', { name: 'Về danh sách văn bản' }))
  await user.click(within(await dialog()).getByRole('button', { name: 'Không' }))
  expect(screen.getByLabelText('Nội dung')).toBeTruthy()
  replies['PUT /laws/uploads/u1/articles/0'] = { body: { ...upload, findings: [] } }
  await user.click(screen.getByRole('button', { name: 'Lưu nội dung' }))
  await waitFor(() => expect((screen.getByRole('button', { name: 'Đưa vào sử dụng' }) as HTMLButtonElement).disabled).toBe(false))
})

it('cấu hình AI: khóa API gửi một lần rồi không còn trong trang', async () => {
  replies['POST /ai/configs'] = { body: { id: 'x' } }
  render(<App />)
  await go(/Nhà cung cấp AI/)
  await user.click(await screen.findByRole('button', { name: 'Thêm cấu hình' }))
  await user.type(screen.getByLabelText('Khóa API'), 'khoa-bi-mat')
  await user.type(screen.getByLabelText('Mô hình'), 'mo-hinh-moi')
  await user.click(screen.getByText('Đơn giá và tùy chọn nâng cao'))
  await user.type(screen.getByLabelText(/Giá gửi đi/), '0,5')
  await user.type(screen.getByLabelText(/Giá nhận về/), '1')
  await user.click(screen.getByRole('button', { name: 'Lưu và chạy câu hỏi mẫu' }))
  await waitFor(() => expect(calls[0]?.body).toMatchObject({ provider: 'anthropic', base_url: '', api_key: 'khoa-bi-mat', key_from: '', model: 'mo-hinh-moi', price_in: 0.5, price_out: 1 }))
  await waitFor(() => expect(screen.queryByLabelText('Khóa API')).toBeNull())
})
