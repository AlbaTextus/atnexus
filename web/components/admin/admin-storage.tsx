"use client"

import { useEffect, useState } from "react"
import { AlertCircle, RefreshCw } from "lucide-react"
import { api } from "@/lib/api"
import { fetchContent } from "@/lib/athub/athub-client"
import {
  storageError,
  type QuotaResponse,
  type UploadConfig,
} from "@/lib/admin/storage"
import { StorageChannelConfig } from "@/components/admin/storage-channel-config"
import { StorageSpaceOverview } from "@/components/admin/storage-space-overview"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export function AdminStorage() {
  const [healthy, setHealthy] = useState<boolean | null>(null)
  const [quota, setQuota] = useState<QuotaResponse | null>(null)
  const [config, setConfig] = useState<UploadConfig | null>(null)
  const [novelDatabaseSize, setNovelDatabaseSize] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")

    Promise.allSettled([
      api<{ status: string }>("/api/v2/healthz", { signal: controller.signal, cache: "no-store" }),
      api<QuotaResponse>("/api/v2/manage/quota", { signal: controller.signal, cache: "no-store" }),
      api<UploadConfig>("/api/v2/manage/sysConfig/upload", { signal: controller.signal, cache: "no-store" }),
      fetchContent<{ sizeBytes: number }>("/api/v5/admin/database-size", controller.signal),
    ]).then(([healthRes, quotaRes, configRes, databaseRes]) => {
      if (controller.signal.aborted) return

      const errors: string[] = []
      if (healthRes.status === "fulfilled") {
        setHealthy(healthRes.value.status === "ok")
      } else {
        setHealthy(false)
      }

      if (quotaRes.status === "fulfilled") setQuota(quotaRes.value)
      else errors.push(`空间占用：${storageError(quotaRes.reason)}`)

      if (configRes.status === "fulfilled") setConfig(configRes.value)
      else errors.push(`渠道配置：${storageError(configRes.reason)}`)

      if (databaseRes.status === "fulfilled") setNovelDatabaseSize(databaseRes.value.sizeBytes)
      else {
        setNovelDatabaseSize(null)
        const message = databaseRes.reason instanceof Error ? databaseRes.reason.message : storageError(databaseRes.reason)
        errors.push(`小说数据库：${message}`)
      }

      if (errors.length > 0) setError(errors.join("；"))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })

    return () => controller.abort()
  }, [revision])

  const refresh = () => setRevision(value => value + 1)

  return (
    <section className="space-y-7 [&>[data-slot=card]]:border [&>[data-slot=card]]:border-border [&>[data-slot=card]]:shadow-none [&>[data-slot=card]]:ring-0" aria-labelledby="admin-storage-title">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="admin-storage-title" className="text-2xl font-semibold tracking-tight">存储管理</h1>
          {healthy === true && <Badge variant="success">存储服务正常</Badge>}
          {healthy === false && <Badge variant="destructive">存储服务异常</Badge>}
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={refresh}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin motion-reduce:animate-none" : undefined} />
          刷新数据
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>
            {error}{" "}
            <Button variant="link" onClick={refresh}>重试</Button>
          </AlertDescription>
        </Alert>
      )}

      <StorageSpaceOverview
        quota={quota}
        config={config}
        novelDatabaseSize={novelDatabaseSize}
        loading={loading}
      />

      <StorageChannelConfig
        config={config}
        quota={quota}
        loading={loading}
        onSaved={refresh}
      />
    </section>
  )
}
