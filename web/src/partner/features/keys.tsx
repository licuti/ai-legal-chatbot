import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { KeyRoundIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton, Page, PageHeader, useSubmit } from '@/components/common'
import { StatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { confirm } from '@/lib/confirm'
import { dateTime } from '@/lib/format'
import { api, keysQuery, refresh } from '../lib/api'
import { copy } from '../lib/copy'
import type { ApiKey } from '../lib/types'

export function KeysView({ onPublicKey }: { onPublicKey: (key: string) => void }) {
  const keys = useQuery(keysQuery).data
  const [created, setCreated] = useState('')
  return (
    <Page>
      <PageHeader title="Khóa và API" note="Khóa công khai để gắn khung chat, khóa bí mật để gọi API từ máy chủ của bạn." />
      {created && (
        <Alert className="border-warn/30 bg-warnbg">
          <KeyRoundIcon />
          <AlertTitle>Lưu khóa này ngay, nó chỉ hiện một lần.</AlertTitle>
          <AlertDescription className="grid justify-items-start gap-3 text-foreground">
            <code className="font-mono break-all">{created}</code>
            <Button variant="outline" size="sm" onClick={() => copy(created, 'Đã sao chép khóa.')}>Sao chép khóa</Button>
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader><CardTitle><h2>Khóa API</h2></CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Khóa</TableHead><TableHead>Loại</TableHead><TableHead className="max-md:hidden">Nhãn</TableHead><TableHead className="max-md:hidden">Dùng gần nhất</TableHead>
                <TableHead><span className="sr-only">Thao tác</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{keys?.map((k) => <KeyRow key={k.id} k={k} />)}</TableBody>
          </Table>
        </CardContent>
      </Card>
      <NewKey onCreated={(kind, key) => {
        setCreated(key)
        window.scrollTo(0, 0)
        if (kind === 'pk') onPublicKey(key)
      }} />
    </Page>
  )
}

function KeyRow({ k }: { k: ApiKey }) {
  const used = k.last_used_at ? dateTime(k.last_used_at) : 'Chưa dùng'
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <code className="font-mono font-medium break-all text-foreground">{k.prefix}…</code>
        {/* Điện thoại không đủ chỗ cho hai cột nhãn và lần dùng, nên ghi dưới tên khóa. */}
        <div className="text-muted-foreground md:hidden">{[k.label, used].filter(Boolean).join(', ')}</div>
      </TableCell>
      <TableCell>{k.kind === 'pk' ? 'Công khai' : 'Bí mật'}</TableCell>
      <TableCell className="max-md:hidden">{k.label}</TableCell>
      <TableCell className="max-md:hidden">{used}</TableCell>
      <TableCell className="text-right">
        {k.revoked_at ? <StatusBadge>Đã thu hồi</StatusBadge> : k.current ? <StatusBadge tone="ok">Đang dùng</StatusBadge> : (
          <ActionButton variant="destructive" size="sm" label={`Thu hồi khóa ${k.prefix}`} run={async () => {
            if (!(await confirm({ title: `Thu hồi khóa ${k.prefix}…?`, body: 'Hệ thống đang dùng khóa này sẽ ngừng hoạt động.', action: 'Thu hồi khóa', danger: true }))) return
            await api('DELETE', `/keys/${encodeURIComponent(k.id)}`)
            toast.success('Đã thu hồi khóa.')
            await refresh('keys')
          }}>Thu hồi</ActionButton>
        )}
      </TableCell>
    </TableRow>
  )
}

function NewKey({ onCreated }: { onCreated: (kind: ApiKey['kind'], key: string) => void }) {
  const [kind, setKind] = useState<ApiKey['kind']>('pk')
  const [label, setLabel] = useState('')
  const { busy, submit } = useSubmit(async () => {
    const { key } = await api<{ key: string }>('POST', '/keys', { kind, label })
    setLabel('')
    onCreated(kind, key)
    await refresh('keys')
  })
  return (
    <Card>
      <CardHeader><CardTitle><h2>Tạo khóa mới</h2></CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="key-kind">Loại khóa</FieldLabel>
              <NativeSelect id="key-kind" value={kind} onChange={(e) => setKind(e.target.value as ApiKey['kind'])}>
                <NativeSelectOption value="pk">Công khai (pk), gắn vào trang web</NativeSelectOption>
                <NativeSelectOption value="sk">Bí mật (sk), chỉ dùng ở máy chủ của bạn</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="key-label">Nhãn (tùy chọn)</FieldLabel>
              <Input id="key-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ví dụ: Trang chủ" maxLength={100} />
            </Field>
            <Button type="submit" disabled={busy} className="self-start">Tạo khóa</Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
