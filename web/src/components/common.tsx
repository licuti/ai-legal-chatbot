import { useState } from 'react'
import { report } from '@/lib/http'
import { useNotice, useQuestion, type Question } from '@/lib/notify'
import type { Delta } from '@/lib/stats'
import { cn } from '@/lib/utils'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from './ui/alert-dialog'
import { Button, type ButtonProps } from './ui/button'

export function Icon({ name, className }: { name: string; className?: string }) {
  return <svg className={cn('ic', className)} aria-hidden="true"><use href={`/brand/icons.svg#${name}`} /></svg>
}

/** Nút chạy một thao tác: khóa lại trong lúc chờ để không gửi hai lần, có lỗi thì báo ở góc trang. */
export function ActionButton({ run, label, disabled, ...props }: Omit<ButtonProps, 'onClick'> & { run: () => unknown; label?: string }) {
  const [busy, setBusy] = useState(false)
  async function click() {
    if (busy) return
    setBusy(true)
    try {
      await run()
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
    }
  }
  return <Button aria-label={label} disabled={disabled || busy} focusableWhenDisabled={busy} onClick={click} {...props} />
}

/** Biểu mẫu gửi một lần: `busy` để khóa nút trong lúc chờ. */
export function useSubmit(run: () => unknown) {
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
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

export function Banner() {
  const { text, error } = useNotice()
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 top-3 z-60 flex justify-end nav:top-6 nav:right-6 nav:left-auto">
      {text && (
        <p className={cn('pointer-events-auto w-full rounded-[10px] px-[18px] py-3.5 text-white shadow-[0_18px_44px_-12px_#0a1f5999] nav:max-w-[440px]', error ? 'bg-destructive' : 'bg-ink')}>
          {text}
        </p>
      )}
    </div>
  )
}

export function ConfirmDialog() {
  const asking = useQuestion()
  const [last, setLast] = useState<Question | null>(null) // giữ chữ trong lúc hộp thoại mờ đi
  if (asking && asking !== last) setLast(asking)
  const q = asking ?? last
  return (
    <AlertDialog open={!!asking} onOpenChange={(open) => { if (!open) asking?.answer(false) }}>
      <AlertDialogContent>
        <AlertDialogTitle>{q?.title}</AlertDialogTitle>
        {q?.body && <AlertDialogDescription>{q.body}</AlertDialogDescription>}
        <div className="mt-6 flex flex-col-reverse gap-2.5 tab:flex-row tab:justify-end">
          <Button variant="outline" onClick={() => asking?.answer(false)}>Không</Button>
          <Button className={q?.danger ? 'bg-destructive hover:bg-[#8f1d17]' : ''} onClick={() => asking?.answer(true)}>{q?.action}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function PageHeader({ title, note, children }: { title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-[22px] flex flex-wrap items-center justify-between gap-x-5 gap-y-3.5">
      <div>
        <h1 className="text-[27px] nav:text-[31px]">{title}</h1>
        {note && <p className="mt-1 text-muted-foreground">{note}</p>}
      </div>
      {children}
    </div>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[10px] bg-muted p-[22px] text-muted-foreground">{children}</p>
}

export function Actions({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('mt-[18px] flex flex-wrap items-center gap-2.5', className)} {...props} />
}

export function Facts({ rows, className }: { rows: [string, string | null | undefined][]; className?: string }) {
  return (
    <dl className={cn('mt-[18px]', className)}>
      {rows.map(([name, value]) => value && (
        <div key={name} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3.5 border-b py-[11px] tab:grid-cols-[150px_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-medium wrap-anywhere text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Spark({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(1, ...values)
  const points = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * 96 + 2).toFixed(1)},${(29 - (v / max) * 26).toFixed(1)}`)
  return (
    <svg className={cn('block h-[34px] w-[92px] fill-none stroke-primary stroke-2', className)} viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points.join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Hàng ô số liệu. Các ô chia nhau bằng một đường kẻ, bốn ô một hàng trên màn hình rộng. */
export function Tiles({ children }: { children: React.ReactNode }) {
  return (
    <dl className="mb-5 grid grid-cols-2 overflow-hidden rounded-xl border bg-card wide:grid-cols-4 [&>div]:-mr-px [&>div]:-mb-px [&>div]:border-r [&>div]:border-b">
      {children}
    </dl>
  )
}
export function Tile({ label, value, note, values }: { label: string; value: string; note?: string | Delta | null; values?: number[] }) {
  const n = typeof note === 'string' ? { text: note, tone: '' } : note
  return (
    <div className="px-4 py-3.5 nav:px-[22px] nav:py-[18px]">
      <dt className="text-[14.5px] text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-end justify-between gap-x-3">
        <span className={cn('font-head font-semibold text-ink', value.length > 8 ? 'text-[25px] leading-[1.66]' : 'text-[27px] leading-[1.3] nav:text-[32px]')}>{value}</span>
        {values && <Spark values={values} className="max-nav:hidden" />}
        {n && (
          <small className={cn('basis-full text-[13.5px] text-muted-foreground', n.tone === 'up' && 'font-semibold text-ok', n.tone === 'down' && 'font-semibold text-destructive')}>
            {n.text}
          </small>
        )}
      </dd>
    </div>
  )
}

/* ---------- hàng việc bên trái, chi tiết bên phải (Việc cần làm, Duyệt văn bản luật) ---------- */
export function Split({ id, queue, children, label }: { id: string; queue: React.ReactNode; children: React.ReactNode; label?: string }) {
  return (
    <section aria-label={label} className="mb-5 grid overflow-hidden rounded-xl border bg-card split:min-h-[540px] split:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
      <div className="split:border-r">{queue}</div>
      <div id={id} tabIndex={-1} className="flex scroll-mt-[110px] flex-col px-4 py-5 outline-none max-split:border-t-8 max-split:border-t-muted tab:px-[30px] tab:py-7">
        {children}
      </div>
    </section>
  )
}
export function QueueItem({ current, icon, tone, title, note, late, when, onPick }: {
  current: boolean; icon: string; tone?: 'ok' | 'bad'; title: string; note: string; late?: boolean; when?: React.ReactNode; onPick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={current || undefined}
        onClick={onPick}
        className="group grid w-full grid-cols-[42px_minmax(0,1fr)_auto] gap-3.5 border-b px-[18px] py-[15px] text-left hover:bg-muted focus-visible:-outline-offset-3 aria-[current]:bg-pale"
      >
        <i className={cn('grid size-[42px] place-items-center rounded-[10px] bg-pale text-primary group-aria-[current]:bg-card', tone === 'ok' && 'bg-okbg text-ok', tone === 'bad' && 'bg-badbg text-destructive group-aria-[current]:bg-badbg')}>
          <Icon name={icon} />
        </i>
        <span>
          <b className="block wrap-anywhere text-ink">{title}</b>
          <small className={cn('block text-sm wrap-anywhere text-muted-foreground', late && 'text-destructive')}>{note}</small>
        </span>
        {when}
      </button>
    </li>
  )
}
/** Màn hình hẹp thì phần chi tiết nằm dưới danh sách nên cuộn tới đó. */
export function revealDetail(id: string) {
  if (window.matchMedia('(max-width:1000px)').matches) document.getElementById(id)?.scrollIntoView()
}
export const DetailTitle = (props: React.ComponentProps<'h2'>) => <h2 className="mt-3 text-[26px] wrap-anywhere" {...props} />
