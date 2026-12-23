import { useState } from 'react'
import { CopyIcon, MessageCircleIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, Page, PageHeader, useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from '@/components/ui/item'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { confirm } from '@/lib/confirm'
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
    <Page>
      <PageHeader title="Khung chat" note="Thay đổi hiện ngay ở bản xem trước, và có hiệu lực khi bạn dán mã nhúng mới." />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="grid min-w-0 gap-6">
          <Origins origins={tenant.origins} />
          <LookForm look={look} onLook={(change) => setLook({ ...look, ...change })} />
          <Embed look={look} publicKey={publicKey} onPublicKey={onPublicKey} />
        </div>
        <Preview look={look} scope={tenant.fields.filter((f) => f.enabled).map((f) => f.name).join(', ')} />
      </div>
    </Page>
  )
}

function Origins({ origins }: { origins: string[] }) {
  const [origin, setOrigin] = useState('')
  const { busy, submit } = useSubmit(async () => {
    await api('POST', '/origins', { origin: origin.trim() })
    setOrigin('')
    toast.success('Đã thêm trang web.')
    await refresh('tenant')
  })
  return (
    <Card>
      <CardHeader><CardTitle><h2>Trang web được gắn khung chat</h2></CardTitle></CardHeader>
      <CardContent>
        {!origins.length && <p className="text-muted-foreground">Chưa có trang web nào nên khung chat chưa chạy được. Thêm địa chỉ trang web của bạn bên dưới.</p>}
        <ItemGroup className="gap-2">
          {origins.map((o) => (
            <Item key={o} role="listitem" variant="outline" size="sm" className="flex-nowrap">
              <ItemContent><ItemTitle className="line-clamp-none wrap-anywhere">{o}</ItemTitle></ItemContent>
              <ItemActions>
                <ActionButton variant="outline" size="sm" label={`Xóa ${o}`} run={async () => {
                  if (!(await confirm({ title: `Xóa ${o}?`, body: 'Khung chat trên trang này sẽ ngừng hoạt động.', action: 'Xóa trang web', danger: true }))) return
                  await api('DELETE', `/origins?origin=${encodeURIComponent(o)}`)
                  toast.success('Đã xóa trang web.')
                  await refresh('tenant')
                }}>Xóa</ActionButton>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
        <form onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="new-origin">Địa chỉ trang web mới</FieldLabel>
            <InputGroup>
              <InputGroupInput id="new-origin" aria-describedby="new-origin-hint" type="url" placeholder="https://www.congty.vn" maxLength={255} required value={origin} onChange={(e) => setOrigin(e.target.value)} />
              <InputGroupAddon align="inline-end"><InputGroupButton type="submit" variant="default" disabled={busy}>Thêm trang web</InputGroupButton></InputGroupAddon>
            </InputGroup>
            <FieldDescription id="new-origin-hint">Ghi đủ https:// và không kèm đường dẫn phía sau.</FieldDescription>
          </Field>
        </form>
      </CardContent>
    </Card>
  )
}

function LookForm({ look, onLook }: { look: Look; onLook: (change: Partial<Look>) => void }) {
  return (
    <Card>
      <CardHeader><CardTitle><h2>Giao diện</h2></CardTitle></CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="chat-title">Tên khung chat</FieldLabel>
            <Input id="chat-title" value={look.title} onChange={(e) => onLook({ title: e.target.value })} maxLength={60} placeholder={DEFAULT_TITLE} />
          </Field>
          <Field>
            <FieldLabel htmlFor="chat-welcome">Lời chào</FieldLabel>
            <Textarea id="chat-welcome" value={look.welcome} onChange={(e) => onLook({ welcome: e.target.value })} maxLength={300} rows={3} placeholder={DEFAULT_WELCOME} />
          </Field>
          <Field>
            <FieldLabel htmlFor="chat-color">Màu chính</FieldLabel>
            <div className="flex flex-wrap items-center gap-3">
              <ToggleGroup aria-label="Màu có sẵn" value={[look.color]} onValueChange={([color]) => color && onLook({ color })}>
                {COLORS.map(([color, name]) => (
                  <ToggleGroupItem key={color} value={color} aria-label={name} title={name} style={{ background: color }}
                    className="rounded-full ring-offset-2 ring-offset-card aria-pressed:ring-2 aria-pressed:ring-foreground" />
                ))}
              </ToggleGroup>
              <Input id="chat-color" type="color" title="Chọn màu khác" value={look.color} onChange={(e) => onLook({ color: e.target.value })} className="w-14 cursor-pointer p-1" />
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="chat-side">Vị trí trên trang</FieldLabel>
            <NativeSelect id="chat-side" value={look.side} onChange={(e) => onLook({ side: e.target.value as Look['side'] })}>
              <NativeSelectOption value="right">Góc phải</NativeSelectOption><NativeSelectOption value="left">Góc trái</NativeSelectOption>
            </NativeSelect>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function Embed({ look, publicKey, onPublicKey }: { look: Look } & Omit<Props, 'tenant'>) {
  const code = snippet(location.origin, publicKey, look)
  return (
    <Card>
      <CardHeader><CardTitle><h2>Mã nhúng</h2></CardTitle></CardHeader>
      <CardContent>
        <Field>
          <FieldLabel htmlFor="snippet" className="block">Dán đoạn này trước thẻ <code>&lt;/body&gt;</code> của trang web</FieldLabel>
          <Textarea id="snippet" readOnly spellCheck={false} value={code} aria-describedby="snippet-hint" className="bg-muted font-mono break-all" />
          <FieldDescription id="snippet-hint">
            {publicKey ? 'Đã điền khóa công khai bạn vừa tạo.' : 'Mã chưa có khóa nên chưa dùng được. Tạo khóa mới ở nút bên dưới, hoặc thay pk_live_... bằng khóa công khai bạn đang giữ.'}
          </FieldDescription>
        </Field>
      </CardContent>
      <CardFooter>
        {publicKey
          ? <Button onClick={() => copy(code, 'Đã sao chép mã nhúng.')}><CopyIcon />Sao chép mã nhúng</Button>
          : <ActionButton variant="outline" run={async () => {
              onPublicKey((await api<{ key: string }>('POST', '/keys', { kind: 'pk', label: 'Khung chat' })).key)
              toast.success('Đã tạo khóa và điền vào mã nhúng.')
              await refresh('keys')
            }}>Tạo khóa và điền vào mã</ActionButton>}
      </CardFooter>
    </Card>
  )
}

/** Bản vẽ lại khung chat để xem trước, không gọi AI, nên tự viết theo đúng hình khung chat. Khung chat thật nằm ở app/static/widget.js. */
function Preview({ look, scope }: { look: Look; scope: string }) {
  const [answering, setAnswering] = useState(false)
  const paint = { background: look.color, color: textOn(look.color) }
  const suggestion = 'mt-2 rounded-[10px] border border-input px-[13px] py-2.5 text-foreground'
  return (
    <Card className="max-xl:max-w-md xl:sticky xl:top-18">
      <CardHeader>
        <CardTitle><h2>Xem trước</h2></CardTitle>
        <CardAction>
          <ToggleGroup aria-label="Trạng thái xem trước" variant="outline" size="sm" spacing={0} value={[answering ? 'answer' : 'start']} onValueChange={([v]) => v && setAnswering(v === 'answer')}>
            <ToggleGroupItem value="start">Mở đầu</ToggleGroupItem>
            <ToggleGroupItem value="answer">Khi trả lời</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent>
      <div aria-hidden="true" data-side={look.side} className={cn('flex flex-col gap-3.5', look.side === 'left' ? 'items-start' : 'items-end')}>
        <div className="flex min-h-[470px] w-full flex-col overflow-hidden rounded-2xl bg-card border shadow-lg">
          <div className="px-[18px] py-3.5" style={paint}>
            <b className="block truncate font-head text-lg leading-[1.35]">{look.title.trim() || DEFAULT_TITLE}</b>
            <small className="text-[13px]">{scope}</small>
          </div>
          <div className="flex-1 p-[18px]">
            {answering ? (
              <>
                <p className="mb-3.5 ml-auto w-fit max-w-[86%] rounded-[14px_14px_4px_14px] bg-secondary px-3.5 py-2.5 text-foreground">Làm đủ một năm được nghỉ phép mấy ngày?</p>
                <p className="mb-3.5">Trong điều kiện làm việc bình thường, bạn được <strong>nghỉ 12 ngày làm việc</strong> và hưởng nguyên lương. <span className="n">1</span></p>
                <div className="rounded-[10px] border px-3.5 py-3">
                  <b className="text-foreground">Điều 113. Nghỉ hằng năm</b>
                  <small className="block text-[13.5px] text-muted-foreground">Bộ luật Lao động 2019 (45/2019/QH14)</small>
                  <p className="mt-2 font-head text-base leading-[1.68] text-foreground"><mark>a) 12 ngày làm việc đối với người làm công việc trong điều kiện bình thường;</mark></p>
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
          <div className="mx-3.5 mt-3 mb-3.5 rounded-lg border border-input px-[13px] py-[11px] text-muted-foreground">Nhập câu hỏi của bạn...</div>
        </div>
        <div className="grid size-[52px] place-items-center rounded-full shadow-lg" style={paint}><MessageCircleIcon className="size-6" /></div>
      </div>
      </CardContent>
    </Card>
  )
}
