import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { isPositiveIntParam, isVolumeParam } from "@/lib/novel/reading"

export const metadata: Metadata = { title: "阅读 · atnexus" }

type Params = Promise<{ id: string; volumeId: string; chapterId: string }>

export default async function ReadChapterPage({ params }: { params: Params }) {
  const { id, volumeId, chapterId } = await params
  if (!isPositiveIntParam(id) || !isVolumeParam(volumeId) || !isPositiveIntParam(chapterId)) {
    notFound()
  }
  return null
}
