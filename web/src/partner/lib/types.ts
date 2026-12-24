import type { UsageRow } from '@/lib/stats'

// Dạng dữ liệu của /v1/tenant (app/api/tenant.py, billing.py).
export type Config = { tone: string | null; disclaimer: string | null; handoff: Record<string, string> }
export type LegalField = { code: string; name: string; status: 'not_available' | 'experimental' | 'verified'; enabled: boolean }
export type Tenant = { id: string; name: string; status: string; config: Config; can_customize: boolean; fields: LegalField[]; origins: string[] }
export type ApiKey = {
  id: string; kind: 'sk' | 'pk'; prefix: string; label: string | null
  last_used_at: string | null; revoked_at: string | null; current: boolean
}
export type Usage = { rows: (UsageRow & { avg_ms: number })[]; reasons: { day: string; reason: string; n: number }[] }
export type Plan = { code: string; name: string; price_vnd_month: number | null; summary: string; daily_questions: number }
export type Invoice = { code: string; plan: string; amount_vnd: number; status: 'unpaid' | 'paid'; due_on: string; paid_at: string | null }
export type Bank = { bank: string; account: string; holder: string }
export type Billing = {
  plan: string; plans: Plan[]; prices_provisional: boolean; requested_plan: string | null
  questions_today: { used: number; limit: number }
  invoices: Invoice[]; bank: Bank | null
}
