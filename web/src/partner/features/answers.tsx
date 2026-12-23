import { useRef, useState } from 'react'
import { PageHeader, useSubmit } from '@/components/common'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Checkbox, Field, Hint, Input, Textarea } from '@/components/ui/form'
import { notify } from '@/lib/notify'
import { api, patchTenant } from '../lib/api'
import type { Config, LegalField, Tenant } from '../lib/types'

const MAX_CHANNELS = 10

export function AnswersView({ tenant }: { tenant: Tenant }) {
  return (
    <>
      <PageHeader title="Câu trả lời" note="Cách chatbot nói với khách và lĩnh vực được phép trả lời." />
      <VoiceForm config={tenant.config} />
      <FieldsForm fields={tenant.fields} />
    </>
  )
}

function VoiceForm({ config }: { config: Config }) {
  const [tone, setTone] = useState(config.tone ?? '')
  const [disclaimer, setDisclaimer] = useState(config.disclaimer ?? '')
  const nextId = useRef(0)
  const row = (name = '', value = '') => ({ id: nextId.current++, name, value })
  const [rows, setRows] = useState(() => {
    const saved = Object.entries(config.handoff).map(([name, value]) => row(name, value))
    return saved.length ? saved : [row()]
  })
  const edit = (id: number, change: Partial<{ name: string; value: string }>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...change } : r)))
  const { busy, submit } = useSubmit(async () => {
    const handoff = Object.fromEntries(rows.map((r) => [r.name.trim(), r.value.trim()]).filter(([name, value]) => name && value))
    const saved = await api<Config>('PUT', '/config', { tone, disclaimer, handoff })
    patchTenant(() => ({ config: saved }))
    notify('Đã lưu cấu hình.')
  })
  return (
    <Card>
      <CardTitle>Phong thái và thông báo</CardTitle>
      <form onSubmit={submit} className="grid gap-[18px]">
        <Field label="Phong thái trả lời" hint="Ví dụ: lịch sự, rõ ràng, dễ hiểu. Từ 3 đến 200 ký tự.">
          {(p) => <Input {...p} value={tone} onChange={(e) => setTone(e.target.value)} minLength={3} maxLength={200} required />}
        </Field>
        <Field label="Câu miễn trừ trách nhiệm" hint="Hiện ở cuối khung chat. Để trống thì dùng câu mặc định. Tối đa 500 ký tự.">
          {(p) => <Textarea {...p} value={disclaimer} onChange={(e) => setDisclaimer(e.target.value)} maxLength={500} rows={2}
            placeholder="Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư." />}
        </Field>
        <fieldset className="mt-1 min-w-0 border-t pt-[18px]">
          <legend className="pr-2 font-semibold text-ink">Kênh liên hệ người tư vấn</legend>
          <Hint className="mt-0">Hiện cho người hỏi khi vụ việc có rủi ro cao, như khởi kiện hoặc hình sự. Tối đa {MAX_CHANNELS} kênh.</Hint>
          {rows.map((r) => (
            <div key={r.id} className="my-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2 nav:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
              <Input aria-label="Tên kênh" placeholder="Hotline" maxLength={50} value={r.name} onChange={(e) => edit(r.id, { name: e.target.value })} />
              <Input aria-label="Số điện thoại, email hoặc đường dẫn" placeholder="Số điện thoại, email hoặc đường dẫn" maxLength={300} value={r.value}
                onChange={(e) => edit(r.id, { value: e.target.value })} className="max-nav:row-start-2" />
              <Button variant="outline" aria-label={`Xóa kênh ${r.name}`.trim()} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>Xóa</Button>
            </div>
          ))}
          <Button variant="outline" className="mt-1" onClick={() => {
            if (rows.length >= MAX_CHANNELS) return notify(`Tối đa ${MAX_CHANNELS} kênh.`, true)
            setRows([...rows, row()])
          }}>Thêm kênh</Button>
        </fieldset>
        <Button type="submit" disabled={busy} className="justify-self-start">Lưu thay đổi</Button>
      </form>
    </Card>
  )
}

const FIELD_STATE: Record<LegalField['status'], { text: string; variant: BadgeVariant }> = {
  not_available: { text: 'chưa mở', variant: 'default' },
  experimental: { text: 'thử nghiệm', variant: 'warn' },
  verified: { text: 'đã kiểm định', variant: 'ok' },
}

function FieldsForm({ fields }: { fields: LegalField[] }) {
  const [chosen, setChosen] = useState(() => fields.filter((f) => f.enabled && f.status !== 'not_available').map((f) => f.code))
  const { busy, submit } = useSubmit(async () => {
    if (!chosen.length) return notify('Cần bật ít nhất một lĩnh vực.', true)
    await api('PUT', '/fields', { fields: chosen })
    patchTenant((t) => ({ fields: t.fields.map((f) => ({ ...f, enabled: chosen.includes(f.code) })) }))
    notify('Đã lưu lĩnh vực.')
  })
  return (
    <Card>
      <CardTitle>Lĩnh vực</CardTitle>
      <Hint className="mb-2.5">Chatbot chỉ trả lời trong các lĩnh vực đang bật.</Hint>
      <form onSubmit={submit}>
        {fields.map((f) => (
          <label key={f.code} className="flex min-h-12 w-fit items-center gap-3 font-medium text-ink">
            <Checkbox checked={chosen.includes(f.code)} disabled={f.status === 'not_available'}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, f.code] : chosen.filter((c) => c !== f.code))} />
            <span>{f.name} <Badge variant={FIELD_STATE[f.status]?.variant} className="ml-1">{FIELD_STATE[f.status]?.text ?? f.status}</Badge></span>
          </label>
        ))}
        <Button type="submit" disabled={busy} className="mt-[18px]">Lưu lĩnh vực</Button>
      </form>
    </Card>
  )
}
