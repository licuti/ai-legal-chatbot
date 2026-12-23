import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChartColumnIcon, CreditCardIcon, HistoryIcon, ListTodoIcon, ScaleIcon, SparklesIcon, UserPlusIcon, UsersIcon } from 'lucide-react'
import { AppShell, usePathView } from '@/components/app-shell'
import { aiQuery, customersQuery, invoicesQuery, lawsQuery, signupsQuery } from '@/admin/lib/api'
import { count, isoDay } from '@/lib/format'
import { SessionContext, type InvoiceDraft, type Issued } from '@/admin/lib/session'
import { buildTasks, type TaskKind } from '@/admin/lib/tasks'
import type { Me, Plan } from '@/admin/lib/types'
import { AiView, aiAlerts } from './ai'
import { CustomersView } from './customers'
import { InvoicesView } from './invoices'
import { LawsView } from './laws'
import { LogView } from './log'
import { SignupsView } from './signups'
import { StatsView } from './stats'
import { TasksView } from './tasks'

const VIEWS = [
  { id: 'viec', name: 'Việc cần làm', icon: ListTodoIcon },
  { id: 'dang-ky', name: 'Đăng ký', icon: UserPlusIcon },
  { id: 'khach-hang', name: 'Khách hàng', icon: UsersIcon },
  { id: 'hoa-don', name: 'Hóa đơn', icon: CreditCardIcon },
  { id: 'van-ban', name: 'Văn bản luật', icon: ScaleIcon },
  { id: 'ai', name: 'Nhà cung cấp AI', icon: SparklesIcon },
  { id: 'thong-ke', name: 'Thống kê', icon: ChartColumnIcon },
  { id: 'nhat-ky', name: 'Nhật ký', icon: HistoryIcon },
] as const
type ViewId = (typeof VIEWS)[number]['id']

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
  const { view, show } = usePathView<ViewId>('/admin', VIEWS)
  const [task, setTask] = useState('')
  const [filter, setFilter] = useState<TaskKind | ''>('')
  const [issued, setIssued] = useState<Issued | null>(null)
  const [draft, setDraft] = useState(() => newInvoice(me.plans))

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
      <AppShell
        base="/admin"
        views={VIEWS}
        view={view}
        counts={counts}
        user={me.username}
        note={me.role === 'viewer' ? 'Chỉ xem' : 'Toàn quyền'}
        onLogout={onLogout}
        content={views}
      />
    </SessionContext>
  )
}
