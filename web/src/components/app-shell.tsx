import { useCallback, useEffect, useRef, useState } from 'react'
import { LogOutIcon, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ActionButton } from './common'
import { Logo } from './login-frame'
import { Separator } from './ui/separator'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem,
  SidebarProvider, SidebarSeparator, SidebarTrigger, useSidebar,
} from './ui/sidebar'

export type View<T extends string = string> = { id: T; name: string; icon: LucideIcon }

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
      toast.dismiss()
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

type MenuProps<T extends string> = {
  base: string
  views: readonly View<T>[]
  view: T
  counts?: Partial<Record<T, number>>
  user: string
  note?: string
  onLogout: () => unknown
}
type Props<T extends string> = MenuProps<T> & { content: Record<T, React.ReactNode> }

/** Khung trang sau đăng nhập. Mọi mục luôn được giữ trong trang, chỉ ẩn đi, để không mất chữ đang nhập dở khi chuyển mục. */
export function AppShell<T extends string>({ content, ...menu }: Props<T>) {
  const { views, view } = menu
  return (
    <SidebarProvider>
      <AppMenu {...menu} />
      <SidebarInset className="min-w-0 bg-muted">
        <div className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background px-4 text-sm">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="my-3.5 mr-1" />
          {views.find((v) => v.id === view)?.name}
        </div>
        <div className="w-full max-w-7xl p-4 text-sm md:p-6">
          {views.map((v) => <div key={v.id} id={`muc-${v.id}`} hidden={v.id !== view}>{content[v.id]}</div>)}
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

function AppMenu<T extends string>({ base, views, view, counts, user, note, onLogout }: MenuProps<T>) {
  const { setOpenMobile } = useSidebar()
  return (
    <Sidebar>
      <SidebarHeader className="p-4"><Logo className="text-white" /></SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label="Các mục quản trị">
            <SidebarMenu>
              {views.map((v) => (
                <SidebarMenuItem key={v.id}>
                  <SidebarMenuButton className="text-sidebar-foreground" isActive={v.id === view} onClick={() => setOpenMobile(false)}
                    render={<a href={`${base}/${v.id}`} aria-current={v.id === view ? 'page' : undefined} />}>
                    <v.icon /><span>{v.name}</span>
                  </SidebarMenuButton>
                  {!!counts?.[v.id] && (
                    <SidebarMenuBadge className="bg-sidebar-primary text-sidebar-primary-foreground peer-hover/menu-button:text-sidebar-primary-foreground peer-data-active/menu-button:text-sidebar-primary-foreground">{counts[v.id]}</SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      <SidebarSeparator className="data-horizontal:w-auto" />
      <SidebarFooter>
        <div className="px-2 pt-1 text-sm">
          <b className="block wrap-anywhere text-sidebar-accent-foreground">{user}</b>
          {note}
        </div>
        <ActionButton variant="ghost" size="sm" className="justify-start hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" run={onLogout}><LogOutIcon />Đăng xuất</ActionButton>
      </SidebarFooter>
    </Sidebar>
  )
}
