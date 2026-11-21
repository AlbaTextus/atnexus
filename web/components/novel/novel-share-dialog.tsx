"use client"

import { useEffect, useState } from "react"
import { Check, Copy, Download } from "lucide-react"
import { feedback } from "@/lib/feedback"
import type { NovelDetailModel } from "@/lib/novel/novel-view-models"
import { NovelCover } from "./novel-cover"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let current = ""
  for (const ch of text.replace(/\s+/g, " ").trim()) {
    const candidate = current + ch
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current)
      current = ch
      if (lines.length === maxLines) break
    } else {
      current = candidate
    }
  }
  if (lines.length < maxLines && current) {
    lines.push(current)
  } else if (lines.length === maxLines && current) {
    const last = lines[maxLines - 1]
    lines[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : "…"
  }
  return lines
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.closePath()
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.referrerPolicy = "no-referrer"
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function renderSharePosterBlob(novel: NovelDetailModel, shareUrl: string): Promise<Blob | null> {
  const scale = 2
  const width = 720
  const height = 960
  const canvas = document.createElement("canvas")
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.scale(scale, scale)

  // Paper background with subtle warm-blue ambient glow.
  ctx.fillStyle = "#faf9f7"
  ctx.fillRect(0, 0, width, height)

  const warmGlow = ctx.createRadialGradient(140, 110, 20, 140, 110, 420)
  warmGlow.addColorStop(0, "rgba(198, 97, 63, 0.14)")
  warmGlow.addColorStop(1, "rgba(198, 97, 63, 0)")
  ctx.fillStyle = warmGlow
  ctx.fillRect(0, 0, width, height)

  const coolGlow = ctx.createRadialGradient(600, 220, 20, 600, 220, 420)
  coolGlow.addColorStop(0, "rgba(82, 137, 199, 0.13)")
  coolGlow.addColorStop(1, "rgba(82, 137, 199, 0)")
  ctx.fillStyle = coolGlow
  ctx.fillRect(0, 0, width, height)

  // Inner card surface.
  ctx.save()
  ctx.shadowColor = "rgba(20, 20, 19, 0.08)"
  ctx.shadowBlur = 32
  ctx.shadowOffsetY = 12
  ctx.fillStyle = "#ffffff"
  drawRoundedRect(ctx, 40, 40, width - 80, height - 80, 24)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = "rgba(20, 20, 19, 0.08)"
  ctx.lineWidth = 1
  drawRoundedRect(ctx, 40, 40, width - 80, height - 80, 24)
  ctx.stroke()

  // Cover artwork or typographic book cover fallback.
  const coverX = 88
  const coverY = 92
  const coverW = 216
  const coverH = 290
  const coverImg = novel.cover ? await loadCorsImage(novel.cover) : null

  ctx.save()
  ctx.shadowColor = "rgba(38, 43, 65, 0.18)"
  ctx.shadowBlur = 24
  ctx.shadowOffsetY = 10
  drawRoundedRect(ctx, coverX, coverY, coverW, coverH, 12)
  ctx.fillStyle = "#eef1f5"
  ctx.fill()
  ctx.restore()

  ctx.save()
  drawRoundedRect(ctx, coverX, coverY, coverW, coverH, 12)
  ctx.clip()
  if (coverImg) {
    const ratio = Math.max(coverW / coverImg.naturalWidth, coverH / coverImg.naturalHeight)
    const dw = coverImg.naturalWidth * ratio
    const dh = coverImg.naturalHeight * ratio
    ctx.drawImage(coverImg, coverX + (coverW - dw) / 2, coverY + (coverH - dh) / 2, dw, dh)
  } else {
    const fallbackGrad = ctx.createLinearGradient(coverX, coverY, coverX + coverW, coverY + coverH)
    fallbackGrad.addColorStop(0, "#f2e9e4")
    fallbackGrad.addColorStop(1, "#e3eaf3")
    ctx.fillStyle = fallbackGrad
    ctx.fillRect(coverX, coverY, coverW, coverH)
    ctx.fillStyle = "#5e5d59"
    ctx.font = '600 44px "Noto Serif SC", "Songti SC", serif'
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(novel.title.slice(0, 1) || "书", coverX + coverW / 2, coverY + coverH / 2)
  }
  ctx.restore()

  // Book metadata column.
  const metaX = 336
  const metaW = width - 88 - metaX
  ctx.textAlign = "left"
  ctx.textBaseline = "top"

  ctx.fillStyle = "#c6613f"
  ctx.font = '600 13px system-ui, -apple-system, "PingFang SC", sans-serif'
  ctx.fillText("ALBATEXTUS · 书库推荐", metaX, coverY + 4)

  ctx.fillStyle = "#141413"
  ctx.font = '700 28px system-ui, -apple-system, "PingFang SC", sans-serif'
  const titleLines = wrapCanvasText(ctx, novel.title, metaW, 3)
  let cursorY = coverY + 38
  for (const line of titleLines) {
    ctx.fillText(line, metaX, cursorY)
    cursorY += 38
  }

  cursorY += 10
  ctx.fillStyle = "#5e5d59"
  ctx.font = '500 16px system-ui, -apple-system, "PingFang SC", sans-serif'
  ctx.fillText(`作者：${novel.author}`, metaX, cursorY)

  cursorY += 32
  const statsText = [novel.status, novel.words !== "0 字" ? novel.words : "", novel.chapterCount ? `${novel.chapterCount} 章` : ""]
    .filter(Boolean)
    .join(" · ")
  if (statsText) {
    ctx.fillStyle = "#7a7974"
    ctx.font = '400 14px system-ui, -apple-system, "PingFang SC", sans-serif'
    ctx.fillText(statsText, metaX, cursorY)
    cursorY += 32
  }

  // Tags.
  if (novel.tags.length > 0) {
    let tagX = metaX
    ctx.font = '500 13px system-ui, -apple-system, "PingFang SC", sans-serif'
    for (const tag of novel.tags.slice(0, 3)) {
      const textW = ctx.measureText(tag).width
      const pillW = textW + 22
      if (tagX + pillW > metaX + metaW) break
      ctx.fillStyle = "#f3f4f6"
      drawRoundedRect(ctx, tagX, cursorY, pillW, 28, 999)
      ctx.fill()
      ctx.fillStyle = "#3d3d3a"
      ctx.fillText(tag, tagX + 11, cursorY + 7)
      tagX += pillW + 8
    }
  }

  // Divider before synopsis.
  const dividerY = coverY + coverH + 40
  ctx.strokeStyle = "rgba(20, 20, 19, 0.08)"
  ctx.beginPath()
  ctx.moveTo(88, dividerY)
  ctx.lineTo(width - 88, dividerY)
  ctx.stroke()

  // Synopsis excerpt.
  const synopsisText = novel.synopsis.join(" ").trim() || "前往 ALBATEXTUS 书库阅读完整作品。"
  ctx.fillStyle = "#2b2b29"
  ctx.font = '400 17px system-ui, -apple-system, "PingFang SC", sans-serif'
  const synopsisLines = wrapCanvasText(ctx, synopsisText, width - 176, 6)
  let synY = dividerY + 34
  for (const line of synopsisLines) {
    ctx.fillText(line, 88, synY)
    synY += 32
  }

  // Footer band.
  const footerY = height - 128
  ctx.strokeStyle = "rgba(20, 20, 19, 0.08)"
  ctx.beginPath()
  ctx.moveTo(88, footerY)
  ctx.lineTo(width - 88, footerY)
  ctx.stroke()

  ctx.fillStyle = "#141413"
  ctx.font = '700 18px system-ui, -apple-system, "PingFang SC", sans-serif'
  ctx.fillText("ALBATEXTUS", 88, footerY + 26)

  ctx.fillStyle = "#7a7974"
  ctx.font = '400 13px ui-monospace, SFMono-Regular, Menlo, monospace'
  const urlLines = wrapCanvasText(ctx, shareUrl, width - 176, 1)
  ctx.fillText(urlLines[0] || shareUrl, 88, footerY + 54)

  return new Promise(resolve => canvas.toBlob(blob => resolve(blob), "image/png"))
}

export function NovelShareDialog({
  novel,
  open,
  onOpenChange,
}: {
  novel: NovelDetailModel
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [shareUrl, setShareUrl] = useState(`/library/books/${novel.id}`)

  useEffect(() => {
    if (!open) return
    setShareUrl(`${window.location.origin}/library/books/${novel.id}`)
  }, [open, novel.id])

  const synopsisText = novel.synopsis.join(" ").trim() || "前往 ALBATEXTUS 书库阅读完整作品。"

  async function saveImage() {
    if (saving) return
    setSaving(true)
    try {
      const blob = await renderSharePosterBlob(novel, shareUrl)
      if (!blob) {
        feedback.error("生成分享图失败，请稍后重试。")
        return
      }
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      const safeTitle = novel.title.replace(/[\\/:*?"<>|]+/g, "_").trim() || `book-${novel.id}`
      anchor.href = objectUrl
      anchor.download = `${safeTitle}-分享图.png`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
      feedback.success("分享图已保存")
    } catch {
      feedback.error("保存分享图失败，请稍后重试。")
    } finally {
      setSaving(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      feedback.success("作品链接已复制")
      setTimeout(() => setCopied(false), 1800)
    } catch {
      feedback.error("复制失败，请手动复制地址栏链接。")
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>分享作品</DialogTitle>
        <DialogDescription>保存作品分享海报或复制链接发送给好友。</DialogDescription>
      </DialogHeader>

      <div className="novel-share-poster">
        <div className="novel-share-poster-top">
          <div className="novel-share-poster-cover">
            <NovelCover src={novel.cover} title={novel.title} fallback={novel.title.slice(0, 1) || "书"} />
          </div>
          <div className="novel-share-poster-meta">
            <span className="novel-share-poster-brand">ALBATEXTUS · 书库推荐</span>
            <h3>{novel.title}</h3>
            <p className="novel-share-poster-author">作者：{novel.author}</p>
            <p className="novel-share-poster-stats">
              {[novel.status, novel.words !== "0 字" ? novel.words : "", novel.chapterCount ? `${novel.chapterCount} 章` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {novel.tags.length > 0 && <div className="novel-share-poster-tags">
              {novel.tags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}
            </div>}
          </div>
        </div>

        <p className="novel-share-poster-synopsis">{synopsisText}</p>

        <div className="novel-share-poster-footer">
          <strong>ALBATEXTUS</strong>
          <span>{shareUrl}</span>
        </div>
      </div>

      <DialogFooter className="gap-2 sm:justify-end">
        <Button type="button" variant="outline" onClick={() => void copyLink()}>
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "已复制" : "复制链接"}
        </Button>
        <Button type="button" disabled={saving} onClick={() => void saveImage()}>
          <Download className="size-4" aria-hidden="true" />
          {saving ? "生成中…" : "保存分享图"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
