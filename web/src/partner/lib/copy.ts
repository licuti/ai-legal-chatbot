import { notify } from '@/lib/notify'

export async function copy(text: string, done: string) {
  if (!navigator.clipboard) return notify('Trình duyệt không cho sao chép tự động; hãy chọn và sao chép thủ công.', true)
  try {
    await navigator.clipboard.writeText(text)
    notify(done)
  } catch {
    notify('Không sao chép được; hãy chọn và sao chép thủ công.', true)
  }
}
