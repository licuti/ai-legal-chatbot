import { useSyncExternalStore } from 'react'

function createStore<T>(value: T) {
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
}

/* ---------- dòng báo ở góc trang ---------- */
export type Notice = { text: string; error: boolean }
const notice = createStore<Notice>({ text: '', error: false })
let timer: ReturnType<typeof setTimeout> | undefined

export function notify(text: string, error = false) {
  clearTimeout(timer)
  notice.set({ text, error })
  if (text) timer = setTimeout(() => notice.set({ text: '', error: false }), error ? 8000 : 4000)
}
export const useNotice = () => useSyncExternalStore(notice.subscribe, notice.get)

/* ---------- hỏi lại trước khi làm ---------- */
export type Question = { title: string; body?: string; action: string; danger?: boolean }
type Asking = Question & { answer: (ok: boolean) => void }
const asking = createStore<Asking | null>(null)

/** Hỏi lại trong hộp thoại; trả về true khi người dùng đồng ý. */
export function confirm(q: Question): Promise<boolean> {
  asking.get()?.answer(false)
  return new Promise((resolve) => {
    asking.set({ ...q, answer: (ok) => { asking.set(null); resolve(ok) } })
  })
}
/** Đóng hộp hỏi lại như khi trả lời Không, ví dụ lúc hết phiên. */
export const dismissQuestion = () => asking.get()?.answer(false)
export const useQuestion = () => useSyncExternalStore(asking.subscribe, asking.get)
