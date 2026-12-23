import { useQuery } from '@tanstack/react-query'
import { Page, PageHeader } from '@/components/common'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
    <Page>
      <PageHeader title="Nhật ký" note="Mọi thao tác thay đổi trên trang này." />
      <Card>
        <CardContent>
          <Table>
            <TableHeader><TableRow><TableHead>Thao tác</TableHead><TableHead className="text-right">Lúc</TableHead></TableRow></TableHeader>
            <TableBody>
              {log.map((r, i) => (
                <TableRow key={log.length - i}>
                  <TableCell className="wrap-anywhere whitespace-normal">
                    <b className="text-foreground">{r.username}</b> {ACTIONS[r.action] ?? r.action} {r.action === 'set_plan' ? r.target.replace(/[^ ]+$/, planName) : r.target}
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground"><time dateTime={r.created_at}>{dateTime(r.created_at)}</time></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </Page>
  )
}
