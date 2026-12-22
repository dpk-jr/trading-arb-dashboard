import { Suspense } from "react"
import { TradingArbDashboard } from "@/components/dashboard"
import { buildDashboardPayload } from "@/lib/fetchers"
import type { DashboardPayload } from "@/lib/types"

export const dynamic = "force-dynamic"

async function LiveDashboardLoader() {
  let initialData: DashboardPayload | undefined
  try {
    initialData = await buildDashboardPayload()
  } catch {
    initialData = undefined
  }
  return <TradingArbDashboard initialData={initialData} />
}

export default function HomePage() {
  return (
    <Suspense fallback={<TradingArbDashboard />}>
      <LiveDashboardLoader />
    </Suspense>
  )
}
