import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/common'
import { Card, CardTitle } from '@/components/ui/card'
import { logQuery } from '@/admin/lib/api'
import { dateTime } from '@/lib/format'
import { useSession } from '@/admin/lib/session'

const ACTIONS: Record<string, string> = {
  login: 'đăng nhập', approve_signup: 'duyệt đăng ký', reject_signup: 'từ chối đăng ký', set_plan: 'đổi gói', suspend: 'tạm ngừng',
  activate: 'mở lại', new_login_key: 'cấp khóa đăng nhập mới cho', revoke_key: 'thu hồi khóa', create_invoice: 'lập hóa đơn', mark_paid: 'xác nhận đã nhận tiền', void_invoice: 'hủy hóa đơn',
  upload_law: 'tải lên văn bản', edit_law: 'sửa thông tin văn bản', edit_law_article: 'sửa nội dung', review_law: 'nhờ AI rà soát', fix_law_marks: 'nhận sửa dấu',
  accept_law_fix: 'nhận đề xuất sửa trong', dismiss_law_finding: 'bỏ qua mục rà soát ở', publish_law: 'đưa vào sử dụng', unpublish_law: 'gỡ xuống', delete_law_draft: 'xóa bản nháp',
  end_law: 'đổi ngày hết hiệu lực của', save_ai: 'lưu cấu hình AI', check_ai: 'chạy câu hỏi mẫu với', apply_ai: 'cho bot dùng', undo_ai: 'quay lại dùng',
  backup_ai: 'đặt làm AI dự phòng', no_backup_ai: 'bỏ AI dự phòng', limit_ai: 'đặt giới hạn chi phí AI', delete_ai: 'xóa cấu hình AI',
}

export function LogView() {
  const { planName } = useSession()
  const log = useQuery(logQuery).data ?? []
  return (
    <>
      <PageHeader title="Nhật ký" note="Mọi thao tác thay đổi trên trang này." />
      <Card>
        <CardTitle>Nhật ký thao tác</CardTitle>
        <ul>
          {log.map((r, i) => (
            <li key={log.length - i} className="flex items-center justify-between gap-3 border-b py-[11px] wrap-anywhere">
              <span>
                <b>{r.username}</b> {ACTIONS[r.action] ?? r.action} {r.action === 'set_plan' ? r.target.replace(/[^ ]+$/, planName) : r.target}
              </span>
              <time dateTime={r.created_at} className="flex-none text-sm text-muted-foreground">{dateTime(r.created_at)}</time>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
