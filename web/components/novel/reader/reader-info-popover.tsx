"use client"

import { Link } from "next-view-transitions"
import { BookOpenText, ExternalLink, History, X } from "lucide-react"
import { contentDate, novelStatus, safeContentURL, type ChapterSummary, type ContentAuthor, type Novel } from "@/lib/athub/athub-client"

type Props = {
  novelId: number
  book: Novel
  author: ContentAuthor | null
  totalWords?: number
  totalChapters: number
  currentIndex: number
  currentVolumeTitle: string | null
  currentChapter: ChapterSummary | null
  chapterWordCount: number
  open: boolean
  onClose: () => void
}

/** Compact floating popover displaying book, author, and current chapter metadata. */
export function ReaderInfoPopover({
  novelId,
  book,
  author,
  totalWords,
  totalChapters,
  currentIndex,
  currentVolumeTitle,
  currentChapter,
  chapterWordCount,
  open,
  onClose,
}: Props) {
  if (!open) return null
  const coverSrc = safeContentURL(book.coverUrl)
  const authorLabel = book.authorId === null
    ? "未知作者"
    : author?.name?.trim() || `作者 #${book.authorId}`
  const volumeName = currentVolumeTitle?.trim() || ""
  const chapterName = currentChapter?.title?.trim() || ""

  return <section className="novel-reader-popover is-info" role="dialog" aria-label="卷章信息">
    <div className="novel-reader-panel-header">
      <div className="novel-reader-panel-title">
        <h2>卷章信息</h2>
      </div>
      <button type="button" className="novel-reader-icon-btn" onClick={onClose} title="关闭信息" aria-label="关闭信息">
        <X aria-hidden="true" />
      </button>
    </div>

    <div className="novel-reader-popover-scroll">
      <div className="novel-reader-info-hero">
        <div className="novel-reader-info-cover">
          {coverSrc
            ? <img src={coverSrc} alt={book.title} decoding="async" referrerPolicy="no-referrer" />
            : <BookOpenText aria-hidden="true" />}
        </div>
        <div className="novel-reader-info-summary">
          {book.title.trim() && <h3>{book.title}</h3>}
          <p className="novel-reader-info-author">{authorLabel}</p>
          <span className="novel-reader-info-status">{novelStatus(book.status)}</span>
        </div>
      </div>

      <dl className="novel-reader-info-grid">
        <div>
          <dt>全书字数</dt>
          <dd>{typeof totalWords === "number" ? `${totalWords.toLocaleString()} 字` : "—"}</dd>
        </div>
        <div>
          <dt>总章节数</dt>
          <dd>{totalChapters} 章</dd>
        </div>
        <div>
          <dt>当前进度</dt>
          <dd>{currentIndex >= 0 ? `第 ${currentIndex + 1} / ${totalChapters} 章` : "—"}</dd>
        </div>
        <div>
          <dt>本章字数</dt>
          <dd>{currentChapter ? `${chapterWordCount.toLocaleString()} 字` : "—"}</dd>
        </div>
      </dl>

      {currentChapter && <div className="novel-reader-info-chapter">
        <div className="novel-reader-info-chapter-label">当前卷章</div>
        {volumeName && <div className="novel-reader-info-volume-name">{volumeName}</div>}
        {chapterName && <div className="novel-reader-info-chapter-title">{chapterName}</div>}
        <div className="novel-reader-info-chapter-meta">
          <span>序号 #{currentChapter.order}</span>
          <span>更新于 {contentDate(currentChapter.updatedAt)}</span>
        </div>
      </div>}

      <div className="novel-reader-info-links">
        <Link href={`/library/books/${novelId}`} className="novel-reader-info-link" onClick={onClose}>
          <ExternalLink aria-hidden="true" />
          <span>作品详情</span>
        </Link>
        <Link href={`/library/books/${novelId}/history`} className="novel-reader-info-link" onClick={onClose}>
          <History aria-hidden="true" />
          <span>修订历史</span>
        </Link>
      </div>

      <div className="novel-reader-info-shortcuts">
        <span><kbd>←</kbd><kbd>→</kbd> 翻页/切章</span>
        <span><kbd>T</kbd> 目录</span>
        <span><kbd>I</kbd> 信息</span>
        <span><kbd>S</kbd> 设置</span>
        <span><kbd>Ctrl+F</kbd> 搜索</span>
      </div>
    </div>
  </section>
}
