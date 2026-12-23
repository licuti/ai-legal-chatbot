export type Look = { title: string; welcome: string; color: string; side: 'left' | 'right' }

export const DEFAULT_COLOR = '#1a4fcf'
export const DEFAULT_TITLE = 'Hỏi đáp pháp luật'
export const DEFAULT_WELCOME = 'Xin chào! Mình giúp tra cứu quy định pháp luật và chỉ rõ điều luật làm căn cứ. Bạn muốn hỏi gì?'

export const oneLine = (text: string) => text.trim().replace(/\s+/g, ' ')
const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Mã nhúng để dán vào trang web. Chỉ ghi những gì khác mặc định của widget.js. */
export function snippet(origin: string, key: string | null, look: Look) {
  const parts = [`<script src="${origin}/widget.js" data-key="${key ?? 'pk_live_...'}"`]
  if (look.title.trim()) parts.push(`data-title="${attr(look.title.trim())}"`)
  if (look.welcome.trim()) parts.push(`data-welcome="${attr(oneLine(look.welcome))}"`)
  if (look.color !== DEFAULT_COLOR) parts.push(`data-color="${look.color}"`)
  if (look.side === 'left') parts.push('data-position="left"')
  return `${parts.join(' ')} async></script>`
}

/** Màu chữ đọc được trên nền đã chọn. Cùng quy tắc với widget.js: nền sáng thì dùng chữ tối. */
export function textOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? '#fff' : '#111827'
}
