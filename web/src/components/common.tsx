import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useQuestion, type Question } from '@/lib/confirm'
import { report } from '@/lib/http'
import { cn } from '@/lib/utils'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './ui/alert-dialog'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Empty, EmptyDescription, EmptyHeader } from './ui/empty'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from './ui/item'
import { Spinner } from './ui/spinner'

/** Nút chạy một thao tác: khóa lại trong lúc chờ để không gửi hai lần, có lỗi thì báo ở góc trang. */
export function ActionButton({ run, label, disabled, children, ...props }: Omit<React.ComponentProps<typeof Button>, 'onClick'> & { run: () => unknown; label?: string }) {
  const { busy, submit } = useSubmit(run)
  return (
    <Button aria-label={label} disabled={disabled || busy} focusableWhenDisabled={busy} onClick={submit} {...props}>
      {busy && <Spinner />}{children}
    </Button>
  )
}

/** Gửi một lần: `busy` để khóa nút trong lúc chờ. */
export function useSubmit(run: () => unknown) {
  const [busy, setBusy] = useState(false)
  async function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await run()
    } catch (err) {
      report(err)
    } finally {
      setBusy(false)
    }
  }
  return { busy, submit }
}

export function ConfirmDialog() {
  const asking = useQuestion()
  const [last, setLast] = useState<Question | null>(null) // giữ chữ trong lúc hộp thoại mờ đi
  if (asking && asking !== last) setLast(asking)
  const q = asking ?? last
  return (
    <AlertDialog open={!!asking} onOpenChange={(open) => { if (!open) asking?.answer(false) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">{q?.title}</AlertDialogTitle>
          {q?.body && <AlertDialogDescription className="wrap-anywhere whitespace-pre-line">{q.body}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Không</AlertDialogCancel>
          <AlertDialogAction variant={q?.danger ? 'destructive' : 'default'} onClick={() => asking?.answer(true)}>{q?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function PageHeader({ title, note, children }: { title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl md:text-3xl">{title}</h1>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </div>
  )
}

/** Mỗi mục của trang: các phần xếp dọc, cách đều nhau. */
export const Page = (props: React.ComponentProps<'div'>) => <div className="flex flex-col gap-6" {...props} />

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <Empty className="border p-6 md:p-6"><EmptyHeader><EmptyDescription>{children}</EmptyDescription></EmptyHeader></Empty>
}

export function Facts({ rows, className }: { rows: [string, string | null | undefined][]; className?: string }) {
  return (
    <dl className={cn('text-sm', className)}>
      {rows.map(([name, value]) => value && (
        <div key={name} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-4 border-b py-2.5 md:grid-cols-[9.5rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-medium wrap-anywhere text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/* ---------- hàng việc bên trái, chi tiết bên phải (Việc cần làm, Duyệt văn bản luật) ---------- */
export function Split({ id, queue, children, label }: { id: string; queue: React.ReactNode; children: React.ReactNode; label?: string }) {
  return (
    <Card role={label && 'region'} aria-label={label} className="grid gap-0 py-0 lg:min-h-[540px] lg:grid-cols-2">
      <div className="lg:border-r">{queue}</div>
      <div id={id} tabIndex={-1} className="flex scroll-mt-16 flex-col gap-4 p-4 outline-none max-lg:border-t-8 max-lg:border-t-muted md:p-6">
        {children}
      </div>
    </Card>
  )
}
export function QueueItem({ current, icon: Icon, tone, title, note, late, when, onPick }: {
  current: boolean; icon: LucideIcon; tone?: 'ok' | 'bad'; title: string; note: string; late?: boolean; when?: React.ReactNode; onPick: () => void
}) {
  return (
    <div role="listitem">
      <Item render={<button type="button" aria-current={current || undefined} onClick={onPick} />} className="flex-nowrap rounded-none border-b-border text-left hover:bg-muted aria-[current]:bg-accent">
        <ItemMedia variant="icon" className={cn('size-9 rounded-md bg-secondary text-primary', tone === 'ok' && 'bg-okbg text-ok', tone === 'bad' && 'bg-destructive/10 text-destructive')}><Icon /></ItemMedia>
        <ItemContent>
          <ItemTitle className="line-clamp-none wrap-anywhere">{title}</ItemTitle>
          <ItemDescription className={cn('wrap-anywhere', late && 'text-destructive')}>{note}</ItemDescription>
        </ItemContent>
        {when && <ItemActions className="text-muted-foreground">{when}</ItemActions>}
      </Item>
    </div>
  )
}
/** Màn hình hẹp thì phần chi tiết nằm dưới danh sách nên cuộn tới đó. */
export function revealDetail(id: string) {
  if (window.matchMedia('(max-width: 1023px)').matches) document.getElementById(id)?.scrollIntoView()
}
