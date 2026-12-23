import { toast } from 'sonner'

export async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done)
  } catch {
    toast.error('Trình duyệt không cho sao chép tự động; hãy chọn và sao chép thủ công.')
  }
}
