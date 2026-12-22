import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { LoginForm } from "@/components/login-form"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session"

export const dynamic = "force-dynamic"

export default async function LoginPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const session = await verifySessionToken(token)
  if (session) {
    redirect("/")
  }
  return <LoginForm />
}
