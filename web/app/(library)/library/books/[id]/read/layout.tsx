import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { NovelReaderRouteShell } from "@/components/novel/novel-reader"
import { isPositiveIntParam } from "@/lib/novel/reading"

type Params = Promise<{ id: string }>

export default async function ReadBookLayout({
  params,
  children,
}: {
  params: Params
  children: ReactNode
}) {
  const { id } = await params
  if (!isPositiveIntParam(id)) {
    notFound()
  }
  return <NovelReaderRouteShell novelId={Number(id)}>{children}</NovelReaderRouteShell>
}
