"use client"

import { Minus, Plus, RotateCcw, X } from "lucide-react"
import { Slider } from "@/components/ui/slider"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  READER_FONT_OPTIONS,
  READER_THEME_OPTIONS,
  type ReaderFont,
  type ReaderMode,
  type ReaderPageLayout,
  type ReaderSettings,
} from "@/lib/novel/reading"

type Props = {
  settings: ReaderSettings
  onChange: (patch: Partial<ReaderSettings>) => void
  onReset: () => void
  open: boolean
  onClose: () => void
}

const sliderValue = (value: number | readonly number[]) => (Array.isArray(value) ? value[0] : value)

/** Centered floating modal for theme, typography, spacing, and reading mode settings. */
export function ReaderSettingsPanel({ settings, onChange, onReset, open, onClose }: Props) {
  if (!open) return null

  return <section className="novel-reader-popover is-settings" role="dialog" aria-label="阅读设置">
    <div className="novel-reader-panel-header">
      <div className="novel-reader-panel-title">
        <h2>阅读设置</h2>
      </div>
      <div className="novel-reader-panel-actions">
        <button type="button" className="novel-reader-icon-btn" onClick={onClose} title="关闭阅读设置" aria-label="关闭阅读设置">
          <X aria-hidden="true" />
        </button>
      </div>
    </div>

    <div className="novel-reader-settings-scroll">
      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-theme">
        <h3 id="reader-setting-theme">主题</h3>
        <div className="novel-reader-theme-grid" role="radiogroup" aria-label="阅读主题">
          {READER_THEME_OPTIONS.map(option => {
            const active = settings.theme === option.id
            return <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              className="novel-reader-theme-item"
              data-active={active || undefined}
              onClick={() => onChange({ theme: option.id })}
            >
              <span
                className="novel-reader-theme-swatch"
                style={{ background: option.swatch, color: option.ink }}
                data-dark={option.dark || undefined}
              >
                文
              </span>
              <span className="novel-reader-theme-label">{option.label}</span>
            </button>
          })}
        </div>
      </section>

      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-font">
        <h3 id="reader-setting-font">字体</h3>
        <ToggleGroup
          value={[settings.font]}
          onValueChange={values => { if (values[0]) onChange({ font: values[0] as ReaderFont }) }}
          variant="pill"
          size="default"
          spacing={1}
          className="novel-reader-pill-group is-full"
          aria-labelledby="reader-setting-font"
        >
          {READER_FONT_OPTIONS.map(option => (
            <ToggleGroupItem
              key={option.id}
              value={option.id}
              className="flex-1"
              style={{ fontFamily: option.family }}
            >
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </section>

      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-fontsize">
        <div className="novel-reader-setting-row">
          <h3 id="reader-setting-fontsize">字号</h3>
          <span className="novel-reader-setting-val">{settings.fontSize} px</span>
        </div>
        <div className="novel-reader-stepper">
          <button
            type="button"
            className="novel-reader-step-btn"
            aria-label="减小字号"
            disabled={settings.fontSize <= 14}
            onClick={() => onChange({ fontSize: Math.max(14, settings.fontSize - 1) })}
          >
            <Minus aria-hidden="true" />
          </button>
          <Slider
            aria-label="字号"
            min={14}
            max={28}
            step={1}
            value={[settings.fontSize]}
            onValueChange={value => onChange({ fontSize: sliderValue(value) })}
            className="novel-reader-slider"
          />
          <button
            type="button"
            className="novel-reader-step-btn"
            aria-label="增大字号"
            disabled={settings.fontSize >= 28}
            onClick={() => onChange({ fontSize: Math.min(28, settings.fontSize + 1) })}
          >
            <Plus aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-lineheight">
        <div className="novel-reader-setting-row">
          <h3 id="reader-setting-lineheight">行距</h3>
          <span className="novel-reader-setting-val">{settings.lineHeight.toFixed(2)}</span>
        </div>
        <Slider
          aria-label="行距"
          min={1.4}
          max={2.4}
          step={0.05}
          value={[settings.lineHeight]}
          onValueChange={value => onChange({ lineHeight: Math.round(sliderValue(value) * 20) / 20 })}
          className="novel-reader-slider"
        />
      </section>

      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-width">
        <div className="novel-reader-setting-row">
          <h3 id="reader-setting-width">版心宽度</h3>
          <span className="novel-reader-setting-val">{settings.contentWidth} px</span>
        </div>
        <Slider
          aria-label="版心宽度"
          min={560}
          max={1040}
          step={20}
          value={[settings.contentWidth]}
          onValueChange={value => onChange({ contentWidth: sliderValue(value) })}
          className="novel-reader-slider"
        />
      </section>

      <section className="novel-reader-setting-group" aria-labelledby="reader-setting-mode">
        <h3 id="reader-setting-mode">阅读方式</h3>
        <ToggleGroup
          value={[settings.mode]}
          onValueChange={values => { if (values[0]) onChange({ mode: values[0] as ReaderMode }) }}
          variant="pill"
          size="default"
          spacing={1}
          className="novel-reader-pill-group is-full"
          aria-labelledby="reader-setting-mode"
        >
          <ToggleGroupItem value="paged" className="flex-1">翻页</ToggleGroupItem>
          <ToggleGroupItem value="scroll" className="flex-1">滚动</ToggleGroupItem>
        </ToggleGroup>
      </section>

      {settings.mode === "paged" && <section className="novel-reader-setting-group" aria-labelledby="reader-setting-layout">
        <h3 id="reader-setting-layout">排列</h3>
        <ToggleGroup
          value={[settings.pageLayout]}
          onValueChange={values => { if (values[0]) onChange({ pageLayout: values[0] as ReaderPageLayout }) }}
          variant="pill"
          size="default"
          spacing={1}
          className="novel-reader-pill-group is-full"
          aria-labelledby="reader-setting-layout"
        >
          {([
            ["auto", "自动"],
            ["single", "单页"],
            ["double", "双页"],
          ] as [ReaderPageLayout, string][]).map(([id, label]) => (
            <ToggleGroupItem key={id} value={id} className="flex-1">{label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </section>}
    </div>

    <div className="novel-reader-settings-footer">
      <span className="novel-reader-settings-note">仅保存在当前设备</span>
      <button type="button" className="novel-reader-reset-btn" onClick={onReset}>
        <RotateCcw aria-hidden="true" />
        <span>恢复默认</span>
      </button>
    </div>
  </section>
}
