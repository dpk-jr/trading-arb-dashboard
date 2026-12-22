import { Suspense } from "react"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { TradingArbDashboard } from "@/components/dashboard"
import { buildDashboardPayload } from "@/lib/fetchers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"
import type { DashboardPayload } from "@/lib/types"

export const dynamic = "force-dynamic"

async function LiveDashboardLoader() {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const session = await verifySessionToken(token)
  if (!session) {
    redirect("/login")
  }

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
