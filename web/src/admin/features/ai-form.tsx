import { useEffect, useRef, useState } from 'react'
import { ActionButton, Actions, useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Field, Hint, Input, NativeSelect } from '@/components/ui/form'
import { api } from '@/admin/lib/api'
import { decimal, decimalText, seconds } from '@/lib/format'
import { notify } from '@/lib/notify'
import type { AiConfig, Provider } from '@/admin/lib/types'
import { cn } from '@/lib/utils'
import { refreshAi } from './ai'

export const WHO: Record<Provider, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', other: 'Dịch vụ khác' }
const KEYS: Record<Provider, string> = {
  anthropic: 'Lấy ở platform.claude.com, mục API keys.', openai: 'Lấy ở platform.openai.com, mục API keys.',
  google: 'Lấy ở aistudio.google.com, mục API keys.', other: 'Lấy ở trang của dịch vụ bạn dùng.',
}

/** `from`: tạo bản mới từ một cấu hình đã có. Cùng nhà cung cấp và địa chỉ thì dùng lại được khóa đang lưu. */
export function AiForm({ from, onClose }: { from: AiConfig | null; onClose: () => void }) {
  const [f, setF] = useState(() => ({
    provider: from?.provider ?? ('anthropic' as Provider), url: from?.base_url ?? '', key: '', model: from?.model ?? '',
    timeout: String(from?.timeout_seconds ?? 60), tokens: String(from?.max_tokens ?? 4000), effort: from?.reasoning_effort ?? '',
    priceIn: decimalText(from?.price_in ?? null), priceOut: decimalText(from?.price_out ?? null),
  }))
  const [models, setModels] = useState<string[]>([])
  const [probe, setProbe] = useState<{ text: string; bad?: boolean } | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const other = f.provider === 'other'
  const reuse = !!from && from.provider === f.provider && (!other || from.base_url === f.url.trim().replace(/\/+$/, ''))
  const bind = (key: keyof typeof f) => ({
    value: f[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value }),
  })

  useEffect(() => {
    form.current?.scrollIntoView?.({ block: 'center' })
    document.getElementById('ai-provider')?.focus({ preventScroll: true })
  }, [])

  const connection = () => ({ provider: f.provider, base_url: other ? f.url : '', api_key: f.key, key_from: reuse ? from.id : '' })
  function body() {
    const price_in = decimal(f.priceIn)
    const price_out = decimal(f.priceOut)
    if ([price_in, price_out].some((n) => n !== null && !(n >= 0))) throw new Error('Đơn giá phải là số, ví dụ 0,5.')
    return {
      ...connection(), model: f.model.trim(), timeout_seconds: Number(f.timeout), max_tokens: Number(f.tokens),
      reasoning_effort: f.provider === 'anthropic' ? '' : f.effort, price_in, price_out,
    }
  }
  const { busy, submit } = useSubmit(async () => {
    await api('POST', '/ai/configs', body())
    onClose()
    notify('Đã lưu, đang chạy câu hỏi mẫu. Bot chưa dùng cấu hình này.')
    await refreshAi()
  })

  return (
    <Card>
      <CardTitle>{from ? `Cấu hình mới từ ${from.label}` : 'Thêm cấu hình'}</CardTitle>
      <form ref={form} onSubmit={submit} autoComplete="off">
        <div className="grid gap-3.5 tab:grid-cols-2 tab:gap-4">
          <Field label="Nhà cung cấp" id="ai-provider">
            {(p) => (
              <NativeSelect {...p} value={f.provider} onChange={(e) => {
                setF({ ...f, provider: e.target.value as Provider, model: '' })
                setModels([])
                setProbe(null)
              }}>
                <option value="anthropic">Anthropic</option><option value="openai">OpenAI</option><option value="google">Google</option><option value="other">Khác (tương thích OpenAI)</option>
              </NativeSelect>
            )}
          </Field>
          {other && <Field label="Địa chỉ API">{(p) => <Input {...p} {...bind('url')} maxLength={300} placeholder="https://api.example.com/v1" spellCheck={false} autoCapitalize="none" />}</Field>}
          <Field label="Khóa API" hint={reuse
            ? `Để trống để dùng lại khóa đang lưu${from.key_hint ? ` (…${from.key_hint})` : ''}.`
            : `${KEYS[f.provider]} Khóa được mã hóa khi lưu, sau đó chỉ hiện vài ký tự cuối.`}>
            {(p) => <Input {...p} {...bind('key')} type="password" maxLength={500} autoComplete="new-password" spellCheck={false} />}
          </Field>
          <Field label="Mô hình" id="ai-model" hint="Gõ đúng tên mô hình, hoặc nhập khóa rồi tải danh sách để chọn.">
            {(p) => (
              <div className="flex gap-2 max-tab:flex-wrap">
                <Input {...p} {...bind('model')} list="ai-models" maxLength={200} required spellCheck={false} autoCapitalize="none" autoComplete="off" className="min-w-0 flex-1 max-tab:basis-full" />
                <ActionButton variant="outline" className="flex-none px-3.5" run={async () => {
                  const r = await api<{ models: string[] }>('POST', '/ai/models', connection())
                  setModels(r.models)
                  notify(r.models.length ? `Đã tải ${r.models.length} mô hình. Bấm vào ô Mô hình để chọn.` : 'Nhà cung cấp không trả về mô hình nào. Hãy gõ tên mô hình.')
                  document.getElementById('ai-model')?.focus()
                }}>Tải danh sách</ActionButton>
                <datalist id="ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
              </div>
            )}
          </Field>
        </div>
        <details className="mt-4">
          <summary className="py-3 font-medium text-primary">Đơn giá và tùy chọn nâng cao</summary>
          <div className="grid gap-3.5 tab:grid-cols-2 tab:gap-4">
            <Field label="Giá gửi đi (USD mỗi 1 triệu token)">{(p) => <Input {...p} {...bind('priceIn')} inputMode="decimal" placeholder="Xem bảng giá của nhà cung cấp" />}</Field>
            <Field label="Giá nhận về (USD mỗi 1 triệu token)">{(p) => <Input {...p} {...bind('priceOut')} inputMode="decimal" placeholder="Xem bảng giá của nhà cung cấp" />}</Field>
            <Field label="Thời gian chờ tối đa (giây)">{(p) => <Input {...p} {...bind('timeout')} type="number" min={5} max={300} required />}</Field>
            <Field label="Độ dài câu trả lời tối đa (token)" hint="Gồm cả phần suy nghĩ của mô hình. Đặt thấp thì câu trả lời có thể bị cắt.">
              {(p) => <Input {...p} {...bind('tokens')} type="number" min={500} max={64000} required />}
            </Field>
            {f.provider !== 'anthropic' && (
              <Field label="Mức suy nghĩ">
                {(p) => (
                  <NativeSelect {...p} {...bind('effort')}>
                    <option value="">Theo mặc định của mô hình</option><option value="low">Thấp, nhanh hơn</option><option value="medium">Vừa</option><option value="high">Cao, chậm hơn</option>
                  </NativeSelect>
                )}
              </Field>
            )}
          </div>
        </details>
        <div role="status">
          {probe && <p className={cn('mt-4 rounded-[10px] px-4 py-3.5 wrap-anywhere', probe.bad ? 'bg-badbg text-destructive' : 'bg-okbg text-[#07583c]')}>{probe.text}</p>}
        </div>
        <Actions className="mt-[22px]">
          <ActionButton variant="outline" run={async () => {
            if (!form.current!.reportValidity()) return
            setProbe({ text: 'Đang thử kết nối…' })
            try {
              const r = await api<{ first_ms: number; reply: string }>('POST', '/ai/probe', body())
              setProbe({ text: `Kết nối được. Chữ đầu tiên hiện sau ${seconds(r.first_ms)}. Mô hình trả lời câu thử: "${r.reply}"` })
            } catch (e) {
              setProbe({ text: (e as Error).message, bad: true })
            }
          }}>Kiểm tra kết nối</ActionButton>
          <Button type="submit" disabled={busy}>Lưu và chạy câu hỏi mẫu</Button>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
        </Actions>
        <Hint className="mt-3">Hệ thống hỏi 13 câu luật mẫu và tính tiền như câu hỏi thật. Bot chỉ đổi khi cấu hình đạt và bạn bấm Áp dụng.</Hint>
      </form>
    </Card>
  )
}
