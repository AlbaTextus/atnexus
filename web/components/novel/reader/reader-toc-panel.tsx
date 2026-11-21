"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "next-view-transitions"
import { ChevronRight, LocateFixed, X } from "lucide-react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { TableOfContents } from "@/lib/athub/athub-client"
import { chapterReadHref, groupTocByVolume, type TocChapter } from "@/lib/novel/reading"

type Props = {
  novelId: number
  volumes: TableOfContents["volumes"]
  chapters: TableOfContents["chapters"]
  activeChapterId: number
  open: boolean
  onClose: () => void
  onSelectChapter?: () => void
}

function TocChapterList({ novelId, chapters, activeChapterId, activeRef, onSelectChapter }: {
  novelId: number
  chapters: TocChapter[]
  activeChapterId: number
  activeRef: React.RefObject<HTMLAnchorElement | null>
  onSelectChapter?: () => void
}) {
  return <ul className="novel-reader-toc-chapters">
    {chapters.map(chapter => {
      const isCurrent = chapter.id === activeChapterId
      return <li key={chapter.id}>
        <Link
          ref={isCurrent ? activeRef : undefined}
          href={chapterReadHref(novelId, chapter.volumeId, chapter.id)}
          className="novel-reader-toc-link"
          aria-current={isCurrent ? "page" : undefined}
          onClick={onSelectChapter}
          title={chapter.title}
        >
          <span className="novel-reader-toc-title">{chapter.title}</span>
        </Link>
      </li>
    })}
  </ul>
}

/** Collapsible table-of-contents sidebar for the novel reader. */
export function ReaderTocPanel({ novelId, volumes, chapters, activeChapterId, open, onClose, onSelectChapter }: Props) {
  const { volumeGroups, orderedChapters, ungrouped } = useMemo(
    () => groupTocByVolume(volumes, chapters),
    [volumes, chapters],
  )
  const activeChapter = orderedChapters.find(chapter => chapter.id === activeChapterId)
  const activeVolumeKey: number | "ungrouped" | null = activeChapter
    ? (activeChapter.volumeId !== null && volumeGroups.some(group => group.key === activeChapter.volumeId)
      ? activeChapter.volumeId
      : (volumeGroups.some(group => group.key === "ungrouped") ? "ungrouped" : null))
    : null

  const [expanded, setExpanded] = useState<Set<number | "ungrouped">>(() =>
    new Set(activeVolumeKey !== null ? [activeVolumeKey] : volumeGroups.slice(0, 1).map(group => group.key)),
  )
  const activeRef = useRef<HTMLAnchorElement | null>(null)

  useEffect(() => {
    if (activeVolumeKey === null) return
    setExpanded(prev => {
      if (prev.has(activeVolumeKey)) return prev
      const next = new Set(prev)
      next.add(activeVolumeKey)
      return next
    })
  }, [activeVolumeKey])

  useEffect(() => {
    if (!open) return
    const timer = requestAnimationFrame(() => {
      activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    })
    return () => cancelAnimationFrame(timer)
  }, [open, activeChapterId])

  const toggleVolume = (key: number | "ungrouped") => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const locateCurrent = () => {
    if (activeVolumeKey !== null) {
      setExpanded(prev => {
        if (prev.has(activeVolumeKey)) return prev
        const next = new Set(prev)
        next.add(activeVolumeKey)
        return next
      })
    }
    requestAnimationFrame(() => {
      activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" })
    })
  }

  return <aside className={`novel-reader-toc${open ? " is-open" : ""}`} aria-label="章节目录" aria-hidden={!open || undefined} inert={!open || undefined}>
    <div className="novel-reader-panel-header">
      <div className="novel-reader-panel-title">
        <h2>目录</h2>
        <span>{orderedChapters.length} 章</span>
      </div>
      <div className="novel-reader-panel-actions">
        {activeChapter && <button type="button" className="novel-reader-icon-btn" onClick={locateCurrent} title="定位到当前章节" aria-label="定位到当前章节">
          <LocateFixed aria-hidden="true" />
        </button>}
        <button type="button" className="novel-reader-icon-btn" onClick={onClose} title="收起目录" aria-label="收起目录">
          <X aria-hidden="true" />
        </button>
      </div>
    </div>
    <div className="novel-reader-toc-scroll">
      {orderedChapters.length === 0 ? <p className="novel-reader-toc-empty">暂无章节</p>
        : volumeGroups.length > 0 ? <ul className="novel-reader-toc-volumes">
          {volumeGroups.map(group => {
            const isOpen = expanded.has(group.key)
            return <Collapsible key={group.key} open={isOpen} onOpenChange={() => toggleVolume(group.key)} render={<li className="novel-reader-toc-volume-item" />}>
              <CollapsibleTrigger className="novel-reader-toc-volume-btn">
                <ChevronRight className="novel-reader-toc-chevron" aria-hidden="true" />
                <span className="novel-reader-toc-volume-name" title={group.title}>{group.title}</span>
                <span className="novel-reader-toc-volume-count">{group.chapters.length}</span>
              </CollapsibleTrigger>
              <CollapsibleContent className="novel-reader-toc-volume-panel">
                <div className="novel-reader-toc-volume-body">
                  {group.chapters.length > 0
                    ? <TocChapterList novelId={novelId} chapters={group.chapters} activeChapterId={activeChapterId} activeRef={activeRef} onSelectChapter={onSelectChapter} />
                    : <p className="novel-reader-toc-empty-vol">暂无章节</p>}
                </div>
              </CollapsibleContent>
            </Collapsible>
          })}
        </ul>
        : <TocChapterList novelId={novelId} chapters={ungrouped} activeChapterId={activeChapterId} activeRef={activeRef} onSelectChapter={onSelectChapter} />}
    </div>
  </aside>
}
