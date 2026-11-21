"use client"

import { useId, useRef, useState } from "react"
import { Link } from "next-view-transitions"
import { ChevronRight, FileText, Folder, ListTree } from "lucide-react"
import type { TableOfContents } from "@/lib/athub/athub-client"
import { chapterReadHref, groupTocByVolume } from "@/lib/novel/reading"
import { ContentSectionHeading } from "./content-section-heading"
import { NovelAutoHeight } from "@/components/novel/novel-motion"

type Props = {
  novelId: number
  volumes: TableOfContents["volumes"]
  chapters: TableOfContents["chapters"]
  activeChapterId?: number | null
}

function ChapterTitles({ novelId, chapters, activeChapterId }: {
  novelId: number
  chapters: TableOfContents["chapters"]
  activeChapterId?: number | null
}) {
  return chapters.length ? <ul className="novel-chapter-branches">
    {chapters.map(chapter => {
      const isLastRead = activeChapterId === chapter.id
      return <li className="novel-chapter-leaf" key={chapter.id} data-last-read={isLastRead || undefined}>
        <Link href={chapterReadHref(novelId, chapter.volumeId, chapter.id)} className="novel-chapter-link">
          <FileText aria-hidden="true" />
          <span title={chapter.title}>{chapter.title}</span>
          {isLastRead && <em className="novel-chapter-last-read">上次读到</em>}
        </Link>
      </li>
    })}
  </ul> : <p className="novel-chapter-empty">暂无章节</p>
}

export function ChapterTree({ novelId, volumes, chapters, activeChapterId }: Props) {
  const [selectedVolume, setSelectedVolume] = useState<number | "ungrouped" | null>(null)
  const catalogId = useId()
  const { volumeGroups, ungrouped } = groupTocByVolume(volumes, chapters)
  const active = volumeGroups.find(volume => volume.key === selectedVolume)
  const previous = useRef<typeof active>(undefined)
  if (active) previous.current = active
  const shown = active || previous.current
  if (!volumes.length && !chapters.length) return null

  return <section className="panel novel-chapter-catalog" aria-labelledby="novel-catalog-heading">
    <ContentSectionHeading id="novel-catalog-heading" icon={ListTree} className="catalog-heading">目录</ContentSectionHeading>
    <div className={`novel-chapter-tree${volumeGroups.length ? " has-volumes" : ""}`}>
      {volumeGroups.length ? <>
        <div className="novel-chapter-volumes" role="group" aria-label="作品分卷" tabIndex={0}>
          <ul className="novel-chapter-root">
            {volumeGroups.map(volume => <li key={volume.key}>
              <button type="button" className="novel-chapter-volume" id={`${catalogId}-volume-${volume.key}`}
                aria-expanded={active?.key === volume.key} aria-controls={`${catalogId}-chapters`}
                onClick={() => setSelectedVolume(active?.key === volume.key ? null : volume.key)}>
                <ChevronRight className="novel-tree-chevron" aria-hidden="true" /><Folder aria-hidden="true" /><span title={volume.title}>{volume.title}</span>
              </button>
            </li>)}
          </ul>
        </div>
        <div id={`${catalogId}-chapters`} className="novel-chapter-content" role="region" data-open={Boolean(active)}
          aria-labelledby={active ? `${catalogId}-volume-${active.key}` : undefined} aria-hidden={!active} inert={!active || undefined} tabIndex={active ? 0 : -1}>
          <NovelAutoHeight open={Boolean(active)} clampToParent>
            {shown && <div key={shown.key} className="novel-motion-enter">
              <ChapterTitles novelId={novelId} chapters={shown.chapters} activeChapterId={activeChapterId} />
            </div>}
          </NovelAutoHeight>
        </div>
      </> : <div className="novel-chapter-content" role="region" aria-label="章节" tabIndex={0}>
        <ChapterTitles novelId={novelId} chapters={ungrouped} activeChapterId={activeChapterId} />
      </div>}
    </div>
  </section>
}
