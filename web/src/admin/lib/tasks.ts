import { ArrowUpDownIcon, CreditCardIcon, UserPlusIcon, type LucideIcon } from 'lucide-react'
import { vnd } from '@/lib/format'
import type { Customer, Invoice, Signup } from './types'

export type TaskKind = 'dang-ky' | 'tien'
type Common = { id: string; kind: TaskKind; icon: LucideIcon; name: string; at: string | null; note: string; late: boolean }
export type Task = Common & ({ type: 'invoice'; invoice: Invoice } | { type: 'signup'; signup: Signup } | { type: 'plan'; customer: Customer })

/** Gom hóa đơn chờ tiền, đăng ký mới và yêu cầu đổi gói thành một hàng việc, việc quá hạn lên đầu. */
export function buildTasks(invoices: Invoice[], signups: Signup[], customers: Customer[], planName: (code: string) => string): Task[] {
  const list: Task[] = [
    ...invoices.filter((v) => v.status === 'unpaid').map((v): Task => ({
      type: 'invoice', invoice: v, id: `hd:${v.code}`, kind: 'tien', icon: CreditCardIcon, name: v.customer, at: v.created_at, late: v.overdue,
      note: `${v.overdue ? 'Hóa đơn quá hạn. ' : 'Chờ xác nhận tiền. '}${vnd(v.amount_vnd)}, mã ${v.code}`,
    })),
    ...signups.filter((s) => s.status === 'pending').map((s): Task => ({
      type: 'signup', signup: s, id: `dk:${s.id}`, kind: 'dang-ky', icon: UserPlusIcon, name: s.org_name, at: s.created_at, late: false,
      note: `Đăng ký mới. ${s.website || s.email}`,
    })),
    ...customers.filter((c) => c.requested_plan && !c.request_billed).map((c): Task => ({
      type: 'plan', customer: c, id: `dg:${c.id}`, kind: 'tien', icon: ArrowUpDownIcon, name: c.name, at: null, late: false,
      note: `Yêu cầu đổi gói. ${planName(c.plan)} lên ${planName(c.requested_plan!)}`,
    })),
  ]
  return list.sort((a, b) => Number(b.late) - Number(a.late))
}
