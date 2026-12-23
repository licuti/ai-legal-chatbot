import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ActionButton, Actions, Empty, Icon, PageHeader, useSubmit } from '@/components/common'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Hint, Input, Label } from '@/components/ui/form'
import { Table, TableCell, TableHead } from '@/components/ui/table'
import { api, lawsQuery, uploadQuery } from '@/admin/lib/api'
import { queryClient, report } from '@/lib/http'
import { viDay } from '@/lib/format'
import { notify } from '@/lib/notify'
import { useSession } from '@/admin/lib/session'
import type { LawDocument, LawDraft, LawIndex } from '@/admin/lib/types'
import { cn } from '@/lib/utils'
import { LawDetail } from './law-detail'

const MAX_FILE = 20 * 1024 * 1024
const REVIEW = { none: 'AI chưa rà', running: 'AI đang rà soát', partial: 'AI rà chưa hết', done: 'AI đã rà' }

export const refreshLaws = () => Promise.all([
  queryClient.invalidateQueries({ queryKey: lawsQuery.queryKey }),
  queryClient.invalidateQueries({ queryKey: ['log'] }),
])

export function LawsView() {
  const index = useQuery(lawsQuery).data
  const [opened, setOpened] = useState<{ id: string; at: number } | null>(null)

  async function open(id: string) {
    await queryClient.fetchQuery({ ...uploadQuery(id), staleTime: 0 })
    setOpened({ id, at: Date.now() })
    window.scrollTo(0, 0)
  }
  if (!index) return <PageHeader title="Văn bản luật" />
  if (opened) {
    return (
      <LawDetail key={opened.at} id={opened.id} index={index} onReopen={() => open(opened.id)}
        onClose={async () => { await refreshLaws(); setOpened(null) }} />
    )
  }
  return <LawList index={index} onOpen={open} />
}

function LawList({ index, onOpen }: { index: LawIndex; onOpen: (id: string) => Promise<void> }) {
  const { canEdit } = useSession()
  const [ending, setEnding] = useState<LawDocument | null>(null)
  return (
    <>
      <PageHeader title="Văn bản luật" note="Bot chỉ trả lời theo các văn bản đang dùng ở đây.">
        {canEdit && <UploadButton onOpen={onOpen} />}
      </PageHeader>
      {index.drafts.length > 0 && (
        <Card>
          <CardTitle>Chờ duyệt, bot chưa dùng</CardTitle>
          <ul>{index.drafts.map((u) => <DraftItem key={u.id} u={u} onOpen={onOpen} />)}</ul>
        </Card>
      )}
      <Card>
        <CardTitle>Bot đang dùng</CardTitle>
        {index.documents.length ? (
          <div className="overflow-x-auto">
            <Table className="max-tab:block">
              <thead className="max-tab:hidden"><tr><TableHead>Văn bản</TableHead><TableHead>Lĩnh vực</TableHead><TableHead>Áp dụng</TableHead><TableHead><span className="sr">Thao tác</span></TableHead></tr></thead>
              <tbody className="max-tab:block">{index.documents.map((d) => <DocumentRow key={d.id} d={d} onOpen={onOpen} onEnd={() => setEnding(d)} />)}</tbody>
            </Table>
          </div>
        ) : <Empty>Kho luật đang trống. Tải lên một văn bản Word hoặc PDF có chữ để bắt đầu.</Empty>}
        {ending && <EndForm key={ending.id} d={ending} onClose={() => setEnding(null)} />}
      </Card>
    </>
  )
}

function UploadButton({ onOpen }: { onOpen: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_FILE) return notify('File lớn hơn 20 MB.', true)
    setBusy(true)
    notify(`Đang đọc ${file.name}…`)
    try {
      const d = await api<{ id: string }>('POST', `/laws/uploads?filename=${encodeURIComponent(file.name)}`, file)
      void refreshLaws()
      await onOpen(d.id)
      notify('Đã đọc xong. Kiểm tra thông tin rồi rà soát.')
    } catch (err) {
      report(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <label className={cn(buttonVariants(), 'relative focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-ring', busy && 'opacity-50')}>
      <Icon name="plus" />Tải văn bản lên
      <input type="file" accept=".docx,.pdf,.txt,.md,.html,.htm" disabled={busy} onChange={pick} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </label>
  )
}

function DraftItem({ u, onOpen }: { u: LawDraft; onOpen: (id: string) => Promise<void> }) {
  const { canEdit } = useSession()
  const name = u.title || u.filename
  return (
    <li className="flex items-center justify-between gap-3 border-b py-[11px] wrap-anywhere">
      <span>
        <b>{name}</b>
        <small className="block text-sm text-muted-foreground">
          {[u.doc_number, REVIEW[u.review_status], u.open_findings ? `còn ${u.open_findings} mục cần xem` : 'không còn mục nào'].filter(Boolean).join(', ')}
        </small>
      </span>
      <ActionButton variant="outline" className="flex-none" label={`Mở ${name}`} run={() => onOpen(u.id)}>{canEdit ? 'Duyệt tiếp' : 'Xem'}</ActionButton>
    </li>
  )
}

const cell = 'max-tab:block max-tab:border-0 max-tab:p-0 max-tab:py-0.5 max-tab:whitespace-normal'
const Mini = ({ children }: { children: string }) => <span className="text-muted-foreground tab:hidden">{children}: </span>

function DocumentRow({ d, onOpen, onEnd }: { d: LawDocument; onOpen: (id: string) => Promise<void>; onEnd: () => void }) {
  const { canEdit } = useSession()
  return (
    <tr className="max-tab:block max-tab:border-t max-tab:py-3.5 max-tab:first:border-0">
      <TableCell className={cn(cell, 'min-w-[200px] whitespace-normal')}>
        <b>{d.title}</b>
        <Hint>{d.doc_number}, {d.articles} Điều{d.source_quality === 'ocr_unverified' && ', từ bản quét'}</Hint>
      </TableCell>
      <TableCell className={cn(cell, 'whitespace-normal')}><Mini>Lĩnh vực</Mini>{d.fields.join(', ')}</TableCell>
      <TableCell className={cell}><Mini>Áp dụng</Mini>từ {viDay(d.effective_from)}{d.effective_to && ` đến trước ${viDay(d.effective_to)}`}</TableCell>
      <TableCell className={cn(cell, 'tab:text-right')}>
        {d.upload_id && <ActionButton variant="link" className="max-tab:mr-4 max-tab:px-0" label={`Xem ${d.title}`} run={() => onOpen(d.upload_id!)}>Xem</ActionButton>}
        {canEdit && <ActionButton variant="link" className="max-tab:px-0" label={`Đổi ngày hết hiệu lực của ${d.title} từ ${viDay(d.effective_from)}`} run={onEnd}>Đổi ngày hết hiệu lực</ActionButton>}
      </TableCell>
    </tr>
  )
}

function EndForm({ d, onClose }: { d: LawDocument; onClose: () => void }) {
  const [date, setDate] = useState(d.effective_to ?? '')
  const { busy, submit } = useSubmit(async () => {
    await api('PUT', `/laws/documents/${d.id}/end`, { effective_to: date || null })
    onClose()
    notify('Đã đổi ngày hết hiệu lực.')
    await refreshLaws()
  })
  return (
    <form onSubmit={submit} className="mt-[18px] rounded-[10px] bg-muted px-[18px] py-4">
      <Label htmlFor="law-end-date">Ngày hết hiệu lực</Label>
      <Hint>{d.title} ({d.doc_number}), áp dụng từ {viDay(d.effective_from)}</Hint>
      <Actions>
        <Input id="law-end-date" type="date" autoFocus value={date} onChange={(e) => setDate(e.target.value)} className="tab:w-[300px]" />
        <Button type="submit" disabled={busy}>Lưu ngày</Button>
        <Button variant="outline" onClick={onClose}>Đóng</Button>
      </Actions>
      <Hint>Từ ngày này bot thôi dùng văn bản. Để trống nếu văn bản vẫn còn hiệu lực.</Hint>
    </form>
  )
}
