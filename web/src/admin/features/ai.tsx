import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ChevronDownIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Page, PageHeader, useSubmit } from '@/components/common'
import { StatusBadge, type Tone } from '@/components/status-badge'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemContent, ItemDescription, ItemFooter, ItemGroup, ItemTitle } from '@/components/ui/item'
import { Progress, ProgressLabel } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aiQuery, api } from '@/admin/lib/api'
import { queryClient } from '@/lib/http'
import { count, dateTime, decimal, decimalText, usd } from '@/lib/format'
import { confirm } from '@/lib/confirm'
import { useSession } from '@/admin/lib/session'
import type { AiCase, AiConfig, AiOverview } from '@/admin/lib/types'
import { cn } from '@/lib/utils'
import { AiForm, WHO } from './ai-form'

export const refreshAi = () => Promise.all([
  queryClient.invalidateQueries({ queryKey: aiQuery.queryKey }),
  queryClient.invalidateQueries({ queryKey: ['log'] }),
])

const find = (d: AiOverview, ref: string | null) => (ref === 'env' ? d.env : d.configs.find((c) => c.id === ref)) ?? null
const nameOf = (d: AiOverview, ref: string) => find(d, ref)?.label ?? 'Trích nguyên văn điều luật, không dùng AI'

const HOUR = 3_600_000
/** Cảnh báo ở đầu mục. `counts`: có tính vào số hiện cạnh tên mục hay không. */
export function aiAlerts(d: AiOverview): { text: string; bad?: boolean; counts?: boolean }[] {
  const list = []
  const limit = d.monthly_limit_usd
  const active = find(d, d.active)
  const used = d.usage.find((u) => u.config === d.active)
  if (limit !== null && d.spent_usd >= limit) {
    list.push({ bad: true, counts: true, text: `Đã tới giới hạn ${usd(limit)} của tháng này nên bot ngừng trả lời câu hỏi luật. Tăng giới hạn ở cuối trang để bot chạy lại.` })
  } else if (limit !== null && d.spent_usd >= (limit * d.warn_percent) / 100) {
    list.push({ counts: true, text: `Đã dùng ${usd(d.spent_usd)} trong giới hạn ${usd(limit)} của tháng này.` })
  }
  if (limit !== null && active && active.price_in === null) list.push({ text: 'Cấu hình đang dùng chưa có đơn giá nên giới hạn chi phí chưa có tác dụng.' })
  if (used?.last_error_at && Date.now() - new Date(used.last_error_at).getTime() < HOUR) {
    list.push({ bad: true, counts: true, text: `Bên đang dùng vừa lỗi lúc ${dateTime(used.last_error_at)}. ${used.last_error ?? ''}` })
  }
  return list
}

function detail(c: AiConfig | null) {
  if (!c) return ''
  return [
    c.key_hint && `Khóa …${c.key_hint}`, `chờ tối đa ${c.timeout_seconds} giây`, `tối đa ${count(c.max_tokens)} token`,
    c.price_in === null ? 'chưa có đơn giá' : `giá ${usd(c.price_in)} gửi, ${usd(c.price_out ?? 0)} nhận mỗi 1 triệu token`,
  ].filter(Boolean).join(', ')
}

export function AiView() {
  const { canEdit } = useSession()
  const d = useQuery(aiQuery).data
  const [form, setForm] = useState<{ from: AiConfig | null; at: number } | null>(null)
  const openForm = (from: AiConfig | null) => setForm({ from, at: Date.now() })
  return (
    <Page>
      <PageHeader title="Nhà cung cấp AI" note="Chọn mô hình AI viết câu trả lời cho mọi khách.">
        {canEdit && <Button onClick={() => openForm(null)}><PlusIcon />Thêm cấu hình</Button>}
      </PageHeader>
      {d && (
        <>
          {aiAlerts(d).map((a) => (
            <Alert key={a.text} variant={a.bad ? 'destructive' : 'default'} className={cn(!a.bad && 'border-warn/30 bg-warnbg text-warn')}>
              <TriangleAlertIcon /><AlertTitle>{a.text}</AlertTitle>
            </Alert>
          ))}
          <InUse d={d} />
          {form && <AiForm key={form.at} from={form.from} onClose={() => setForm(null)} />}
          <Card>
            <CardHeader><CardTitle><h2>Cấu hình đã lưu</h2></CardTitle></CardHeader>
            <CardContent>
              <ItemGroup>{[...d.configs, ...(d.env ? [d.env] : [])].map((c) => <ConfigItem key={c.id} c={c} d={d} onCopy={() => openForm(c)} />)}</ItemGroup>
              {!d.configs.length && !d.env && <EmptyNote>Chưa có cấu hình nào. Bấm Thêm cấu hình để bắt đầu.</EmptyNote>}
            </CardContent>
          </Card>
          <Costs d={d} />
        </>
      )}
    </Page>
  )
}

function InUse({ d }: { d: AiOverview }) {
  const { canEdit } = useSession()
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardDescription>Bot đang dùng</CardDescription>
          <CardTitle className="text-xl wrap-anywhere"><h2>{nameOf(d, d.active)}</h2></CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground">{detail(find(d, d.active))}</CardContent>
        {canEdit && d.previous && (
          <CardFooter className="mt-auto">
            <ActionButton variant="outline" className="h-auto min-h-9 whitespace-normal" run={async () => {
              if (!(await confirm({ title: `Quay lại dùng ${nameOf(d, d.previous!)}?`, action: 'Quay lại' }))) return
              await api('POST', '/ai/undo')
              toast.success('Đã quay lại cấu hình trước.')
              await refreshAi()
            }}>Quay lại {nameOf(d, d.previous)}</ActionButton>
          </CardFooter>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Dự phòng khi bên trên lỗi</CardDescription>
          <CardTitle className="text-xl wrap-anywhere"><h2>{d.backup ? nameOf(d, d.backup) : 'Chưa có'}</h2></CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground">
          {d.backup ? detail(find(d, d.backup)) : 'Bên đang dùng lỗi thì khách không nhận được câu trả lời. Chọn một cấu hình đã đạt ở dưới để làm dự phòng.'}
        </CardContent>
        {canEdit && d.backup && (
          <CardFooter className="mt-auto">
            <ActionButton variant="outline" run={async () => {
              await api('PUT', '/ai/backup', { id: null })
              toast.success('Đã bỏ dự phòng.')
              await refreshAi()
            }}>Bỏ dự phòng</ActionButton>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}

function stateOf(c: AiConfig, d: AiOverview): [Tone, string] {
  if (c.id === d.active) return ['ok', 'Đang dùng']
  if (c.id === d.backup) return ['warn', 'Dự phòng']
  if (c.id === 'env') return ['default', 'Có sẵn trên máy chủ']
  switch (c.check_status) {
    case 'running': return ['warn', 'Đang chạy câu hỏi mẫu']
    case 'passed': return ['ok', 'Đạt']
    case 'failed': return ['bad', 'Chưa đạt']
    default: return ['default', 'Chưa kiểm tra']
  }
}

function ConfigItem({ c, d, onCopy }: { c: AiConfig; d: AiOverview; onCopy: () => void }) {
  const { canEdit } = useSession()
  const running = c.check_status === 'running'
  const [tone, state] = stateOf(c, d)
  return (
    <Item role="listitem" variant="outline">
      <ItemContent className="basis-full gap-2">
        <ItemTitle className="line-clamp-none flex flex-wrap text-base wrap-anywhere">{c.label}<StatusBadge tone={tone}>{state}</StatusBadge></ItemTitle>
        <ItemDescription className="line-clamp-none">{detail(c)}</ItemDescription>
        {running && (
          <Progress max={c.check_total || 1} value={c.check_done ?? 0}>
            <ProgressLabel role="status">Đã xong {c.check_done}/{c.check_total} câu mẫu. Bạn có thể rời trang, việc này vẫn chạy.</ProgressLabel>
          </Progress>
        )}
        {c.check_note && <p className={cn(c.check_status === 'failed' && 'text-destructive')}>{c.check_note}{c.checked_at && ` (${dateTime(c.checked_at)})`}</p>}
        {!!c.check_results?.length && <Cases list={c.check_results} />}
      </ItemContent>
      {canEdit && <ConfigActions c={c} d={d} onCopy={onCopy} />}
    </Item>
  )
}

const RESULT: Record<AiCase['status'], [Tone, string]> = {
  passed: ['ok', 'Đạt'], failed: ['bad', 'Chưa đạt'], error: ['bad', 'Lỗi'], skipped: ['default', 'Bỏ qua'],
}
function Cases({ list }: { list: AiCase[] }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2.5" />}>Xem từng câu trả lời<ChevronDownIcon className="group-aria-expanded/button:rotate-180" /></CollapsibleTrigger>
      <CollapsibleContent>
        <ItemGroup className="gap-0">
          {list.map((r, i) => (
            <Item key={i} role="listitem" size="sm" className="rounded-none border-t-border px-0 wrap-anywhere">
              <ItemContent>
                <ItemTitle className="line-clamp-none flex flex-wrap"><StatusBadge tone={RESULT[r.status][0]}>{RESULT[r.status][1]}</StatusBadge>{r.question}</ItemTitle>
                {r.kind === 'refuse' && <ItemDescription>Câu thử không có căn cứ: đạt khi mô hình nói là chưa đủ căn cứ.</ItemDescription>}
                {r.note && <p className="text-destructive">{r.note}</p>}
                {r.answer && <p className="whitespace-pre-wrap">{r.answer}</p>}
                {r.cited.length > 0 && <ItemDescription className="line-clamp-none">Dẫn: {r.cited.join(', ')}</ItemDescription>}
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </CollapsibleContent>
    </Collapsible>
  )
}

function ConfigActions({ c, d, onCopy }: { c: AiConfig; d: AiOverview; onCopy: () => void }) {
  const env = c.id === 'env'
  const free = c.id !== d.active
  const ready = env || c.check_status === 'passed'
  const running = c.check_status === 'running'
  const home = c.provider === 'other' ? c.base_url : WHO[c.provider]
  return (
    <ItemFooter className="flex-wrap justify-start">
      {ready && free && (
        <ActionButton size="sm" label={`Áp dụng ${c.label}`} run={async () => {
          const body = `Từ lúc này câu hỏi của khách được gửi tới ${home}. Nếu đổi sang công ty khác, hãy cập nhật tên nhà cung cấp trong trang điều khoản và báo cho khách.`
          if (!(await confirm({ title: `Cho bot dùng ${c.label}?`, body, action: 'Áp dụng' }))) return
          await api('POST', '/ai/apply', { id: c.id })
          toast.success(`Bot đã chuyển sang ${c.label}.`)
          await refreshAi()
        }}>Áp dụng</ActionButton>
      )}
      {ready && free && c.id !== d.backup && (
        <ActionButton size="sm" variant="outline" label={`Dùng ${c.label} làm dự phòng`} run={async () => {
          if (!(await confirm({ title: `Dùng ${c.label} làm dự phòng?`, body: 'Khi bên chính lỗi, câu hỏi của khách được gửi tới đây.', action: 'Làm dự phòng' }))) return
          await api('PUT', '/ai/backup', { id: c.id })
          toast.success(`Đã đặt ${c.label} làm dự phòng.`)
          await refreshAi()
        }}>Làm dự phòng</ActionButton>
      )}
      {!env && !running && (
        <ActionButton size="sm" variant="outline" label={`Chạy lại câu hỏi mẫu với ${c.label}`} run={async () => {
          await api('POST', `/ai/configs/${c.id}/check`)
          await refreshAi()
        }}>Chạy lại câu hỏi mẫu</ActionButton>
      )}
      <Button size="sm" variant="outline" aria-label={`Tạo cấu hình mới từ ${c.label}`} onClick={onCopy}>Sửa thành bản mới</Button>
      {!env && free && c.id !== d.backup && !running && (
        <ActionButton size="sm" variant="destructive" label={`Xóa ${c.label}`} run={async () => {
          if (!(await confirm({ title: `Xóa cấu hình ${c.label}?`, body: 'Khóa API đã lưu cũng bị xóa, không khôi phục được.', action: 'Xóa', danger: true }))) return
          await api('DELETE', `/ai/configs/${c.id}`)
          toast.success('Đã xóa cấu hình.')
          await refreshAi()
        }}>Xóa</ActionButton>
      )}
    </ItemFooter>
  )
}

function Costs({ d }: { d: AiOverview }) {
  const { canEdit } = useSession()
  const calls = d.usage.reduce((n, u) => n + u.calls, 0)
  const guess = d.usage.reduce((n, u) => n + u.estimated, 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Chi phí tháng này</h2></CardTitle>
        <CardDescription>
          Tháng này: {usd(d.spent_usd)}{d.monthly_limit_usd === null ? ', chưa đặt giới hạn.' : ` trong giới hạn ${usd(d.monthly_limit_usd)}.`}
          {guess > 0 && ` Có ${guess}/${calls} lượt phải ước tính số token vì nhà cung cấp không báo.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-6">
        {d.usage.length ? (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Cấu hình</TableHead><TableHead className={numeric}>Lượt gọi</TableHead><TableHead className={numeric}>Lỗi</TableHead><TableHead className={numeric}>Token</TableHead><TableHead className={numeric}>Chi phí</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {d.usage.map((u) => (
                <TableRow key={u.config}>
                  <TableCell className="min-w-44 font-medium wrap-anywhere whitespace-normal text-foreground">{u.label}</TableCell>
                  <TableCell className={numeric}>{count(u.calls)}</TableCell><TableCell className={numeric}>{count(u.errors)}</TableCell>
                  <TableCell className={numeric}>{count(u.tokens_in + u.tokens_out)}</TableCell>
                  <TableCell className={numeric}>{u.calls && u.unpriced === u.calls ? 'Chưa có đơn giá' : usd(u.cost_usd)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <EmptyNote>Tháng này chưa có lượt gọi AI nào.</EmptyNote>}
        {canEdit && <LimitForm d={d} />}
        <p className="text-muted-foreground">Tới giới hạn thì bot ngừng trả lời câu hỏi luật cho tới tháng sau hoặc tới khi bạn tăng giới hạn. Đây là số hệ thống tự tính, hóa đơn của nhà cung cấp mới là số chính thức.</p>
      </CardContent>
    </Card>
  )
}

const numeric = 'text-right tabular-nums'

function LimitForm({ d }: { d: AiOverview }) {
  // Chưa sửa thì hiện số của máy chủ. Số liệu tự tải lại không ghi đè chữ đang gõ.
  const [edit, setEdit] = useState<{ limit?: string; warn?: string }>({})
  const limit = edit.limit ?? decimalText(d.monthly_limit_usd)
  const warn = edit.warn ?? String(d.warn_percent)
  const { busy, submit } = useSubmit(async () => {
    const n = decimal(limit)
    if (n !== null && !(n > 0)) return toast.error('Giới hạn phải là số lớn hơn 0, hoặc để trống.')
    if (n !== null && n <= d.spent_usd && !(await confirm({
      title: 'Đặt giới hạn thấp hơn mức đã dùng?', body: `Tháng này đã dùng ${usd(d.spent_usd)}. Đặt giới hạn này thì bot ngừng trả lời ngay.`, action: 'Vẫn lưu', danger: true,
    }))) return
    await api('PUT', '/ai/limit', { monthly_limit_usd: n, warn_percent: Number(warn) })
    toast.success(n === null ? 'Đã bỏ giới hạn.' : 'Đã lưu giới hạn.')
    await refreshAi()
    setEdit({})
  })
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4 md:flex-row md:items-end">
        <Field className="md:w-56">
          <FieldLabel htmlFor="ai-limit">Giới hạn mỗi tháng (USD)</FieldLabel>
          <Input id="ai-limit" inputMode="decimal" placeholder="Không giới hạn" value={limit} onChange={(e) => setEdit({ ...edit, limit: e.target.value })} />
        </Field>
        <Field className="md:w-56">
          <FieldLabel htmlFor="ai-warn">Cảnh báo khi dùng tới (%)</FieldLabel>
          <Input id="ai-warn" type="number" min={1} max={100} required value={warn} onChange={(e) => setEdit({ ...edit, warn: e.target.value })} />
        </Field>
        <Button type="submit" variant="outline" disabled={busy}>Lưu giới hạn</Button>
      </FieldGroup>
    </form>
  )
}
