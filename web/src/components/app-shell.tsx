import { useCallback, useEffect, useRef, useState } from 'react'
import { notify } from '@/lib/notify'
import { ActionButton, Icon } from './common'
import { Logo } from './login-frame'

export type View<T extends string = string> = { id: T; name: string; icon: string }

/**
 * Mục đang xem đi theo địa chỉ, ví dụ /admin/thong-ke. Địa chỉ lạ thì về mục đầu.
 * Liên kết kiểu cũ có dấu # (/admin#thong-ke) được đổi sang địa chỉ mới.
 */
export function usePathView<T extends string>(base: string, views: readonly View<T>[]) {
  const fromUrl = useCallback((): T => {
    const old = location.hash.slice(1)
    if (views.some((v) => v.id === old)) history.replaceState(null, '', `${base}/${old}`)
    return views.find((v) => `${base}/${v.id}` === location.pathname)?.id ?? views[0].id
  }, [base, views])
  const [view, setView] = useState<T>(fromUrl)
  const shown = useRef(view)
  const show = useCallback((id: T) => {
    if (location.pathname !== `${base}/${id}`) history.pushState(null, '', `${base}/${id}`)
    shown.current = id
    setView(id)
    window.scrollTo(0, 0)
  }, [base])
  useEffect(() => {
    const go = (id: T) => {
      if (id === shown.current) return
      notify('')
      show(id)
    }
    const onUrl = () => go(fromUrl())
    // Liên kết tới một mục thì đổi mục tại chỗ, không tải lại trang. Bấm kèm Ctrl vẫn mở tab mới như thường.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.('a')
      if (!link || link.target || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const to = views.find((v) => link.getAttribute('href') === `${base}/${v.id}`)
      if (!to) return
      e.preventDefault()
      go(to.id)
    }
    window.addEventListener('popstate', onUrl)
    window.addEventListener('hashchange', onUrl)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('popstate', onUrl)
      window.removeEventListener('hashchange', onUrl)
      document.removeEventListener('click', onClick)
    }
  }, [base, views, fromUrl, show])
  return { view, show }
}

type Props<T extends string> = {
  base: string
  views: readonly View<T>[]
  view: T
  counts?: Partial<Record<T, number>>
  user: string
  note?: string
  onLogout: () => unknown
  content: Record<T, React.ReactNode>
}
/** Khung trang sau đăng nhập. Mọi mục luôn được giữ trong trang, chỉ ẩn đi, để không mất chữ đang nhập dở khi chuyển mục. */
export function AppShell<T extends string>({ base, views, view, counts, user, note, onLogout, content }: Props<T>) {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [view])
  return (
    <div className="min-h-screen nav:grid nav:grid-cols-[244px_minmax(0,1fr)]">
      <aside className="sticky top-0 z-5 grid grid-cols-[auto_minmax(0,1fr)] items-center bg-night px-3 py-2 text-[#d6e1ff] nav:flex nav:h-screen nav:flex-col nav:items-stretch nav:overflow-y-auto nav:px-3.5 nav:py-[22px]">
        <Logo className="px-1 text-[21px] text-white nav:mb-7 nav:px-2.5 nav:text-2xl" />
        <nav ref={nav} aria-label="Các mục quản trị" className="col-span-2 row-start-2 flex gap-[3px] overflow-x-auto nav:grid nav:overflow-visible">
          {views.map((v) => (
            <a
              key={v.id}
              href={`${base}/${v.id}`}
              aria-current={v.id === view ? 'page' : undefined}
              className="flex min-h-11 flex-none items-center gap-3 rounded-lg px-3 font-medium whitespace-nowrap text-inherit no-underline hover:bg-white/8 aria-[current]:bg-white/14 aria-[current]:font-semibold aria-[current]:text-white"
            >
              <Icon name={v.icon} />{v.name}
              {!!counts?.[v.id] && <span className="ml-0.5 rounded-md bg-mark px-[7px] text-[13px] leading-[22px] font-semibold text-[#17213a] nav:ml-auto">{counts[v.id]}</span>}
            </a>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 text-sm leading-[1.4] nav:mt-auto nav:justify-between nav:border-t nav:border-white/14 nav:px-2.5 nav:pt-3.5">
          <div className="min-w-0 max-nav:hidden">
            <b className="block wrap-anywhere text-white">{user}</b>
            <span>{note}</span>
          </div>
          <ActionButton variant="link" className="text-sm text-[#d6e1ff]" run={onLogout}>Đăng xuất</ActionButton>
        </div>
      </aside>
      <main className="max-w-[1360px] min-w-0 px-3.5 pt-5 pb-10 nav:px-[34px] nav:pt-7 nav:pb-[60px]">
        {views.map((v) => <div key={v.id} id={`muc-${v.id}`} hidden={v.id !== view}>{content[v.id]}</div>)}
      </main>
    </div>
  )
}
