import { useSyncExternalStore } from 'react'

export type Question = { title: string; body?: string; action: string; danger?: boolean }
type Asking = Question & { answer: (ok: boolean) => void }

let asking: Asking | null = null
const listeners = new Set<() => void>()
function set(next: Asking | null) {
  asking = next
  listeners.forEach((l) => l())
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** Hỏi lại trong hộp thoại; trả về true khi người dùng đồng ý. */
export function confirm(q: Question): Promise<boolean> {
  asking?.answer(false)
  return new Promise((resolve) => {
    set({ ...q, answer: (ok) => { set(null); resolve(ok) } })
  })
}
/** Đóng hộp hỏi lại như khi trả lời Không, ví dụ lúc hết phiên. */
export const dismissQuestion = () => asking?.answer(false)
export const useQuestion = () => useSyncExternalStore(subscribe, () => asking)
