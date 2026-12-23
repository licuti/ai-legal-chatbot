import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ActionButton, PageHeader, useSubmit } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Field, Input, NativeSelect } from '@/components/ui/form'
import { Table, TableCell, TableHead } from '@/components/ui/table'
import { dateTime } from '@/lib/format'
import { confirm, notify } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { api, keysQuery, refresh } from '../lib/api'
import { copy } from '../lib/copy'
import type { ApiKey } from '../lib/types'

export function KeysView({ onPublicKey }: { onPublicKey: (key: string) => void }) {
  const keys = useQuery(keysQuery).data
  const [created, setCreated] = useState('')
  return (
    <>
      <PageHeader title="Khóa và API" note="Khóa công khai để gắn khung chat, khóa bí mật để gọi API từ máy chủ của bạn." />
      <Card>
        <CardTitle>Khóa API</CardTitle>
        <div role="status">
          {created && (
            <div className="mb-[18px] rounded-[10px] border border-[#e2c838] bg-[#fffbe6] px-[18px] py-4">
              <p><strong>Lưu khóa này ngay, nó chỉ hiện một lần.</strong></p>
              <code className="my-2 block font-mono break-all">{created}</code>
              <Button variant="outline" onClick={() => copy(created, 'Đã sao chép khóa.')}>Sao chép khóa</Button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <Table className="max-tab:block">
            <thead className="max-tab:hidden">
              <tr><TableHead>Khóa</TableHead><TableHead>Loại</TableHead><TableHead>Nhãn</TableHead><TableHead>Dùng gần nhất</TableHead><TableHead><span className="sr">Thao tác</span></TableHead></tr>
            </thead>
            <tbody className="max-tab:block">{keys?.map((k) => <KeyRow key={k.id} k={k} />)}</tbody>
          </Table>
        </div>
      </Card>
      <NewKey onCreated={(kind, key) => {
        setCreated(key)
        window.scrollTo(0, 0)
        if (kind === 'pk') onPublicKey(key)
      }} />
    </>
  )
}

// Trên điện thoại mỗi khóa là một khối, nút thu hồi nằm bên phải.
const cell = 'max-tab:col-start-1 max-tab:border-0 max-tab:p-0 max-tab:whitespace-normal'

function KeyRow({ k }: { k: ApiKey }) {
  return (
    <tr className="max-tab:grid max-tab:grid-cols-[minmax(0,1fr)_auto] max-tab:gap-x-3 max-tab:border-t max-tab:py-3">
      <TableCell className={cell}><code className="font-mono">{k.prefix}…</code></TableCell>
      <TableCell className={cell}>{k.kind === 'pk' ? 'Công khai' : 'Bí mật'}</TableCell>
      <TableCell className={cell}>{k.label}</TableCell>
      <TableCell className={cell}><span className="text-muted-foreground tab:hidden">Dùng gần nhất: </span>{k.last_used_at ? dateTime(k.last_used_at) : 'Chưa dùng'}</TableCell>
      <TableCell className={cn(cell, 'max-tab:col-start-2 max-tab:row-span-4 max-tab:row-start-1 max-tab:self-center')}>
        {k.revoked_at ? 'Đã thu hồi' : k.current ? 'Khóa đang dùng' : (
          <ActionButton variant="destructive" label={`Thu hồi khóa ${k.prefix}`} run={async () => {
            if (!(await confirm({ title: `Thu hồi khóa ${k.prefix}…?`, body: 'Hệ thống đang dùng khóa này sẽ ngừng hoạt động.', action: 'Thu hồi khóa', danger: true }))) return
            await api('DELETE', `/keys/${encodeURIComponent(k.id)}`)
            notify('Đã thu hồi khóa.')
            await refresh('keys')
          }}>Thu hồi</ActionButton>
        )}
      </TableCell>
    </tr>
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
      <CardTitle>Tạo khóa mới</CardTitle>
      <form onSubmit={submit} className="grid gap-[18px]">
        <Field label="Loại khóa">
          {(p) => (
            <NativeSelect {...p} value={kind} onChange={(e) => setKind(e.target.value as ApiKey['kind'])}>
              <option value="pk">Công khai (pk), gắn vào trang web</option><option value="sk">Bí mật (sk), chỉ dùng ở máy chủ của bạn</option>
            </NativeSelect>
          )}
        </Field>
        <Field label="Nhãn (tùy chọn)">
          {(p) => <Input {...p} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ví dụ: Trang chủ" maxLength={100} />}
        </Field>
        <Button type="submit" disabled={busy} className="justify-self-start">Tạo khóa</Button>
      </form>
    </Card>
  )
}
