import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ActionButton, Actions, DetailTitle, Empty, Facts, PageHeader, QueueItem, revealDetail, Split, useSubmit } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Checkbox, Field, Hint, Input, Label, NativeSelect, Textarea } from '@/components/ui/form'
import { numeric, Table, TableCell, TableHead } from '@/components/ui/table'
import { api, uploadQuery } from '@/admin/lib/api'
import { queryClient } from '@/lib/http'
import { dateTime, viDay } from '@/lib/format'
import { findingTitle, nearby, positionOf, reviewRows, type Selected } from '@/admin/lib/law-review'
import { confirm, notify } from '@/lib/notify'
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
      notify(done ? 'AI đã rà xong.' : 'AI rà chưa hết văn bản. Bạn có thể bấm rà lại.', !done)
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
    notify(typeof done === 'string' ? done : done(d))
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
    <>
      <ActionButton variant="link" run={async () => {
        if (!(await leaveEditor())) return
        if (dirty && !(await confirm({ title: 'Bỏ thông tin văn bản chưa lưu?', action: 'Bỏ thông tin', danger: true }))) return
        await onClose()
      }}>Về danh sách văn bản</ActionButton>
      <PageHeader title={<span id="law-title" tabIndex={-1} className="outline-none wrap-anywhere">{nameOf(up)}</span>}
        note={`${up.articles.length} Điều, tải lên bởi ${up.uploaded_by} ${dateTime(up.created_at)}`}>
        <Actions className="mt-0">
          <Badge variant={published ? 'ok' : 'warn'}>{published ? 'Bot đang dùng' : 'Bản nháp, bot chưa dùng'}</Badge>
          <a href={`/v1/admin${url}/file`} download>Tải file gốc</a>
        </Actions>
      </PageHeader>

      <MetaForm form={form} index={index} locked={locked} onChange={(f) => { setForm(f); setDirty(true) }}
        onSave={async () => { await saveForm(); notify('Đã lưu thông tin văn bản.') }} />

      <Card className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="flex-[1_1_320px]">
          <CardTitle>2. AI rà soát</CardTitle>
          <p role="status">{aiText}</p>
          {running && <progress aria-label="Tiến độ AI rà soát" max={up.review_total || 1} value={up.review_done} className="mt-2.5" />}
        </div>
        {!locked && !running && (
          <ActionButton run={async () => {
            if (!(await leaveEditor())) return
            await api('POST', `${url}/review`)
            await put(await api<LawUpload>('GET', url))
          }}>{up.review_status === 'none' ? 'Nhờ AI rà soát' : 'Rà lại'}</ActionButton>
        )}
      </Card>

      <Split
        id={PANEL}
        label="3. Duyệt các mục cần xem"
        queue={
          <>
            <div className="border-b px-4 py-3.5">
              <h2 className="mb-3 text-xl">3. Duyệt các mục cần xem</h2>
              <NativeSelect aria-label="Xem một Điều" value={selected.startsWith('a') ? selected.slice(1) : ''} onChange={(e) => pick(e.target.value ? `a${Number(e.target.value)}` : '')}>
                <option value="">Xem một Điều bất kỳ</option>
                {up.articles.map((a, i) => <option key={i} value={i}>{a.text.split('\n')[0].slice(0, 90)}</option>)}
              </NativeSelect>
            </div>
            <ul className="max-h-[340px] overflow-y-auto split:max-h-[620px]">
              {rows.map((r) => (
                <QueueItem key={r.id} current={r.id === selected} icon={r.must ? 'warn' : r.id === 'safe' ? 'check' : 'file'} tone={r.must ? 'bad' : undefined}
                  title={r.title} note={r.must ? `Bắt buộc. ${r.note}` : r.note} late={r.must} onPick={() => pick(r.id)} />
              ))}
            </ul>
            {!rows.length && <div className="m-4"><Empty>Không có mục nào cần xem.</Empty></div>}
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

      <Card className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3.5">
        <p role="status" className="flex-[1_1_320px] font-medium text-ink">{ready}</p>
        <Actions className="mt-0">
          {!locked && (
            <>
              <ActionButton variant="destructive" run={async () => {
                if (!(await confirm({ title: `Xóa bản nháp ${nameOf(up)}?`, body: 'File gốc và các chỗ đã sửa sẽ mất, không khôi phục được.', action: 'Xóa bản nháp', danger: true }))) return
                await api('DELETE', url)
                notify('Đã xóa bản nháp.')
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
                notify('Đã đưa vào sử dụng.')
                await onClose()
              }}>Đưa vào sử dụng</ActionButton>
            </>
          )}
          {canEdit && published && (
            <ActionButton variant="destructive" run={async () => {
              if (!(await confirm({ title: `Gỡ ${nameOf(up)} xuống?`, body: 'Bot thôi dùng văn bản này ngay. Bản nháp vẫn được giữ.', action: 'Gỡ xuống', danger: true }))) return
              await api('POST', `${url}/unpublish`)
              notify('Đã gỡ xuống. Bản nháp vẫn còn.')
              void refreshLaws()
              await onReopen()
            }}>Gỡ xuống</ActionButton>
          )}
        </Actions>
      </Card>
    </>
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
      <CardTitle>1. Thông tin văn bản</CardTitle>
      <Hint className="mb-2.5">Máy điền sẵn từ file. Hãy kiểm tra lại, nhất là ngày hiệu lực.</Hint>
      <form onSubmit={submit}>
        <div className="grid gap-3.5 tab:grid-cols-2 tab:gap-4">
          <Field label="Tên văn bản">{(p) => <Input {...p} {...bind('title')} maxLength={300} placeholder="Bộ luật Lao động 2019" />}</Field>
          <Field label="Số hiệu">{(p) => <Input {...p} {...bind('doc_number')} maxLength={50} placeholder="45/2019/QH14" />}</Field>
          <Field label="Loại">{(p) => <NativeSelect {...p} {...bind('doc_type')}>{index.doc_types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</NativeSelect>}</Field>
          <Field label="Có hiệu lực từ ngày">{(p) => <Input {...p} {...bind('effective_from')} type="date" />}</Field>
          <Field label="Nguồn chữ">
            {(p) => (
              <NativeSelect {...p} {...bind('source_quality')}>
                <option value="official_text">Bản Word hoặc PDF có chữ</option><option value="ocr_unverified">Bản quét đã nhận dạng chữ</option>
              </NativeSelect>
            )}
          </Field>
          <Field label="Địa chỉ nguồn (không bắt buộc)">{(p) => <Input {...p} {...bind('source_url')} type="url" maxLength={500} placeholder="https://" />}</Field>
        </div>
        <fieldset disabled={locked} className="mt-[22px] border-t pt-3">
          <legend className="pr-2 font-semibold text-ink">Lĩnh vực</legend>
          <div className="flex flex-wrap gap-x-[26px]">
            {index.fields.map((f) => (
              <label key={f.code} className="flex min-h-12 items-center gap-3 font-medium text-ink">
                <Checkbox checked={form.fields.includes(f.code)}
                  onChange={(e) => onChange({ ...form, fields: e.target.checked ? [...form.fields, f.code] : form.fields.filter((c) => c !== f.code) })} />
                {f.name}
              </label>
            ))}
          </div>
        </fieldset>
        {!locked && <Button type="submit" variant="outline" disabled={busy} className="mt-[18px]">Lưu thông tin</Button>}
      </form>
    </Card>
  )
}

type Change = (work: Promise<LawUpload>, done: string | ((d: LawUpload) => string)) => Promise<void>

function DismissButton({ f, change, variant }: { f: Finding; change: Change; variant: 'link' | 'outline' }) {
  return (
    <ActionButton variant={variant} label={`Bỏ qua ${f.quote || f.reason}`} run={async () => {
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
  if (!f && !article) return <p className="m-auto text-muted-foreground">Không còn mục nào. Chọn một Điều ở trên nếu muốn đọc lại.</p>
  const near = f?.kind === 'structure' ? nearby(up.articles, f.reason) : []
  return (
    <>
      {f && (
        <>
          <div className="flex gap-2">
            <Badge variant={f.level === 'must' ? 'bad' : 'warn'}>{f.level === 'must' ? 'Bắt buộc xử lý' : 'Nên xem'}</Badge>
            <Badge>{f.source === 'ai' ? 'AI đánh dấu' : 'Máy kiểm tra'}</Badge>
          </div>
          <DetailTitle>{findingTitle(f)}</DetailTitle>
          <p className="mt-3">{f.reason}</p>
          {f.suggestion && <Facts rows={[['Đang là', f.quote], ['Đề xuất', f.suggestion]]} />}
          {f.suggestion && !f.can_accept && <Hint className="mt-3">Đề xuất này đổi con số, nên bạn cần đối chiếu bản gốc và sửa tay.</Hint>}
        </>
      )}
      {article && (
        <>
          {!f && <DetailTitle>Điều {article.article}</DetailTitle>}
          {article.path.length > 0 && <Hint className="mt-3">{article.path.join(', ')}</Hint>}
          <ArticleText text={article.text} quote={f?.quote} />
        </>
      )}
      {near.length > 0 && !locked && <Hint className="mt-3">Điều bị thiếu thường nằm lẫn trong Điều ngay trước. Mở Điều đó, bấm Sửa tay rồi tách ra, hoặc chép phần thiếu từ bản gốc.</Hint>}
      {!locked && (
        <Actions>
          {f?.can_accept && <ActionButton run={() => change(api('POST', `/laws/findings/${f.id}/accept`), 'Đã sửa theo đề xuất.')}>Nhận đề xuất</ActionButton>}
          {near.slice(0, 2).map((at) => <Button key={at} variant="outline" onClick={() => onPick(`a${at}`)}>Mở Điều {up.articles[at].article}</Button>)}
          {article && <Button variant={f?.can_accept ? 'outline' : 'default'} onClick={() => onEdit(i)}>Sửa tay</Button>}
          {f && <DismissButton f={f} change={change} variant="outline" />}
        </Actions>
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
    <div ref={box} tabIndex={0} role="region" aria-label="Nội dung Điều" className="relative mt-4 max-h-[380px] overflow-auto rounded-[10px] border px-[18px] py-4 font-head text-base leading-[1.7] wrap-anywhere whitespace-pre-wrap text-ink">
      {at < 0 ? text : <>{text.slice(0, at)}<span ref={spot} className="bg-warnbg px-0.5 py-px shadow-[0_2px_0_var(--warn)]">{quote}</span>{text.slice(at + quote!.length)}</>}
    </div>
  )
}

function SafeMarks({ up, locked, change }: PanelProps) {
  const list = up.findings.filter((f) => f.level === 'safe')
  const cell = 'py-1.5 wrap-anywhere whitespace-normal'
  return (
    <>
      <DetailTitle>Các chỗ chỉ sửa dấu</DetailTitle>
      <Hint className="mt-3">AI đề xuất, máy đã kiểm tra là chỉ khác dấu tiếng Việt. Chỗ nào không đúng thì bỏ qua trước khi nhận tất cả.</Hint>
      <div tabIndex={0} role="region" aria-label="Danh sách sửa dấu" className="mt-4 max-h-[440px] overflow-auto">
        <Table>
          <thead><tr><TableHead>Điều</TableHead><TableHead>Đang là</TableHead><TableHead>Sửa thành</TableHead><TableHead><span className="sr">Thao tác</span></TableHead></tr></thead>
          <tbody>
            {list.map((f) => (
              <tr key={f.id}>
                <TableCell className={cell}>{f.article}</TableCell><TableCell className={cell}>{f.quote}</TableCell><TableCell className={cell}><b>{f.suggestion}</b></TableCell>
                <TableCell className={`${cell} ${numeric}`}>{!locked && <DismissButton f={f} change={change} variant="link" />}</TableCell>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {!locked && (
        <Actions>
          <ActionButton run={() => change(api<LawUpload & { accepted: number }>('POST', `/laws/uploads/${up.id}/accept-safe`), (d) => {
            const { accepted } = d as LawUpload & { accepted: number }
            return `Đã sửa dấu ${accepted} chỗ.${accepted < list.length ? ' Các chỗ còn lại cần sửa tay.' : ''}`
          })}>Nhận cả {list.length} chỗ</ActionButton>
        </Actions>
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
      <DetailTitle>Sửa Điều {article}</DetailTitle>
      <Label htmlFor="law-edit" className="mt-[18px]">Nội dung</Label>
      <Textarea ref={box} id="law-edit" rows={16} aria-describedby="law-edit-hint" value={text} onChange={(e) => setText(e.target.value)} className="min-h-[360px] font-head leading-[1.7] nav:text-base" />
      <Hint id="law-edit-hint">Dòng đầu là “Điều {article}. Tiêu đề”. Muốn tách thành hai Điều, xuống dòng rồi viết “Điều N. Tiêu đề”.</Hint>
      <Actions>
        <ActionButton run={() => {
          if (!text.trim()) return notify('Nội dung đang trống. Muốn bỏ hẳn Điều này thì bấm Xóa Điều.', true)
          return change(api('PUT', url, { article, text }), `Đã lưu Điều ${article}.`)
        }}>Lưu nội dung</ActionButton>
        <Button variant="outline" onClick={onCancel}>Không sửa nữa</Button>
        <ActionButton variant="destructive" label={`Xóa Điều ${article}`} run={async () => {
          if (!(await confirm({ title: `Xóa Điều ${article} khỏi bản nháp?`, action: 'Xóa Điều', danger: true }))) return
          await change(api('PUT', url, { article, text: '' }), `Đã xóa Điều ${article} khỏi bản nháp.`)
          onDeleted()
        }}>Xóa Điều</ActionButton>
      </Actions>
    </>
  )
}
