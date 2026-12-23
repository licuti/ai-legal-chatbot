export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`
export const count = (n: number) => n.toLocaleString('vi-VN')
export const percent = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '–')
export const seconds = (ms: number) => `${(ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`
export const usd = (n: number) =>
  `${n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: n && n < 0.1 ? 4 : 2 })} USD`

export const dateTime = (ts: string) => new Date(ts).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
export const viDay = (iso: string) => iso.split('-').reverse().join('/')
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Số thập phân kiểu Việt Nam ("0,5"). Ô trống là null, chữ không phải số là NaN. */
export function decimal(text: string): number | null {
  const v = text.trim().replace(',', '.')
  return v === '' ? null : Number(v)
}
export const decimalText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
