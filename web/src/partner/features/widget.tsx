import { useState } from 'react'
import { ActionButton, Actions, Icon, PageHeader, useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Field, Hint, Input, NativeSelect, Textarea } from '@/components/ui/form'
import { confirm, notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { api, refresh } from '../lib/api'
import { copy } from '../lib/copy'
import { DEFAULT_COLOR, DEFAULT_TITLE, DEFAULT_WELCOME, oneLine, snippet, textOn, type Look } from '../lib/snippet'
import type { Tenant } from '../lib/types'

const COLORS = [[DEFAULT_COLOR, 'Xanh dương'], ['#0b6b4f', 'Xanh lá'], ['#7a1838', 'Đỏ mận'], ['#8a4b00', 'Nâu'], ['#26262b', 'Đen']]
type Props = { tenant: Tenant; publicKey: string | null; onPublicKey: (key: string) => void }

export function WidgetView({ tenant, publicKey, onPublicKey }: Props) {
  const [look, setLook] = useState<Look>({ title: '', welcome: '', color: DEFAULT_COLOR, side: 'right' })
  return (
    <>
      <PageHeader title="Khung chat" note="Thay đổi hiện ngay ở bản xem trước, và có hiệu lực khi bạn dán mã nhúng mới." />
      <div className="grid items-start gap-5 wide:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 max-wide:-mb-5">
          <Origins origins={tenant.origins} />
          <LookForm look={look} onLook={(change) => setLook({ ...look, ...change })} />
          <Embed look={look} publicKey={publicKey} onPublicKey={onPublicKey} />
        </div>
        <Preview look={look} scope={tenant.fields.filter((f) => f.enabled).map((f) => f.name).join(', ')} />
      </div>
    </>
  )
}

function Origins({ origins }: { origins: string[] }) {
  const [origin, setOrigin] = useState('')
  const { busy, submit } = useSubmit(async () => {
    await api('POST', '/origins', { origin: origin.trim() })
    setOrigin('')
    notify('Đã thêm trang web.')
    await refresh('tenant')
  })
  return (
    <Card>
      <CardTitle>Trang web được gắn khung chat</CardTitle>
      <ul className="mb-3.5">
        {!origins.length && <li className="border-b py-[11px] text-sm text-muted-foreground">Chưa có trang web nào nên khung chat chưa chạy được. Thêm địa chỉ trang web của bạn bên dưới.</li>}
        {origins.map((o) => (
          <li key={o} className="flex items-center justify-between gap-3 border-b py-[11px] wrap-anywhere">
            <span>{o}</span>
            <ActionButton variant="outline" className="flex-none" label={`Xóa ${o}`} run={async () => {
              if (!(await confirm({ title: `Xóa ${o}?`, body: 'Khung chat trên trang này sẽ ngừng hoạt động.', action: 'Xóa trang web', danger: true }))) return
              await api('DELETE', `/origins?origin=${encodeURIComponent(o)}`)
              notify('Đã xóa trang web.')
              await refresh('tenant')
            }}>Xóa</ActionButton>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input aria-label="Địa chỉ trang web mới" type="url" placeholder="https://www.congty.vn" maxLength={255} required value={origin}
          onChange={(e) => setOrigin(e.target.value)} className="w-auto flex-[1_1_220px]" />
        <Button type="submit" disabled={busy}>Thêm trang web</Button>
      </form>
      <Hint>Ghi đủ https:// và không kèm đường dẫn phía sau.</Hint>
    </Card>
  )
}

function LookForm({ look, onLook }: { look: Look; onLook: (change: Partial<Look>) => void }) {
  return (
    <Card>
      <CardTitle>Giao diện</CardTitle>
      <form onSubmit={(e) => e.preventDefault()} className="grid gap-[18px]">
        <Field label="Tên khung chat">
          {(p) => <Input {...p} value={look.title} onChange={(e) => onLook({ title: e.target.value })} maxLength={60} placeholder={DEFAULT_TITLE} />}
        </Field>
        <Field label="Lời chào">
          {(p) => <Textarea {...p} value={look.welcome} onChange={(e) => onLook({ welcome: e.target.value })} maxLength={300} rows={3} placeholder={DEFAULT_WELCOME} />}
        </Field>
        <Field label="Màu chính">
          {(p) => (
            <div className="flex flex-wrap items-center gap-2.5">
              {COLORS.map(([color, name]) => (
                <button key={color} type="button" aria-label={name} title={name} aria-pressed={look.color === color} onClick={() => onLook({ color })} style={{ background: color }}
                  className="size-11 rounded-full border-4 border-card shadow-[0_0_0_1px_#b6c1d8] aria-pressed:shadow-[0_0_0_3px_var(--ink)]" />
              ))}
              <Input {...p} type="color" title="Chọn màu khác" value={look.color} onChange={(e) => onLook({ color: e.target.value })} className="h-[46px] w-16 cursor-pointer p-1" />
            </div>
          )}
        </Field>
        <Field label="Vị trí trên trang">
          {(p) => (
            <NativeSelect {...p} value={look.side} onChange={(e) => onLook({ side: e.target.value as Look['side'] })}>
              <option value="right">Góc phải</option><option value="left">Góc trái</option>
            </NativeSelect>
          )}
        </Field>
      </form>
    </Card>
  )
}

function Embed({ look, publicKey, onPublicKey }: { look: Look } & Omit<Props, 'tenant'>) {
  const code = snippet(location.origin, publicKey, look)
  return (
    <Card>
      <CardTitle>Mã nhúng</CardTitle>
      <label htmlFor="snippet" className="mb-1.5 block font-semibold text-ink">Dán đoạn này trước thẻ <code>&lt;/body&gt;</code> của trang web</label>
      <Textarea id="snippet" rows={6} readOnly spellCheck={false} value={code} aria-describedby="snippet-hint"
        className="border-[#0b1738] bg-[#0b1738] font-mono text-[13.5px] leading-[1.7] text-[#d5e2ff] nav:text-[13.5px]" />
      <Hint id="snippet-hint">
        {publicKey ? 'Đã điền khóa công khai bạn vừa tạo.' : 'Mã chưa có khóa nên chưa dùng được. Tạo khóa mới ở nút bên dưới, hoặc thay pk_live_... bằng khóa công khai bạn đang giữ.'}
      </Hint>
      <Actions>
        {publicKey
          ? <Button onClick={() => copy(code, 'Đã sao chép mã nhúng.')}><Icon name="copy" />Sao chép mã nhúng</Button>
          : <ActionButton variant="outline" run={async () => {
              onPublicKey((await api<{ key: string }>('POST', '/keys', { kind: 'pk', label: 'Khung chat' })).key)
              notify('Đã tạo khóa và điền vào mã nhúng.')
              await refresh('keys')
            }}>Tạo khóa và điền vào mã</ActionButton>}
      </Actions>
    </Card>
  )
}

/** Bản vẽ lại khung chat để xem trước, không gọi AI. Khung chat thật nằm ở app/static/widget.js. */
function Preview({ look, scope }: { look: Look; scope: string }) {
  const [answering, setAnswering] = useState(false)
  const paint = { background: look.color, color: textOn(look.color) }
  const suggestion = 'mt-2 rounded-[10px] border border-[#c8d2e6] px-[13px] py-2.5 text-ink'
  return (
    <div className="rounded-xl bg-[#dfe6f4] px-5 pt-[18px] pb-5 max-wide:mb-5 max-wide:w-full max-wide:max-w-[460px] wide:sticky wide:top-6">
      <div className="mb-3.5 flex gap-1">
        {[false, true].map((state) => (
          <button key={String(state)} type="button" aria-pressed={answering === state} onClick={() => setAnswering(state)}
            className="min-h-11 rounded-lg px-3.5 font-semibold aria-pressed:bg-card aria-pressed:text-ink">{state ? 'Khi trả lời' : 'Mở đầu'}</button>
        ))}
      </div>
      <div aria-hidden="true" data-side={look.side} className={cn('flex flex-col gap-3.5', look.side === 'left' ? 'items-start' : 'items-end')}>
        <div className="flex min-h-[470px] w-full flex-col overflow-hidden rounded-2xl bg-card shadow-[0_24px_60px_-16px_#0a1f5966]">
          <div className="px-[18px] py-3.5" style={paint}>
            <b className="block truncate font-head text-lg leading-[1.35]">{look.title.trim() || DEFAULT_TITLE}</b>
            <small className="text-[13px]">{scope}</small>
          </div>
          <div className="flex-1 p-[18px]">
            {answering ? (
              <>
                <p className="mb-3.5 ml-auto w-fit max-w-[86%] rounded-[14px_14px_4px_14px] bg-pale px-3.5 py-2.5 text-ink">Làm đủ một năm được nghỉ phép mấy ngày?</p>
                <p className="mb-3.5">Trong điều kiện làm việc bình thường, bạn được <strong>nghỉ 12 ngày làm việc</strong> và hưởng nguyên lương. <span className="n">1</span></p>
                <div className="rounded-[10px] border px-3.5 py-3">
                  <b className="text-ink">Điều 113. Nghỉ hằng năm</b>
                  <small className="block text-[13.5px] text-muted-foreground">Bộ luật Lao động 2019 (45/2019/QH14)</small>
                  <p className="mt-2 font-head text-base leading-[1.68] text-ink"><mark>a) 12 ngày làm việc đối với người làm công việc trong điều kiện bình thường;</mark></p>
                </div>
              </>
            ) : (
              <>
                <p className="mb-3.5 wrap-anywhere">{oneLine(look.welcome) || DEFAULT_WELCOME}</p>
                <div className={suggestion}>Làm đủ một năm được nghỉ phép mấy ngày?</div>
                <div className={suggestion}>Nghỉ việc phải báo trước bao lâu?</div>
              </>
            )}
          </div>
          <div className="mx-3.5 mt-3 mb-3.5 rounded-lg border border-input px-[13px] py-[11px] text-[#626e88]">Nhập câu hỏi của bạn...</div>
        </div>
        <div className="grid size-[52px] place-items-center rounded-full shadow-[0_8px_20px_-6px_#0a1f5999]" style={paint}><Icon name="chat" className="size-[25px]" /></div>
      </div>
    </div>
  )
}
