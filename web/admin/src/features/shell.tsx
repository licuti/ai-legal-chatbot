import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ActionButton, Icon } from '@/components/common'
import { aiQuery, customersQuery, invoicesQuery, lawsQuery, signupsQuery } from '@/lib/api'
import { count, isoDay } from '@/lib/format'
import { notify } from '@/lib/notify'
import { SessionContext, type InvoiceDraft, type Issued } from '@/lib/session'
import { buildTasks, type TaskKind } from '@/lib/tasks'
import type { Me, Plan } from '@/lib/types'
import { AiView, aiAlerts } from './ai'
import { CustomersView } from './customers'
import { InvoicesView } from './invoices'
import { LawsView } from './laws'
import { LogView } from './log'
import { Logo } from './login'
import { SignupsView } from './signups'
import { StatsView } from './stats'
import { TasksView } from './tasks'

const VIEWS = [
  { id: 'viec', name: 'Việc cần làm', icon: 'list' },
  { id: 'dang-ky', name: 'Đăng ký', icon: 'file' },
  { id: 'khach-hang', name: 'Khách hàng', icon: 'users' },
  { id: 'hoa-don', name: 'Hóa đơn', icon: 'card' },
  { id: 'van-ban', name: 'Văn bản luật', icon: 'list' },
  { id: 'ai', name: 'Nhà cung cấp AI', icon: 'tune' },
  { id: 'thong-ke', name: 'Thống kê', icon: 'chart' },
  { id: 'nhat-ky', name: 'Nhật ký', icon: 'clock' },
] as const
type ViewId = (typeof VIEWS)[number]['id']
const fromHash = (): ViewId => VIEWS.find((v) => v.id === location.hash.slice(1))?.id ?? 'viec'

const monthly = (plans: Plan[], code: string) => {
  const price = plans.find((p) => p.code === code)?.price_vnd_month
  return price ? count(price) : ''
}
/** Hóa đơn mới: điền sẵn giá một tháng của gói đầu tiên và hạn 7 ngày. */
function newInvoice(plans: Plan[]): InvoiceDraft {
  const plan = plans.find((p) => p.price_vnd_month !== 0)?.code ?? ''
  const due = new Date()
  due.setDate(due.getDate() + 7)
  return { customer: '', plan, amount: monthly(plans, plan), due: isoDay(due) }
}

export function Shell({ me, onLogout }: { me: Me; onLogout: () => Promise<void> }) {
  const [view, setView] = useState<ViewId>(fromHash)
  const shown = useRef(view)
  const nav = useRef<HTMLElement>(null)
  const [task, setTask] = useState('')
  const [filter, setFilter] = useState<TaskKind | ''>('')
  const [issued, setIssued] = useState<Issued | null>(null)
  const [draft, setDraft] = useState(() => newInvoice(me.plans))

  const show = useCallback((id: ViewId) => {
    shown.current = id
    setView(id)
    window.scrollTo(0, 0)
  }, [])
  useEffect(() => {
    const onHash = () => {
      if (fromHash() === shown.current) return
      notify('')
      show(fromHash())
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [show])
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [view])

  // Khóa vừa cấp chỉ hiện một lần nên nhắc trước khi đóng trang.
  useEffect(() => {
    if (!issued) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [issued])

  const session = useMemo(() => {
    const planName = (code: string) => me.plans.find((p) => p.code === code)?.name ?? code
    // Đổi mục rồi đưa con trỏ tới phần cần xem.
    const jump = (id: ViewId, focus: string, change: () => void) => {
      flushSync(() => { change(); show(id) })
      location.hash = `#${id}`
      document.getElementById(focus)?.focus()
    }
    return {
      me, planName, canEdit: me.role === 'owner',
      issue: (key: Issued) => jump('dang-ky', 'issued', () => setIssued(key)),
      openTask: (id: string) => jump('viec', 'task-detail', () => { setTask(id); setFilter('') }),
      prefillInvoice: (customer: string, plan: string) =>
        jump('hoa-don', 'invoice-amount', () => setDraft((d) => ({ ...d, customer, plan, amount: monthly(me.plans, plan) }))),
    }
  }, [me, show])

  const signups = useQuery(signupsQuery).data ?? []
  const customers = useQuery(customersQuery).data ?? []
  const invoices = useQuery(invoicesQuery).data ?? []
  const laws = useQuery(lawsQuery).data
  const ai = useQuery(aiQuery).data
  const tasks = buildTasks(invoices, signups, customers, session.planName)
  const counts: Partial<Record<ViewId, number>> = {
    viec: tasks.length,
    'dang-ky': signups.filter((s) => s.status === 'pending').length,
    'hoa-don': invoices.filter((v) => v.overdue && v.status === 'unpaid').length,
    'van-ban': laws?.drafts.length,
    ai: ai && aiAlerts(ai).filter((a) => a.counts).length,
  }

  // Mọi mục luôn được giữ trong trang, chỉ ẩn đi, để không mất chữ đang nhập dở khi chuyển mục.
  const views: Record<ViewId, React.ReactNode> = {
    viec: <TasksView tasks={tasks} selected={task} onSelect={setTask} filter={filter} onFilter={setFilter} />,
    'dang-ky': <SignupsView issued={issued} onHide={() => setIssued(null)} />,
    'khach-hang': <CustomersView />,
    'hoa-don': <InvoicesView draft={draft} onDraft={setDraft} suggest={(plan) => monthly(me.plans, plan)} />,
    'van-ban': <LawsView />,
    ai: <AiView />,
    'thong-ke': <StatsView />,
    'nhat-ky': <LogView />,
  }
  return (
    <SessionContext value={session}>
      <div className="min-h-screen nav:grid nav:grid-cols-[244px_minmax(0,1fr)]">
        <aside className="sticky top-0 z-5 grid grid-cols-[auto_minmax(0,1fr)] items-center bg-night px-3 py-2 text-[#d6e1ff] nav:flex nav:h-screen nav:flex-col nav:items-stretch nav:overflow-y-auto nav:px-3.5 nav:py-[22px]">
          <Logo className="px-1 text-[21px] text-white nav:mb-7 nav:px-2.5 nav:text-2xl" />
          <nav ref={nav} aria-label="Các mục quản trị" className="col-span-2 row-start-2 flex gap-[3px] overflow-x-auto nav:grid nav:overflow-visible">
            {VIEWS.map((v) => (
              <a
                key={v.id}
                href={`#${v.id}`}
                aria-current={v.id === view ? 'page' : undefined}
                className="flex min-h-11 flex-none items-center gap-3 rounded-lg px-3 font-medium whitespace-nowrap text-inherit no-underline hover:bg-white/8 aria-[current]:bg-white/14 aria-[current]:font-semibold aria-[current]:text-white"
              >
                <Icon name={v.icon} />{v.name}
                {!!counts[v.id] && <span className="ml-0.5 rounded-md bg-mark px-[7px] text-[13px] leading-[22px] font-semibold text-[#17213a] nav:ml-auto">{counts[v.id]}</span>}
              </a>
            ))}
          </nav>
          <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 text-sm leading-[1.4] nav:mt-auto nav:justify-between nav:border-t nav:border-white/14 nav:px-2.5 nav:pt-3.5">
            <div className="min-w-0 max-nav:hidden">
              <b className="block wrap-anywhere text-white">{me.username}</b>
              <span>{me.role === 'viewer' ? 'Chỉ xem' : 'Toàn quyền'}</span>
            </div>
            <ActionButton variant="link" className="text-sm text-[#d6e1ff]" run={onLogout}>Đăng xuất</ActionButton>
          </div>
        </aside>
        <main className="max-w-[1360px] min-w-0 px-3.5 pt-5 pb-10 nav:px-[34px] nav:pt-7 nav:pb-[60px]">
          {VIEWS.map((v) => <div key={v.id} id={`muc-${v.id}`} hidden={v.id !== view}>{views[v.id]}</div>)}
        </main>
      </div>
    </SessionContext>
  )
}
