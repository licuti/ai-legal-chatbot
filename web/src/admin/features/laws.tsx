import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Page, PageHeader, useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, lawsQuery, uploadQuery } from '@/admin/lib/api'
import { queryClient, report } from '@/lib/http'
import { viDay } from '@/lib/format'
import { useSession } from '@/admin/lib/session'
import type { LawDocument, LawDraft, LawIndex } from '@/admin/lib/types'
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
    <Page>
      <PageHeader title="Văn bản luật" note="Bot chỉ trả lời theo các văn bản đang dùng ở đây.">
        {canEdit && <UploadButton onOpen={onOpen} />}
      </PageHeader>
      {index.drafts.length > 0 && (
        <Card>
          <CardHeader><CardTitle><h2>Chờ duyệt, bot chưa dùng</h2></CardTitle></CardHeader>
          <CardContent><ItemGroup className="gap-2">{index.drafts.map((u) => <DraftItem key={u.id} u={u} onOpen={onOpen} />)}</ItemGroup></CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle><h2>Bot đang dùng</h2></CardTitle></CardHeader>
        <CardContent>
          {index.documents.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Văn bản</TableHead><TableHead className="max-md:hidden">Lĩnh vực</TableHead><TableHead className="max-md:hidden">Áp dụng</TableHead>
                  <TableHead><span className="sr-only">Thao tác</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>{index.documents.map((d) => <DocumentRow key={d.id} d={d} onOpen={onOpen} onEnd={() => setEnding(d)} />)}</TableBody>
            </Table>
          ) : <EmptyNote>Kho luật đang trống. Tải lên một văn bản Word hoặc PDF có chữ để bắt đầu.</EmptyNote>}
          {ending && <EndForm key={ending.id} d={ending} onClose={() => setEnding(null)} />}
        </CardContent>
      </Card>
    </Page>
  )
}

function UploadButton({ onOpen }: { onOpen: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_FILE) return toast.error('File lớn hơn 20 MB.')
    setBusy(true)
    const reading = toast.loading(`Đang đọc ${file.name}…`)
    try {
      const d = await api<{ id: string }>('POST', `/laws/uploads?filename=${encodeURIComponent(file.name)}`, file)
      void refreshLaws()
      await onOpen(d.id)
      toast.success('Đã đọc xong. Kiểm tra thông tin rồi rà soát.', { id: reading })
    } catch (err) {
      toast.dismiss(reading)
      report(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button disabled={busy} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <UploadIcon />}Tải văn bản lên</Button>
      <input ref={input} type="file" hidden aria-label="Chọn file văn bản" accept=".docx,.pdf,.txt,.md,.html,.htm" onChange={pick} />
    </>
  )
}

function DraftItem({ u, onOpen }: { u: LawDraft; onOpen: (id: string) => Promise<void> }) {
  const { canEdit } = useSession()
  const name = u.title || u.filename
  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemContent className="min-w-40">
        <ItemTitle className="line-clamp-none wrap-anywhere">{name}</ItemTitle>
        <ItemDescription>{[u.doc_number, REVIEW[u.review_status], u.open_findings ? `còn ${u.open_findings} mục cần xem` : 'không còn mục nào'].filter(Boolean).join(', ')}</ItemDescription>
      </ItemContent>
      <ItemActions><ActionButton variant="outline" size="sm" label={`Mở ${name}`} run={() => onOpen(u.id)}>{canEdit ? 'Duyệt tiếp' : 'Xem'}</ActionButton></ItemActions>
    </Item>
  )
}

function DocumentRow({ d, onOpen, onEnd }: { d: LawDocument; onOpen: (id: string) => Promise<void>; onEnd: () => void }) {
  const { canEdit } = useSession()
  const applied = `từ ${viDay(d.effective_from)}${d.effective_to ? ` đến trước ${viDay(d.effective_to)}` : ''}`
  return (
    <TableRow>
      <TableCell className="min-w-44 whitespace-normal">
        <div className="font-medium text-foreground">{d.title}</div>
        <div className="text-muted-foreground">{d.doc_number}, {d.articles} Điều{d.source_quality === 'ocr_unverified' && ', từ bản quét'}</div>
        {/* Điện thoại không đủ chỗ cho hai cột lĩnh vực và ngày áp dụng, nên ghi dưới tên văn bản. */}
        <div className="text-muted-foreground md:hidden">{d.fields.join(', ')}. Áp dụng {applied}</div>
      </TableCell>
      <TableCell className="whitespace-normal max-md:hidden">{d.fields.join(', ')}</TableCell>
      <TableCell className="max-md:hidden">{applied}</TableCell>
      <TableCell>
        <div className="flex justify-end gap-2 max-md:flex-col">
          {d.upload_id && <ActionButton variant="outline" size="sm" label={`Xem ${d.title}`} run={() => onOpen(d.upload_id!)}>Xem</ActionButton>}
          {canEdit && <ActionButton variant="outline" size="sm" label={`Đổi ngày hết hiệu lực của ${d.title} từ ${viDay(d.effective_from)}`} run={onEnd}>Đổi ngày hết</ActionButton>}
        </div>
      </TableCell>
    </TableRow>
  )
}

function EndForm({ d, onClose }: { d: LawDocument; onClose: () => void }) {
  const [date, setDate] = useState(d.effective_to ?? '')
  const { busy, submit } = useSubmit(async () => {
    await api('PUT', `/laws/documents/${d.id}/end`, { effective_to: date || null })
    onClose()
    toast.success('Đã đổi ngày hết hiệu lực.')
    await refreshLaws()
  })
  return (
    <form onSubmit={submit} className="rounded-lg border p-4">
      <Field>
        <FieldLabel htmlFor="law-end-date">Ngày hết hiệu lực</FieldLabel>
        <FieldDescription>{d.title} ({d.doc_number}), áp dụng từ {viDay(d.effective_from)}</FieldDescription>
        <div className="flex flex-wrap gap-2">
          <Input id="law-end-date" aria-describedby="law-end-hint" type="date" autoFocus value={date} onChange={(e) => setDate(e.target.value)} className="md:w-52" />
          <Button type="submit" disabled={busy}>Lưu ngày</Button>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
        </div>
        <FieldDescription id="law-end-hint">Từ ngày này bot thôi dùng văn bản. Để trống nếu văn bản vẫn còn hiệu lực.</FieldDescription>
      </Field>
    </form>
  )
}
