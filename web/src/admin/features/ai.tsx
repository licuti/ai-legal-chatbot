import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ActionButton, Actions, Empty, Icon, PageHeader, useSubmit } from '@/components/common'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Field, Hint, Input } from '@/components/ui/form'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { aiQuery, api } from '@/admin/lib/api'
import { queryClient } from '@/lib/http'
import { count, dateTime, decimal, decimalText, usd } from '@/lib/format'
import { confirm, notify } from '@/lib/notify'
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
    <>
      <PageHeader title="Nhà cung cấp AI" note="Chọn mô hình AI viết câu trả lời cho mọi khách.">
        {canEdit && <Button onClick={() => openForm(null)}><Icon name="plus" />Thêm cấu hình</Button>}
      </PageHeader>
      {d && (
        <>
          {aiAlerts(d).map((a) => (
            <div key={a.text} className={cn('mb-5 flex items-center gap-5 rounded-xl px-5 py-4', a.bad ? 'bg-badbg text-destructive' : 'bg-warnbg text-[#5b3300]')}>
              <Icon name="warn" /><p>{a.text}</p>
            </div>
          ))}
          <InUse d={d} />
          {form && <AiForm key={form.at} from={form.from} onClose={() => setForm(null)} />}
          <Card>
            <CardTitle>Cấu hình đã lưu</CardTitle>
            <ul>{[...d.configs, ...(d.env ? [d.env] : [])].map((c) => <ConfigItem key={c.id} c={c} d={d} onCopy={() => openForm(c)} />)}</ul>
            {!d.configs.length && !d.env && <Empty>Chưa có cấu hình nào. Bấm Thêm cấu hình để bắt đầu.</Empty>}
          </Card>
          <Costs d={d} />
        </>
      )}
    </>
  )
}

function InUse({ d }: { d: AiOverview }) {
  const { canEdit } = useSession()
  const big = 'block font-head text-[21px] leading-[1.4] text-ink wrap-anywhere'
  const small = 'font-sans text-[14.5px] font-medium tracking-normal text-muted-foreground'
  return (
    <Card aria-label="Đang dùng" className="grid gap-5 tab:grid-cols-2 tab:gap-9">
      <div>
        <h3 className={small}>Bot đang dùng</h3>
        <b className={big}>{nameOf(d, d.active)}</b>
        <Hint>{detail(find(d, d.active))}</Hint>
        {canEdit && d.previous && (
          <Actions>
            <ActionButton variant="outline" run={async () => {
              if (!(await confirm({ title: `Quay lại dùng ${nameOf(d, d.previous!)}?`, action: 'Quay lại' }))) return
              await api('POST', '/ai/undo')
              notify('Đã quay lại cấu hình trước.')
              await refreshAi()
            }}>Quay lại {nameOf(d, d.previous)}</ActionButton>
          </Actions>
        )}
      </div>
      <div>
        <h3 className={small}>Dự phòng khi bên trên lỗi</h3>
        <b className={big}>{d.backup ? nameOf(d, d.backup) : 'Chưa có'}</b>
        <Hint>{d.backup ? detail(find(d, d.backup)) : 'Bên đang dùng lỗi thì khách không nhận được câu trả lời. Chọn một cấu hình đã đạt ở dưới để làm dự phòng.'}</Hint>
        {canEdit && d.backup && (
          <Actions>
            <ActionButton variant="outline" run={async () => {
              await api('PUT', '/ai/backup', { id: null })
              notify('Đã bỏ dự phòng.')
              await refreshAi()
            }}>Bỏ dự phòng</ActionButton>
          </Actions>
        )}
      </div>
    </Card>
  )
}

function stateOf(c: AiConfig, d: AiOverview): [BadgeVariant, string] {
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
    <li className="border-b py-[18px] last:border-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="text-[17px] wrap-anywhere text-ink">{c.label}</b><Badge variant={tone}>{state}</Badge></div>
      <Hint>{detail(c)}</Hint>
      {running && (
        <>
          <p role="status" className="mt-2.5">Đã xong {c.check_done}/{c.check_total} câu. Bạn có thể rời trang, việc này vẫn chạy.</p>
          <progress aria-label="Tiến độ chạy câu hỏi mẫu" max={c.check_total} value={c.check_done} className="mt-2.5" />
        </>
      )}
      {c.check_note && <p className={cn('mt-2.5', c.check_status === 'failed' && 'text-destructive')}>{c.check_note}{c.checked_at && ` (${dateTime(c.checked_at)})`}</p>}
      {!!c.check_results?.length && <Cases list={c.check_results} />}
      {canEdit && <ConfigActions c={c} d={d} onCopy={onCopy} />}
    </li>
  )
}

const RESULT: Record<AiCase['status'], [BadgeVariant, string]> = {
  passed: ['ok', 'Đạt'], failed: ['bad', 'Chưa đạt'], error: ['bad', 'Lỗi'], skipped: ['default', 'Bỏ qua'],
}
function Cases({ list }: { list: AiCase[] }) {
  return (
    <details>
      <summary className="py-3 font-medium text-primary">Xem từng câu trả lời</summary>
      <ul>
        {list.map((r, i) => (
          <li key={i} className="border-t py-3 wrap-anywhere">
            <Badge variant={RESULT[r.status][0]} className="mr-2">{RESULT[r.status][1]}</Badge><b className="text-[17px] text-ink">{r.question}</b>
            {r.kind === 'refuse' && <Hint>Câu thử không có căn cứ: đạt khi mô hình nói là chưa đủ căn cứ.</Hint>}
            {r.note && <p className="mt-1.5 text-destructive">{r.note}</p>}
            {r.answer && <p className="mt-1.5 whitespace-pre-wrap">{r.answer}</p>}
            {r.cited.length > 0 && <Hint>Dẫn: {r.cited.join(', ')}</Hint>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function ConfigActions({ c, d, onCopy }: { c: AiConfig; d: AiOverview; onCopy: () => void }) {
  const env = c.id === 'env'
  const free = c.id !== d.active
  const ready = env || c.check_status === 'passed'
  const running = c.check_status === 'running'
  const home = c.provider === 'other' ? c.base_url : WHO[c.provider]
  return (
    <Actions className="mt-3">
      {ready && free && (
        <ActionButton label={`Áp dụng ${c.label}`} run={async () => {
          const body = `Từ lúc này câu hỏi của khách được gửi tới ${home}. Nếu đổi sang công ty khác, hãy cập nhật tên nhà cung cấp trong trang điều khoản và báo cho khách.`
          if (!(await confirm({ title: `Cho bot dùng ${c.label}?`, body, action: 'Áp dụng' }))) return
          await api('POST', '/ai/apply', { id: c.id })
          notify(`Bot đã chuyển sang ${c.label}.`)
          await refreshAi()
        }}>Áp dụng</ActionButton>
      )}
      {ready && free && c.id !== d.backup && (
        <ActionButton variant="outline" label={`Dùng ${c.label} làm dự phòng`} run={async () => {
          if (!(await confirm({ title: `Dùng ${c.label} làm dự phòng?`, body: 'Khi bên chính lỗi, câu hỏi của khách được gửi tới đây.', action: 'Làm dự phòng' }))) return
          await api('PUT', '/ai/backup', { id: c.id })
          notify(`Đã đặt ${c.label} làm dự phòng.`)
          await refreshAi()
        }}>Làm dự phòng</ActionButton>
      )}
      {!env && !running && (
        <ActionButton variant="outline" label={`Chạy lại câu hỏi mẫu với ${c.label}`} run={async () => {
          await api('POST', `/ai/configs/${c.id}/check`)
          await refreshAi()
        }}>Chạy lại câu hỏi mẫu</ActionButton>
      )}
      <Button variant="outline" aria-label={`Tạo cấu hình mới từ ${c.label}`} onClick={onCopy}>Sửa thành bản mới</Button>
      {!env && free && c.id !== d.backup && !running && (
        <ActionButton variant="destructive" label={`Xóa ${c.label}`} run={async () => {
          if (!(await confirm({ title: `Xóa cấu hình ${c.label}?`, body: 'Khóa API đã lưu cũng bị xóa, không khôi phục được.', action: 'Xóa', danger: true }))) return
          await api('DELETE', `/ai/configs/${c.id}`)
          notify('Đã xóa cấu hình.')
          await refreshAi()
        }}>Xóa</ActionButton>
      )}
    </Actions>
  )
}

function Costs({ d }: { d: AiOverview }) {
  const { canEdit } = useSession()
  const calls = d.usage.reduce((n, u) => n + u.calls, 0)
  const guess = d.usage.reduce((n, u) => n + u.estimated, 0)
  return (
    <Card>
      <CardTitle>Chi phí tháng này</CardTitle>
      <p className="mb-3">
        Tháng này: {usd(d.spent_usd)}{d.monthly_limit_usd === null ? ', chưa đặt giới hạn.' : ` trong giới hạn ${usd(d.monthly_limit_usd)}.`}
        {guess > 0 && ` Có ${guess}/${calls} lượt phải ước tính số token vì nhà cung cấp không báo.`}
      </p>
      {d.usage.length ? (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr><TableHead>Cấu hình</TableHead><TableHead className={numeric}>Lượt gọi</TableHead><TableHead className={numeric}>Lỗi</TableHead><TableHead className={numeric}>Token</TableHead><TableHead className={numeric}>Chi phí</TableHead></tr>
            </thead>
            <tbody>
              {d.usage.map((u) => (
                <tr key={u.config}>
                  <TableCell className="min-w-[180px] wrap-anywhere whitespace-normal"><b>{u.label}</b></TableCell>
                  <TableCell className={numeric}>{count(u.calls)}</TableCell><TableCell className={numeric}>{count(u.errors)}</TableCell>
                  <TableCell className={numeric}>{count(u.tokens_in + u.tokens_out)}</TableCell>
                  <TableCell className={numeric}>{u.calls && u.unpriced === u.calls ? 'Chưa có đơn giá' : usd(u.cost_usd)}</TableCell>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : <Empty>Tháng này chưa có lượt gọi AI nào.</Empty>}
      {canEdit && <LimitForm d={d} />}
      <Hint className="mt-3">Tới giới hạn thì bot ngừng trả lời câu hỏi luật cho tới tháng sau hoặc tới khi bạn tăng giới hạn. Đây là số hệ thống tự tính, hóa đơn của nhà cung cấp mới là số chính thức.</Hint>
    </Card>
  )
}

function LimitForm({ d }: { d: AiOverview }) {
  // Chưa sửa thì hiện số của máy chủ. Số liệu tự tải lại không ghi đè chữ đang gõ.
  const [edit, setEdit] = useState<{ limit?: string; warn?: string }>({})
  const limit = edit.limit ?? decimalText(d.monthly_limit_usd)
  const warn = edit.warn ?? String(d.warn_percent)
  const { busy, submit } = useSubmit(async () => {
    const n = decimal(limit)
    if (n !== null && !(n > 0)) return notify('Giới hạn phải là số lớn hơn 0, hoặc để trống.', true)
    if (n !== null && n <= d.spent_usd && !(await confirm({
      title: 'Đặt giới hạn thấp hơn mức đã dùng?', body: `Tháng này đã dùng ${usd(d.spent_usd)}. Đặt giới hạn này thì bot ngừng trả lời ngay.`, action: 'Vẫn lưu', danger: true,
    }))) return
    await api('PUT', '/ai/limit', { monthly_limit_usd: n, warn_percent: Number(warn) })
    notify(n === null ? 'Đã bỏ giới hạn.' : 'Đã lưu giới hạn.')
    await refreshAi()
    setEdit({})
  })
  return (
    <form onSubmit={submit} className="mt-[26px] flex flex-wrap items-end gap-4">
      <Field label="Giới hạn mỗi tháng (USD)" className="max-tab:w-full tab:w-[220px]">
        {(p) => <Input {...p} inputMode="decimal" placeholder="Không giới hạn" value={limit} onChange={(e) => setEdit({ ...edit, limit: e.target.value })} />}
      </Field>
      <Field label="Cảnh báo khi dùng tới (%)" className="max-tab:w-full tab:w-[220px]">
        {(p) => <Input {...p} type="number" min={1} max={100} required value={warn} onChange={(e) => setEdit({ ...edit, warn: e.target.value })} />}
      </Field>
      <Button type="submit" variant="outline" disabled={busy}>Lưu giới hạn</Button>
    </form>
  )
}
