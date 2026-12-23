import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CreditCardIcon, HouseIcon, KeyRoundIcon, MessageCircleIcon, MessageSquareTextIcon } from 'lucide-react'
import { AppShell, usePathView } from '@/components/app-shell'
import { billingQuery, tenantQuery } from '../lib/api'
import { AnswersView } from './answers'
import { BillingView } from './billing'
import { KeysView } from './keys'
import { OverviewView } from './overview'
import { WidgetView } from './widget'

const VIEWS = [
  { id: 'tong-quan', name: 'Tổng quan', icon: HouseIcon },
  { id: 'widget', name: 'Khung chat', icon: MessageCircleIcon },
  { id: 'cau-tra-loi', name: 'Câu trả lời', icon: MessageSquareTextIcon },
  { id: 'khoa-api', name: 'Khóa và API', icon: KeyRoundIcon },
  { id: 'thanh-toan', name: 'Gói và hóa đơn', icon: CreditCardIcon },
] as const
type ViewId = (typeof VIEWS)[number]['id']

export function Shell({ onLogout }: { onLogout: () => void }) {
  const { view } = usePathView<ViewId>('/dashboard', VIEWS)
  // Khóa công khai vừa tạo, để điền vào mã nhúng. Máy chủ chỉ trả về một lần.
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const tenant = useQuery(tenantQuery).data
  const billing = useQuery(billingQuery).data
  if (!tenant) return null
  return (
    <AppShell
      base="/dashboard"
      views={VIEWS}
      view={view}
      user={tenant.name + (tenant.status === 'suspended' ? ' (đã tạm ngừng)' : '')}
      note={billing && `Gói ${billing.plans.find((p) => p.code === billing.plan)?.name ?? billing.plan}`}
      onLogout={onLogout}
      content={{
        'tong-quan': <OverviewView tenant={tenant} />,
        widget: <WidgetView tenant={tenant} publicKey={publicKey} onPublicKey={setPublicKey} />,
        'cau-tra-loi': <AnswersView tenant={tenant} />,
        'khoa-api': <KeysView onPublicKey={setPublicKey} />,
        'thanh-toan': billing && <BillingView billing={billing} />,
      }}
    />
  )
}
