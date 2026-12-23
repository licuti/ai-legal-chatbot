// Dạng dữ liệu của /v1/admin (app/api/owner.py, laws.py, ai.py).
export type Plan = { code: string; name: string; price_vnd_month: number | null }
export type Me = { username: string; role: 'owner' | 'viewer'; plans: Plan[] }

export type Signup = {
  id: string; org_name: string; contact_name: string; email: string; phone: string; website: string
  fields: string[]; note: string; status: 'pending' | 'approved' | 'rejected'; created_at: string
}
export type CustomerKey = {
  id: string; kind: 'sk' | 'pk'; prefix: string; label: string
  created_at: string; last_used_at: string | null; revoked_at: string | null
}
export type Customer = {
  id: string; name: string; status: string; plan: string; created_at: string
  contact_name: string | null; email: string | null; phone: string | null
  requested_plan: string | null; request_billed: boolean; keys: CustomerKey[]; origins: string[]
  requests_30d: number; answered_30d: number; last_request_at: string | null; daily: number[]
}
export type Invoice = {
  code: string; plan: string; amount_vnd: number; status: 'unpaid' | 'paid' | 'void'
  due_on: string; paid_at: string | null; created_at: string; overdue: boolean; customer: string
}
export type LogRow = { username: string; action: string; target: string; created_at: string }
export type UsageRow = { day: string; status: string; n: number; helpful: number; unhelpful: number }
export type Overview = { rows: UsageRow[]; top: { name: string; n: number; answered: number; avg_ms: number }[] }

export type ReviewStatus = 'none' | 'running' | 'partial' | 'done'
export type LawDocument = {
  id: number; doc_number: string; title: string; effective_from: string; effective_to: string | null
  source_quality: string; articles: number; fields: string[]; upload_id: string | null
}
export type LawDraft = {
  id: string; filename: string; title: string; doc_number: string; review_status: ReviewStatus; open_findings: number
}
export type LawIndex = {
  documents: LawDocument[]; drafts: LawDraft[]
  fields: { code: string; name: string }[]; doc_types: { code: string; name: string }[]
}
export type Finding = {
  id: number; source: string; level: 'must' | 'check' | 'safe'; kind: string; article: string
  quote: string; suggestion: string; reason: string; can_accept: boolean
}
export type LawUpload = {
  id: string; filename: string; title: string; doc_number: string; doc_type: string
  effective_from: string | null; fields: string[]; source_url: string; source_quality: string
  status: 'draft' | 'published'; uploaded_by: string; created_at: string
  review_status: ReviewStatus; review_done: number; review_total: number
  articles: { article: string; text: string; path: string[] }[]
  findings: Finding[]; other_versions: unknown[]
}

export type Provider = 'anthropic' | 'openai' | 'google' | 'other'
export type AiCase = {
  status: 'passed' | 'failed' | 'error' | 'skipped'; kind: string; question: string
  note: string; answer: string; cited: string[]
}
export type AiConfig = {
  id: string; label: string; provider: Provider; base_url: string; model: string; key_hint: string
  timeout_seconds: number; max_tokens: number; reasoning_effort: string
  price_in: number | null; price_out: number | null
  check_status?: 'none' | 'running' | 'passed' | 'failed'; check_note?: string; checked_at?: string | null
  check_done?: number; check_total?: number; check_results?: AiCase[] | null
}
export type AiUsage = {
  config: string; label: string; calls: number; errors: number; tokens_in: number; tokens_out: number
  cost_usd: number; unpriced: number; estimated: number; last_error: string | null; last_error_at: string | null
}
export type AiOverview = {
  active: string; previous: string | null; backup: string | null
  monthly_limit_usd: number | null; warn_percent: number; spent_usd: number
  env: AiConfig | null; configs: AiConfig[]; usage: AiUsage[]
}
