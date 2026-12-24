import { useRef, useState } from 'react'
import { InfoIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Page, PageHeader, useSubmit } from '@/components/common'
import { StatusBadge, type Tone } from '@/components/status-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, patchTenant } from '../lib/api'
import type { Config, LegalField, Tenant } from '../lib/types'

const MAX_CHANNELS = 10

export function AnswersView({ tenant }: { tenant: Tenant }) {
  return (
    <Page>
      <PageHeader title="Câu trả lời" note="Cách chatbot nói với khách và lĩnh vực được phép trả lời." />
      <VoiceForm config={tenant.config} locked={!tenant.can_customize} />
      <FieldsForm fields={tenant.fields} />
    </Page>
  )
}

function VoiceForm({ config, locked }: { config: Config; locked: boolean }) {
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
    toast.success('Đã lưu cấu hình.')
  })
  return (
    <Card>
      <CardHeader><CardTitle><h2>Phong thái và thông báo</h2></CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            {locked && (
              <Alert role="note"><InfoIcon /><AlertDescription>Gói đang dùng chưa đặt được nội dung mới ở phần này, chỉ xóa được nội dung cũ. Xem các gói ở mục Gói và hóa đơn.</AlertDescription></Alert>
            )}
            <Field>
              <FieldLabel htmlFor="tone">Phong thái trả lời</FieldLabel>
              <Input id="tone" aria-describedby="tone-hint" value={tone} onChange={(e) => setTone(e.target.value)} minLength={3} maxLength={200} required />
              <FieldDescription id="tone-hint">Ví dụ: lịch sự, rõ ràng, dễ hiểu. Từ 3 đến 200 ký tự.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="disclaimer">Câu miễn trừ trách nhiệm</FieldLabel>
              <Textarea id="disclaimer" aria-describedby="disclaimer-hint" value={disclaimer} onChange={(e) => setDisclaimer(e.target.value)} maxLength={500} rows={2}
                placeholder="Thông tin chỉ mang tính tham khảo, không thay thế tư vấn của luật sư." />
              <FieldDescription id="disclaimer-hint">Hiện ở cuối khung chat. Để trống thì dùng câu mặc định. Tối đa 500 ký tự.</FieldDescription>
            </Field>
            <FieldSeparator />
            <FieldSet>
              <FieldLegend>Kênh liên hệ người tư vấn</FieldLegend>
              <FieldDescription>Hiện cho người hỏi khi vụ việc có rủi ro cao, như khởi kiện hoặc hình sự. Tối đa {MAX_CHANNELS} kênh.</FieldDescription>
              <FieldGroup className="gap-3">
                {rows.map((r) => (
                  <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
                    <Input aria-label="Tên kênh" placeholder="Hotline" maxLength={50} value={r.name} onChange={(e) => edit(r.id, { name: e.target.value })} />
                    <Input aria-label="Số điện thoại, email hoặc đường dẫn" placeholder="Số điện thoại, email hoặc đường dẫn" maxLength={300} value={r.value}
                      onChange={(e) => edit(r.id, { value: e.target.value })} className="max-md:row-start-2" />
                    <Button variant="outline" aria-label={`Xóa kênh ${r.name}`.trim()} onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>Xóa</Button>
                  </div>
                ))}
                <Button variant="outline" className="self-start" disabled={rows.length >= MAX_CHANNELS} onClick={() => setRows([...rows, row()])}><PlusIcon />Thêm kênh</Button>
              </FieldGroup>
            </FieldSet>
            <Button type="submit" disabled={busy} className="self-start">Lưu thay đổi</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

const FIELD_STATE: Record<LegalField['status'], { text: string; tone: Tone }> = {
  not_available: { text: 'chưa mở', tone: 'default' },
  experimental: { text: 'thử nghiệm', tone: 'warn' },
  verified: { text: 'đã kiểm định', tone: 'ok' },
}

function FieldsForm({ fields }: { fields: LegalField[] }) {
  const [chosen, setChosen] = useState(() => fields.filter((f) => f.enabled && f.status !== 'not_available').map((f) => f.code))
  const { busy, submit } = useSubmit(async () => {
    if (!chosen.length) return toast.error('Cần bật ít nhất một lĩnh vực.')
    await api('PUT', '/fields', { fields: chosen })
    patchTenant((t) => ({ fields: t.fields.map((f) => ({ ...f, enabled: chosen.includes(f.code) })) }))
    toast.success('Đã lưu lĩnh vực.')
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Lĩnh vực</h2></CardTitle>
        <CardDescription>Chatbot chỉ trả lời trong các lĩnh vực đang bật.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            <FieldGroup data-slot="checkbox-group">
              {fields.map((f) => (
                <Field key={f.code} orientation="horizontal" data-disabled={f.status === 'not_available'}>
                  <Checkbox id={`field-${f.code}`} checked={chosen.includes(f.code)} disabled={f.status === 'not_available'}
                    onCheckedChange={(on) => setChosen(on ? [...chosen, f.code] : chosen.filter((c) => c !== f.code))} />
                  <FieldLabel htmlFor={`field-${f.code}`}>{f.name} <StatusBadge tone={FIELD_STATE[f.status]?.tone}>{FIELD_STATE[f.status]?.text ?? f.status}</StatusBadge></FieldLabel>
                </Field>
              ))}
            </FieldGroup>
            <Button type="submit" disabled={busy} className="self-start">Lưu lĩnh vực</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
