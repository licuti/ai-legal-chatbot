import { useEffect, useRef, useState } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, useSubmit } from '@/components/common'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { api } from '@/admin/lib/api'
import { decimal, decimalText, seconds } from '@/lib/format'
import type { AiConfig, Provider } from '@/admin/lib/types'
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
    toast.success('Đã lưu, đang chạy câu hỏi mẫu. Bot chưa dùng cấu hình này.')
    await refreshAi()
  })

  return (
    <Card>
      <CardHeader><CardTitle><h2>{from ? `Cấu hình mới từ ${from.label}` : 'Thêm cấu hình'}</h2></CardTitle></CardHeader>
      <CardContent>
        <form ref={form} onSubmit={submit} autoComplete="off">
          <FieldGroup>
            <div className="grid gap-6 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="ai-provider">Nhà cung cấp</FieldLabel>
                <NativeSelect id="ai-provider" value={f.provider} onChange={(e) => {
                  setF({ ...f, provider: e.target.value as Provider, model: '' })
                  setModels([])
                  setProbe(null)
                }}>
                  <NativeSelectOption value="anthropic">Anthropic</NativeSelectOption><NativeSelectOption value="openai">OpenAI</NativeSelectOption>
                  <NativeSelectOption value="google">Google</NativeSelectOption><NativeSelectOption value="other">Khác (tương thích OpenAI)</NativeSelectOption>
                </NativeSelect>
              </Field>
              {other && (
                <Field>
                  <FieldLabel htmlFor="ai-url">Địa chỉ API</FieldLabel>
                  <Input id="ai-url" {...bind('url')} maxLength={300} placeholder="https://api.example.com/v1" spellCheck={false} autoCapitalize="none" />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="ai-key">Khóa API</FieldLabel>
                <Input id="ai-key" aria-describedby="ai-key-hint" {...bind('key')} type="password" maxLength={500} autoComplete="new-password" spellCheck={false} />
                <FieldDescription id="ai-key-hint">
                  {reuse
                    ? `Để trống để dùng lại khóa đang lưu${from.key_hint ? ` (…${from.key_hint})` : ''}.`
                    : `${KEYS[f.provider]} Khóa được mã hóa khi lưu, sau đó chỉ hiện vài ký tự cuối.`}
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-model">Mô hình</FieldLabel>
                <InputGroup>
                  <InputGroupInput id="ai-model" aria-describedby="ai-model-hint" {...bind('model')} list="ai-models" maxLength={200} required spellCheck={false} autoCapitalize="none" autoComplete="off" />
                  <InputGroupAddon align="inline-end">
                    <ActionButton variant="secondary" size="xs" run={async () => {
                        const r = await api<{ models: string[] }>('POST', '/ai/models', connection())
                        setModels(r.models)
                        toast.success(r.models.length ? `Đã tải ${r.models.length} mô hình. Bấm vào ô Mô hình để chọn.` : 'Nhà cung cấp không trả về mô hình nào. Hãy gõ tên mô hình.')
                        document.getElementById('ai-model')?.focus()
                }}>Tải danh sách</ActionButton>
                  </InputGroupAddon>
                </InputGroup>
                <datalist id="ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
                <FieldDescription id="ai-model-hint">Gõ đúng tên mô hình, hoặc nhập khóa rồi tải danh sách để chọn.</FieldDescription>
              </Field>
            </div>
            <Collapsible>
              <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2.5" />}>Đơn giá và tùy chọn nâng cao<ChevronDownIcon className="group-aria-expanded/button:rotate-180" /></CollapsibleTrigger>
              <CollapsibleContent className="grid gap-6 pt-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="ai-price-in">Giá gửi đi (USD mỗi 1 triệu token)</FieldLabel>
                  <Input id="ai-price-in" {...bind('priceIn')} inputMode="decimal" placeholder="Xem bảng giá của nhà cung cấp" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-price-out">Giá nhận về (USD mỗi 1 triệu token)</FieldLabel>
                  <Input id="ai-price-out" {...bind('priceOut')} inputMode="decimal" placeholder="Xem bảng giá của nhà cung cấp" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-timeout">Thời gian chờ tối đa (giây)</FieldLabel>
                  <Input id="ai-timeout" {...bind('timeout')} type="number" min={5} max={300} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-tokens">Độ dài câu trả lời tối đa (token)</FieldLabel>
                  <Input id="ai-tokens" aria-describedby="ai-tokens-hint" {...bind('tokens')} type="number" min={500} max={64000} required />
                  <FieldDescription id="ai-tokens-hint">Gồm cả phần suy nghĩ của mô hình. Đặt thấp thì câu trả lời có thể bị cắt.</FieldDescription>
                </Field>
                {f.provider !== 'anthropic' && (
                  <Field>
                    <FieldLabel htmlFor="ai-effort">Mức suy nghĩ</FieldLabel>
                    <NativeSelect id="ai-effort" {...bind('effort')}>
                      <NativeSelectOption value="">Theo mặc định của mô hình</NativeSelectOption><NativeSelectOption value="low">Thấp, nhanh hơn</NativeSelectOption>
                      <NativeSelectOption value="medium">Vừa</NativeSelectOption><NativeSelectOption value="high">Cao, chậm hơn</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                )}
              </CollapsibleContent>
            </Collapsible>
            {probe && (
              <Alert role="status" variant={probe.bad ? 'destructive' : 'default'}>
                <AlertDescription className="wrap-anywhere">{probe.text}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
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
            </div>
            <FieldDescription>Hệ thống hỏi 13 câu luật mẫu và tính tiền như câu hỏi thật. Bot chỉ đổi khi cấu hình đạt và bạn bấm Áp dụng.</FieldDescription>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
