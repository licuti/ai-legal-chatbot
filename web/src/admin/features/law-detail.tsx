import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { CircleCheckIcon, DownloadIcon, FileTextIcon, TriangleAlertIcon, ArrowLeftIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, EmptyNote, Facts, Page, PageHeader, QueueItem, revealDetail, Split, useSubmit } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ItemGroup } from '@/components/ui/item'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Progress } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { api, uploadQuery } from '@/admin/lib/api'
import { queryClient } from '@/lib/http'
import { dateTime, viDay } from '@/lib/format'
import { findingTitle, nearby, positionOf, reviewRows, type Selected } from '@/admin/lib/law-review'
import { confirm } from '@/lib/confirm'
import { useSession } from '@/admin/lib/session'
import type { Finding, LawIndex, LawUpload } from '@/admin/lib/types'
import { refreshLaws } from './laws'

const nameOf = (u: LawUpload) => u.title || u.filename
const PANEL = 'law-panel'
const focusPanel = () => document.getElementById(PANEL)?.focus({ preventScroll: true })

type Form = Pick<LawUpload, 'doc_number' | 'title' | 'doc_type' | 'fields' | 'source_url' | 'source_quality'> & { effective_from: string }
const formOf = (u: LawUpload): Form => ({
  doc_number: u.doc_number, title: u.title, doc_type: u.doc_type, effective_from: u.effective_from ?? '',
  fields: u.fields, source_url: u.source_url, source_quality: u.source_quality,
})

type Props = { id: string; index: LawIndex; onReopen: () => Promise<void>; onClose: () => Promise<unknown> }

export function LawDetail(props: Props) {
  const up = useQuery(uploadQuery(props.id)).data
  return up ? <Detail {...props} up={up} /> : null
}

function Detail({ up, index, onReopen, onClose }: Props & { up: LawUpload }) {
  const { canEdit } = useSession()
  const [form, setForm] = useState(() => formOf(up))
  const [dirty, setDirty] = useState(false)
  const [picked, setPicked] = useState<Selected>('')
  const [editing, setEditing] = useState<number | null>(null)
  const url = `/laws/uploads/${up.id}`
  const published = up.status === 'published'
  const locked = !canEdit || published
  const running = up.review_status === 'running'
  const must = up.findings.filter((f) => f.level === 'must').length

  // Mục đang chọn đã xử lý xong thì chuyển sang mục đầu còn lại; đang sửa tay thì giữ nguyên chỗ.
  const rows = reviewRows(up.findings)
  const selected = picked.startsWith('a') || editing !== null || rows.some((r) => r.id === picked) ? picked : (rows[0]?.id ?? '')

  useEffect(() => document.getElementById('law-title')?.focus(), [])
  useEffect(() => {
    if (editing === null && !dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editing, dirty])

  const before = useRef(up.review_status)
  useEffect(() => {
    if (before.current === 'running' && up.review_status !== 'running') {
      const done = up.review_status === 'done'
      if (done) toast.success('AI đã rà xong.')
      else toast.warning('AI rà chưa hết văn bản. Bạn có thể bấm rà lại.')
    }
    before.current = up.review_status
  }, [up.review_status])

  /** Đặt bản mới máy chủ vừa trả về, bỏ lượt hỏi định kỳ còn dở để nó không ghi đè bản cũ lên. */
  async function put(d: LawUpload) {
    await queryClient.cancelQueries({ queryKey: uploadQuery(up.id).queryKey })
    queryClient.setQueryData(uploadQuery(up.id).queryKey, d)
    void refreshLaws()
  }
  async function change(work: Promise<LawUpload>, done: string | ((d: LawUpload) => string)) {
    const d = await work
    setEditing(null)
    await put(d)
    toast.success(typeof done === 'string' ? done : done(d))
    focusPanel()
  }
  async function saveForm() {
    const d = await api<LawUpload>('PUT', url, { ...form, effective_from: form.effective_from || null })
    setDirty(false)
    await put(d)
    return d
  }
  async function leaveEditor() {
    if (editing !== null && !(await confirm({ title: 'Bỏ phần đang sửa mà chưa lưu?', action: 'Bỏ phần sửa', danger: true }))) return false
    setEditing(null)
    return true
  }
  async function pick(id: Selected) {
    if (!(await leaveEditor())) return
    setPicked(id)
    revealDetail(PANEL)
    focusPanel()
  }

  const aiText = running
    ? `AI đang rà soát, đã xong ${up.review_done}/${up.review_total} phần. Bạn có thể rời trang này.`
    : {
        none: 'AI chưa rà soát văn bản này. Nội dung văn bản sẽ được gửi tới nhà cung cấp AI.',
        done: 'AI đã rà toàn bộ văn bản. AI có thể bỏ sót, nên hãy đối chiếu những chỗ quan trọng với bản gốc.',
        partial: `AI mới rà được ${up.review_done}/${up.review_total} phần. Bấm rà lại để đọc các phần còn thiếu.`,
      }[up.review_status as 'none' | 'done' | 'partial']
  const n = up.findings.length
  const ready = published ? 'Bot đang trả lời theo văn bản này. Muốn sửa thì gỡ xuống trước.'
    : (running ? 'Đợi AI rà xong rồi mới đưa vào sử dụng được.'
      : must ? `Còn ${must} mục bắt buộc xử lý trước khi đưa vào sử dụng.`
        : n ? `Còn ${n} mục chưa xem. Bạn vẫn có thể đưa vào sử dụng nếu chắc chắn.` : 'Không còn mục nào cần xem.') +
      (up.other_versions.length ? ` Kho đã có ${up.other_versions.length} phiên bản khác cùng số hiệu; phiên bản trước sẽ tự kết thúc vào ngày bản này có hiệu lực.` : '')

  return (
    <Page>
      <ActionButton variant="ghost" size="sm" className="self-start" run={async () => {
        if (!(await leaveEditor())) return
        if (dirty && !(await confirm({ title: 'Bỏ thông tin văn bản chưa lưu?', action: 'Bỏ thông tin', danger: true }))) return
        await onClose()
      }}><ArrowLeftIcon />Về danh sách văn bản</ActionButton>
      <PageHeader title={<span id="law-title" tabIndex={-1} className="outline-none wrap-anywhere">{nameOf(up)}</span>}
        note={`${up.articles.length} Điều, tải lên bởi ${up.uploaded_by} ${dateTime(up.created_at)}`}>
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone={published ? 'ok' : 'warn'}>{published ? 'Bot đang dùng' : 'Bản nháp, bot chưa dùng'}</StatusBadge>
          <a href={`/v1/admin${url}/file`} download className={buttonVariants({ variant: 'outline', size: 'sm', className: 'text-foreground' })}><DownloadIcon />Tải file gốc</a>
        </div>
      </PageHeader>

      <MetaForm form={form} index={index} locked={locked} onChange={(f) => { setForm(f); setDirty(true) }}
        onSave={async () => { await saveForm(); toast.success('Đã lưu thông tin văn bản.') }} />

      <Card>
        <CardHeader>
          <CardTitle><h2>2. AI rà soát</h2></CardTitle>
          <CardDescription role="status">{aiText}</CardDescription>
          {!locked && !running && (
            <CardAction>
              <ActionButton run={async () => {
                if (!(await leaveEditor())) return
                await api('POST', `${url}/review`)
                await put(await api<LawUpload>('GET', url))
              }}>{up.review_status === 'none' ? 'Nhờ AI rà soát' : 'Rà lại'}</ActionButton>
            </CardAction>
          )}
        </CardHeader>
        {running && <CardContent><Progress aria-label="Tiến độ AI rà soát" max={up.review_total || 1} value={up.review_done} /></CardContent>}
      </Card>

      <Split
        id={PANEL}
        label="3. Duyệt các mục cần xem"
        queue={
          <>
            <div className="grid gap-3 border-b p-4">
              <h2 className="text-base">3. Duyệt các mục cần xem</h2>
              <NativeSelect className="w-full" aria-label="Xem một Điều" value={selected.startsWith('a') ? selected.slice(1) : ''} onChange={(e) => pick(e.target.value ? `a${Number(e.target.value)}` : '')}>
                <NativeSelectOption value="">Xem một Điều bất kỳ</NativeSelectOption>
                {up.articles.map((a, i) => <NativeSelectOption key={i} value={i}>{a.text.split('\n')[0].slice(0, 90)}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <ItemGroup className="max-h-80 gap-0 overflow-y-auto lg:max-h-[620px]">
              {rows.map((r) => (
                <QueueItem key={r.id} current={r.id === selected} icon={r.must ? TriangleAlertIcon : r.id === 'safe' ? CircleCheckIcon : FileTextIcon} tone={r.must ? 'bad' : undefined}
                  title={r.title} note={r.must ? `Bắt buộc. ${r.note}` : r.note} late={r.must} onPick={() => pick(r.id)} />
              ))}
            </ItemGroup>
            {!rows.length && <div className="p-4"><EmptyNote>Không có mục nào cần xem.</EmptyNote></div>}
          </>
        }
      >
        {editing !== null && up.articles[editing] ? (
          <Editor key={editing} up={up} at={editing} quote={up.findings.find((f) => `f${f.id}` === selected)?.quote} change={change}
            onCancel={() => setEditing(null)} onDeleted={() => setPicked('')} />
        ) : (
          <Panel key={selected} up={up} selected={selected} locked={locked} change={change} onPick={pick}
            onEdit={(i) => { setPicked(selected); setEditing(i) }} />
        )}
      </Split>

      <Card>
        <CardContent className="flex-row flex-wrap items-center justify-between">
        <p role="status" className="min-w-64 flex-1 font-medium text-foreground">{ready}</p>
        <Buttons>
          {!locked && (
            <>
              <ActionButton variant="destructive" run={async () => {
                if (!(await confirm({ title: `Xóa bản nháp ${nameOf(up)}?`, body: 'File gốc và các chỗ đã sửa sẽ mất, không khôi phục được.', action: 'Xóa bản nháp', danger: true }))) return
                await api('DELETE', url)
                toast.success('Đã xóa bản nháp.')
                await onClose()
              }}>Xóa bản nháp</ActionButton>
              <ActionButton disabled={running || must > 0} run={async () => {
                if (!(await leaveEditor())) return
                const now = dirty ? await saveForm() : up // lưu thông tin có thể làm hiện thêm mục cần xem
                const left = now.findings.length
                if (now.findings.some((f) => f.level === 'must')) throw new Error('Còn mục bắt buộc phải xử lý.')
                const body = `${left ? `Còn ${left} mục chưa xem. ` : ''}Bot sẽ dùng văn bản này cho mọi khách có lĩnh vực tương ứng${now.effective_from ? `, với câu hỏi áp dụng từ ${viDay(now.effective_from)}` : ''}.`
                if (!(await confirm({ title: `Đưa ${nameOf(now)} vào sử dụng?`, body, action: 'Đưa vào sử dụng' }))) return
                await api('POST', `${url}/publish`, { accept_open: left > 0 })
                toast.success('Đã đưa vào sử dụng.')
                await onClose()
              }}>Đưa vào sử dụng</ActionButton>
            </>
          )}
          {canEdit && published && (
            <ActionButton variant="destructive" run={async () => {
              if (!(await confirm({ title: `Gỡ ${nameOf(up)} xuống?`, body: 'Bot thôi dùng văn bản này ngay. Bản nháp vẫn được giữ.', action: 'Gỡ xuống', danger: true }))) return
              await api('POST', `${url}/unpublish`)
              toast.success('Đã gỡ xuống. Bản nháp vẫn còn.')
              void refreshLaws()
              await onReopen()
            }}>Gỡ xuống</ActionButton>
          )}
        </Buttons>
        </CardContent>
      </Card>
    </Page>
  )
}

function MetaForm({ form, index, locked, onChange, onSave }: { form: Form; index: LawIndex; locked: boolean; onChange: (f: Form) => void; onSave: () => Promise<void> }) {
  const { busy, submit } = useSubmit(onSave)
  const bind = (key: Exclude<keyof Form, 'fields'>) => ({
    value: form[key], disabled: locked,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...form, [key]: e.target.value }),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>1. Thông tin văn bản</h2></CardTitle>
        <CardDescription>Máy điền sẵn từ file. Hãy kiểm tra lại, nhất là ngày hiệu lực.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            <div className="grid gap-6 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="law-title-input">Tên văn bản</FieldLabel>
                <Input id="law-title-input" {...bind('title')} maxLength={300} placeholder="Bộ luật Lao động 2019" />
              </Field>
              <Field>
                <FieldLabel htmlFor="law-number">Số hiệu</FieldLabel>
                <Input id="law-number" {...bind('doc_number')} maxLength={50} placeholder="45/2019/QH14" />
              </Field>
              <Field>
                <FieldLabel htmlFor="law-type">Loại</FieldLabel>
                <NativeSelect id="law-type" {...bind('doc_type')}>{index.doc_types.map((t) => <NativeSelectOption key={t.code} value={t.code}>{t.name}</NativeSelectOption>)}</NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="law-from">Có hiệu lực từ ngày</FieldLabel>
                <Input id="law-from" {...bind('effective_from')} type="date" />
              </Field>
              <Field>
                <FieldLabel htmlFor="law-quality">Nguồn chữ</FieldLabel>
                <NativeSelect id="law-quality" {...bind('source_quality')}>
                  <NativeSelectOption value="official_text">Bản Word hoặc PDF có chữ</NativeSelectOption><NativeSelectOption value="ocr_unverified">Bản quét đã nhận dạng chữ</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="law-source">Địa chỉ nguồn (không bắt buộc)</FieldLabel>
                <Input id="law-source" {...bind('source_url')} type="url" maxLength={500} placeholder="https://" />
              </Field>
            </div>
            <FieldSet>
              <FieldLegend variant="label">Lĩnh vực</FieldLegend>
              <FieldGroup data-slot="checkbox-group" className="flex-row flex-wrap gap-x-6">
                {index.fields.map((f) => (
                  <Field key={f.code} orientation="horizontal" className="w-auto" data-disabled={locked}>
                    <Checkbox id={`law-field-${f.code}`} disabled={locked} checked={form.fields.includes(f.code)}
                      onCheckedChange={(on) => onChange({ ...form, fields: on ? [...form.fields, f.code] : form.fields.filter((c) => c !== f.code) })} />
                    <FieldLabel htmlFor={`law-field-${f.code}`}>{f.name}</FieldLabel>
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
            {!locked && <Button type="submit" variant="outline" disabled={busy} className="self-start">Lưu thông tin</Button>}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

const Buttons = (props: React.ComponentProps<'div'>) => <div className="flex flex-wrap gap-2" {...props} />
const Title = (props: React.ComponentProps<'h2'>) => <h2 className="text-2xl wrap-anywhere" {...props} />
const Note = (props: React.ComponentProps<'p'>) => <p className="text-muted-foreground" {...props} />

type Change = (work: Promise<LawUpload>, done: string | ((d: LawUpload) => string)) => Promise<void>

function DismissButton({ f, change, small }: { f: Finding; change: Change; small?: boolean }) {
  return (
    <ActionButton variant="outline" size={small ? 'sm' : 'default'} label={`Bỏ qua ${f.quote || f.reason}`} run={async () => {
      if (f.level === 'must' && !(await confirm({ title: 'Bỏ qua mục bắt buộc này?', body: `${f.reason}\n\nBạn đã đối chiếu bản gốc và chắc chắn không phải lỗi?`, action: 'Bỏ qua', danger: true }))) return
      await change(api('POST', `/laws/findings/${f.id}/dismiss`), 'Đã bỏ qua mục này.')
    }}>Bỏ qua</ActionButton>
  )
}

type PanelProps = { up: LawUpload; selected: Selected; locked: boolean; change: Change; onEdit: (i: number) => void; onPick: (id: Selected) => void }

function Panel(props: PanelProps) {
  const { up, selected, locked, change, onEdit, onPick } = props
  if (selected === 'safe') return <SafeMarks {...props} />
  const f = up.findings.find((x) => `f${x.id}` === selected)
  const i = selected.startsWith('a') ? Number(selected.slice(1)) : f ? positionOf(up.articles, f) : -1
  const article = up.articles[i]
  if (!f && !article) return <EmptyNote>Không còn mục nào. Chọn một Điều ở trên nếu muốn đọc lại.</EmptyNote>
  const near = f?.kind === 'structure' ? nearby(up.articles, f.reason) : []
  return (
    <>
      {f && (
        <>
          <div className="flex gap-2">
            <StatusBadge tone={f.level === 'must' ? 'bad' : 'warn'}>{f.level === 'must' ? 'Bắt buộc xử lý' : 'Nên xem'}</StatusBadge>
            <StatusBadge>{f.source === 'ai' ? 'AI đánh dấu' : 'Máy kiểm tra'}</StatusBadge>
          </div>
          <Title>{findingTitle(f)}</Title>
          <p>{f.reason}</p>
          {f.suggestion && <Facts rows={[['Đang là', f.quote], ['Đề xuất', f.suggestion]]} />}
          {f.suggestion && !f.can_accept && <Note>Đề xuất này đổi con số, nên bạn cần đối chiếu bản gốc và sửa tay.</Note>}
        </>
      )}
      {article && (
        <>
          {!f && <Title>Điều {article.article}</Title>}
          {article.path.length > 0 && <Note>{article.path.join(', ')}</Note>}
          <ArticleText text={article.text} quote={f?.quote} />
        </>
      )}
      {near.length > 0 && !locked && <Note>Điều bị thiếu thường nằm lẫn trong Điều ngay trước. Mở Điều đó, bấm Sửa tay rồi tách ra, hoặc chép phần thiếu từ bản gốc.</Note>}
      {!locked && (
        <Buttons>
          {f?.can_accept && <ActionButton run={() => change(api('POST', `/laws/findings/${f.id}/accept`), 'Đã sửa theo đề xuất.')}>Nhận đề xuất</ActionButton>}
          {near.slice(0, 2).map((at) => <Button key={at} variant="outline" onClick={() => onPick(`a${at}`)}>Mở Điều {up.articles[at].article}</Button>)}
          {article && <Button variant={f?.can_accept ? 'outline' : 'default'} onClick={() => onEdit(i)}>Sửa tay</Button>}
          {f && <DismissButton f={f} change={change} />}
        </Buttons>
      )}
    </>
  )
}

function ArticleText({ text, quote }: { text: string; quote?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const spot = useRef<HTMLSpanElement>(null)
  const at = quote ? text.indexOf(quote) : -1
  useEffect(() => {
    if (box.current && spot.current) box.current.scrollTop = Math.max(0, spot.current.offsetTop - 60)
  }, [text, quote])
  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Nội dung Điều" className="relative max-h-96 overflow-auto rounded-lg border p-4 font-head text-base leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground">
      {at < 0 ? text : <>{text.slice(0, at)}<span ref={spot} className="border-b-2 border-warn bg-warnbg">{quote}</span>{text.slice(at + quote!.length)}</>}
    </div>
  )
}

function SafeMarks({ up, locked, change }: PanelProps) {
  const list = up.findings.filter((f) => f.level === 'safe')
  const cell = 'wrap-anywhere whitespace-normal'
  return (
    <>
      <Title>Các chỗ chỉ sửa dấu</Title>
      <Note>AI đề xuất, máy đã kiểm tra là chỉ khác dấu tiếng Việt. Chỗ nào không đúng thì bỏ qua trước khi nhận tất cả.</Note>
      <div tabIndex={0} role="region" aria-label="Danh sách sửa dấu" className="max-h-[440px] overflow-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Điều</TableHead><TableHead>Đang là</TableHead><TableHead>Sửa thành</TableHead><TableHead><span className="sr-only">Thao tác</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {list.map((f) => (
              <TableRow key={f.id}>
                <TableCell className={cell}>{f.article}</TableCell><TableCell className={cell}>{f.quote}</TableCell><TableCell className={cell}><b>{f.suggestion}</b></TableCell>
                <TableCell className="text-right">{!locked && <DismissButton f={f} change={change} small />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!locked && (
        <Buttons>
          <ActionButton run={() => change(api<LawUpload & { accepted: number }>('POST', `/laws/uploads/${up.id}/accept-safe`), (d) => {
            const { accepted } = d as LawUpload & { accepted: number }
            return `Đã sửa dấu ${accepted} chỗ.${accepted < list.length ? ' Các chỗ còn lại cần sửa tay.' : ''}`
          })}>Nhận cả {list.length} chỗ</ActionButton>
        </Buttons>
      )}
    </>
  )
}

function Editor({ up, at, quote, change, onCancel, onDeleted }: { up: LawUpload; at: number; quote?: string; change: Change; onCancel: () => void; onDeleted: () => void }) {
  const { article, text: original } = up.articles[at]
  const [text, setText] = useState(original)
  const box = useRef<HTMLTextAreaElement>(null)
  const url = `/laws/uploads/${up.id}/articles/${at}`
  useEffect(() => {
    const t = box.current!
    t.focus()
    const from = quote ? t.value.indexOf(quote) : -1
    if (from >= 0) t.setSelectionRange(from, from + quote!.length)
  }, [])
  return (
    <>
      <Title>Sửa Điều {article}</Title>
      <Field>
        <FieldLabel htmlFor="law-edit">Nội dung</FieldLabel>
        <Textarea ref={box} id="law-edit" aria-describedby="law-edit-hint" value={text} onChange={(e) => setText(e.target.value)} className="max-h-[60vh] min-h-80 font-head leading-relaxed md:text-base" />
        <FieldDescription id="law-edit-hint">Dòng đầu là “Điều {article}. Tiêu đề”. Muốn tách thành hai Điều, xuống dòng rồi viết “Điều N. Tiêu đề”.</FieldDescription>
      </Field>
      <Buttons>
        <ActionButton run={() => {
          if (!text.trim()) return toast.error('Nội dung đang trống. Muốn bỏ hẳn Điều này thì bấm Xóa Điều.')
          return change(api('PUT', url, { article, text }), `Đã lưu Điều ${article}.`)
        }}>Lưu nội dung</ActionButton>
        <Button variant="outline" onClick={onCancel}>Không sửa nữa</Button>
        <ActionButton variant="destructive" label={`Xóa Điều ${article}`} run={async () => {
          if (!(await confirm({ title: `Xóa Điều ${article} khỏi bản nháp?`, action: 'Xóa Điều', danger: true }))) return
          await change(api('PUT', url, { article, text: '' }), `Đã xóa Điều ${article} khỏi bản nháp.`)
          onDeleted()
        }}>Xóa Điều</ActionButton>
      </Buttons>
    </>
  )
}
