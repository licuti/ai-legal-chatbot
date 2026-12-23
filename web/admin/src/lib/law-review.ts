import type { Finding, LawUpload } from './types'

const KIND: Record<string, string> = {
  structure: 'Số Điều', missing: 'Thiếu nội dung', reference: 'Dẫn chiếu', junk: 'Ký tự lạ', file: 'Lưu ý khi đọc file',
  amendment: 'Văn bản sửa đổi', replaced: 'Luật bị thay thế', typo: 'Chính tả', number: 'Con số', other: 'Khác',
}
export const findingTitle = (f: Finding) => `${f.article ? `Điều ${f.article}. ` : ''}${KIND[f.kind] ?? KIND.other}`

/** Mục đang chọn: 'safe' là các chỗ chỉ sửa dấu, 'f12' là mục rà soát số 12, 'a3' là Điều ở vị trí 3. */
export type Selected = '' | 'safe' | `f${number}` | `a${number}`
export type ReviewRow = { id: Selected; must: boolean; title: string; note: string }

/** Mục bắt buộc trước, rồi gói sửa dấu, rồi các mục nên xem. */
export function reviewRows(findings: Finding[]): ReviewRow[] {
  const row = (f: Finding): ReviewRow => ({ id: `f${f.id}`, must: f.level === 'must', title: findingTitle(f), note: f.reason })
  const safe = findings.filter((f) => f.level === 'safe').length
  return [
    ...findings.filter((f) => f.level === 'must').map(row),
    ...(safe ? [{ id: 'safe', must: false, title: `${safe} chỗ chỉ sửa dấu`, note: 'Xem nhanh rồi nhận tất cả một lần' } as ReviewRow] : []),
    ...findings.filter((f) => f.level === 'check').map(row),
  ]
}

/** Vị trí Điều của một mục. Hai Điều trùng số thì lấy Điều có câu được trích. */
export function positionOf(articles: LawUpload['articles'], f: Finding): number {
  if (!f.article) return -1
  const same = articles.flatMap((a, i) => (a.article === f.article ? [i] : []))
  return same.find((i) => f.quote && articles[i].text.includes(f.quote)) ?? same[0] ?? -1
}

/** Vị trí các Điều được nhắc trong cảnh báo và có trong văn bản. */
export function nearby(articles: LawUpload['articles'], reason: string): number[] {
  const named = reason.match(/Điều \d+[a-zđ]?/g) ?? []
  return [...new Set(named.flatMap((m) => articles.flatMap((a, i) => (`Điều ${a.article}` === m ? [i] : []))))]
}
