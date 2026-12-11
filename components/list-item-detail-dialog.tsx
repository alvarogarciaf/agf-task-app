"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { nanoid } from "nanoid"
import {
  Check,
  Circle,
  CircleCheck,
  ExternalLink,
  FileText,
  List,
  Trash2,
  X,
} from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import {
  cleanCustomFields,
  getNextSelectOptionColor,
  getSafeHref,
  resolveSelectOptions,
  sanitizeCustomFieldValue,
} from "@/lib/list-field-utils"
import {
  DateFieldInput,
  FieldTypeIcon,
  ImageFieldInput,
  ImageThumbnail,
  SelectFieldCombobox,
} from "@/components/list-field-inputs"
import type {
  LinkFieldPreview,
  ListField,
  ListFieldValue,
  ListItem,
  ListSelectOption,
} from "@/lib/types"

export interface ListItemSavePayload {
  description: string
  status: "Open" | "Done"
  details: string | null
  existingItemId?: string
  customFields: Record<string, ListFieldValue> | null
  updatedFieldOptions?: Record<string, ListSelectOption[]>
}

interface ListItemDetailDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item?: ListItem | null
  initialFieldValues?: Record<string, ListFieldValue> | null
  fields?: ListField[]
  items?: ListItem[]
  isEdit?: boolean
  onSave: (payload: ListItemSavePayload) => void
  onDelete?: (id: string) => void
  onPreviewImage?: (url: string, title?: string) => void
}

function FieldLabel({
  icon,
  children,
}: {
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <label className="mb-1.5 flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-muted-foreground">
      {icon}
      <span className="truncate">{children}</span>
    </label>
  )
}

export function ListItemDetailDialog({
  open,
  onOpenChange,
  item = null,
  initialFieldValues = null,
  fields = [],
  items = [],
  isEdit = false,
  onSave,
  onDelete,
  onPreviewImage,
}: ListItemDetailDialogProps) {
  const isMobile = useIsMobile()
  const titleRef = useRef<HTMLTextAreaElement>(null)

  const [desc, setDesc] = useState("")
  const [status, setStatus] = useState<"Open" | "Done">("Open")
  const [details, setDetails] = useState("")
  const [existingItemId, setExistingItemId] = useState<string | undefined>(undefined)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [customFields, setCustomFields] = useState<Record<string, ListFieldValue>>({})
  const [draftOptionsByField, setDraftOptionsByField] = useState<
    Record<string, ListSelectOption[]>
  >({})
  const [linkPreviews, setLinkPreviews] = useState<Record<string, LinkFieldPreview | null> | null>(
    null,
  )

  const itemId = item?.id ?? null
  const itemLinkPreviews = item?.link_previews ?? null
  const initialFieldValuesKey = JSON.stringify(initialFieldValues ?? null)

  useEffect(() => {
    if (!open) return

    setDesc(item?.description || "")
    setStatus(item?.status || "Open")
    setDetails(item?.details || "")
    setExistingItemId(undefined)
    setShowSuggestions(false)
    setCustomFields(
      item?.custom_fields
        ? { ...item.custom_fields }
        : initialFieldValues
          ? { ...initialFieldValues }
          : {},
    )
    setDraftOptionsByField({})
    setLinkPreviews(item?.link_previews ?? null)
    // Intentionally reset form only when opening or switching target item/initial values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId, initialFieldValuesKey])

  useEffect(() => {
    if (!open || !itemId) return
    setLinkPreviews(itemLinkPreviews)
  }, [open, itemId, itemLinkPreviews])

  const getFieldOptions = (field: ListField): ListSelectOption[] => {
    return draftOptionsByField[field.id] ?? field.options ?? []
  }

  const handleCreateOption = (field: ListField, rawName: string): ListSelectOption | null => {
    const trimmed = rawName.trim()
    if (!trimmed) return null
    const current = getFieldOptions(field)
    const existing = current.find(
      (o) => o.name.toLowerCase() === trimmed.toLowerCase(),
    )
    if (existing) return existing
    const created: ListSelectOption = {
      id: nanoid(),
      name: trimmed,
      color: getNextSelectOptionColor(current.length),
      icon: "Tag",
    }
    setDraftOptionsByField((prev) => ({
      ...prev,
      [field.id]: [...(prev[field.id] ?? field.options ?? []), created],
    }))
    return created
  }

  const handleSave = () => {
    const trimmedDesc = desc.trim()
    if (!trimmedDesc) return

    const sanitizedMap: Record<string, ListFieldValue> = {}
    for (const field of fields) {
      const val = sanitizeCustomFieldValue(field, customFields[field.id])
      if (val !== null) {
        sanitizedMap[field.id] = val
      }
    }

    const finalCustomFields = cleanCustomFields(sanitizedMap)
    const hasUpdatedOptions = Object.keys(draftOptionsByField).length > 0

    onSave({
      description: trimmedDesc,
      status,
      details: details.trim() || null,
      existingItemId,
      customFields: finalCustomFields,
      updatedFieldOptions: hasUpdatedOptions ? draftOptionsByField : undefined,
    })
    onOpenChange(false)
  }

  const handleDelete = () => {
    if (!isEdit || !item || !onDelete) return
    if (window.confirm("Are you sure you want to delete this item?")) {
      onDelete(item.id)
      onOpenChange(false)
    }
  }

  const closedMatches = useMemo(() => {
    if (isEdit || !desc.trim()) return []
    const lower = desc.toLowerCase()
    return items.filter(
      (i) => i.status === "Done" && i.description.toLowerCase().includes(lower),
    )
  }, [items, desc, isEdit])

  const createdLabel = useMemo(() => {
    if (!isEdit || !item?.date_created) return null
    const d = new Date(item.date_created)
    if (Number.isNaN(d.getTime())) return null
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }, [isEdit, item])

  const isDone = status === "Done"
  const canSubmit = desc.trim().length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        overlayClassName={isMobile ? "hidden" : ""}
        onOpenAutoFocus={(e) => {
          if (!isEdit) {
            e.preventDefault()
            setTimeout(() => {
              if (titleRef.current) {
                titleRef.current.focus()
                const len = titleRef.current.value.length
                titleRef.current.setSelectionRange(len, len)
              }
            }, 40)
          }
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canSubmit) {
            e.preventDefault()
            handleSave()
          }
        }}
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          isMobile
            ? "fixed inset-0 z-50 h-[100dvh] w-full max-w-none sm:max-w-none translate-x-0 translate-y-0 rounded-none border-none duration-200 shadow-none"
            : "max-h-[88vh] w-[calc(100%-2rem)] max-w-[calc(100%-2rem)] sm:max-w-[min(42rem,calc(100%-2rem))] sm:rounded-lg",
        )}
      >
        <DialogTitle className="sr-only">
          {desc.trim() || (isEdit ? "List item details" : "Add list item")}
        </DialogTitle>

        {/* Header Bar (matching TaskDetailDialog) */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 border-b border-border bg-card px-4 md:px-5 py-3 shrink-0">
          {isEdit ? (
            <button
              type="button"
              onClick={() => setStatus((prev) => (prev === "Done" ? "Open" : "Done"))}
              className={cn(
                "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors shrink-0 md:px-2.5 md:py-1 md:text-xs whitespace-nowrap",
                isDone
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {isDone ? (
                <CircleCheck className="h-3.5 w-3.5" />
              ) : (
                <Circle className="h-3.5 w-3.5" />
              )}
              {isDone ? "Mark as undone" : "Mark as done"}
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary shrink-0">
              <List className="h-3.5 w-3.5" />
              New item
            </div>
          )}

          <div className="ml-auto flex items-center gap-1 shrink-0">
            {isEdit && onDelete && item && (
              <button
                type="button"
                onClick={handleDelete}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive active:scale-95"
                aria-label="Delete item"
                title="Delete item"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Close"
              title="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 md:px-5 md:py-5">
          {createdLabel && (
            <div className="mb-2 flex items-center justify-between text-xs font-mono text-muted-foreground">
              <span>Created {createdLabel}</span>
            </div>
          )}

          {/* Title input (matching ObjectEditFields) */}
          <div className="relative min-w-0">
            <textarea
              ref={titleRef}
              value={desc}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[\r\n]/g, "")
                setDesc(cleaned)
                setExistingItemId(undefined)
                setShowSuggestions(true)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  handleSave()
                }
              }}
              placeholder="Item name..."
              rows={1}
              className={cn(
                "w-full resize-none bg-transparent px-0 py-1 text-xl font-bold leading-snug tracking-tight outline-none placeholder:text-muted-foreground/50",
                isDone ? "text-muted-foreground line-through" : "text-foreground",
              )}
              style={{
                border: "none",
                boxShadow: "none",
                fieldSizing: "content",
              } as React.CSSProperties}
            />

            {showSuggestions && closedMatches.length > 0 && (
              <div className="absolute top-full left-0 z-50 mt-1 max-h-48 w-full overflow-y-auto overflow-x-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md outline-none animate-in fade-in-0 zoom-in-95">
                {closedMatches.map((closedItem) => {
                  const firstSelectSummary = (() => {
                    for (const f of fields) {
                      if (f.type !== "select") continue
                      const opts = resolveSelectOptions(f, closedItem.custom_fields?.[f.id])
                      if (opts.length > 0) {
                        return `${f.name}: ${opts.map((o) => o.name).join(", ")}`
                      }
                    }
                    return null
                  })()

                  const selectClosedItem = () => {
                    setDesc(closedItem.description)
                    setDetails(closedItem.details || "")
                    setCustomFields(
                      closedItem.custom_fields ? { ...closedItem.custom_fields } : {},
                    )
                    setLinkPreviews(closedItem.link_previews ?? null)
                    setExistingItemId(closedItem.id)
                    setShowSuggestions(false)
                  }
                  return (
                    <button
                      key={closedItem.id}
                      type="button"
                      className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer"
                      onPointerDown={(e) => {
                        if (e.pointerType !== "touch" && e.button === 0) {
                          e.preventDefault()
                          selectClosedItem()
                        }
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault()
                      }}
                      onClick={selectClosedItem}
                    >
                      <span className="block truncate font-medium">
                        {closedItem.description}
                      </span>
                      {firstSelectSummary && (
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {firstSelectSummary}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Custom Fields Grid */}
          {fields.length > 0 && (
            <div className="mt-5 grid min-w-0 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              {fields.map((field) => {
                const rawVal = customFields[field.id]
                const strVal =
                  rawVal !== null && rawVal !== undefined && !Array.isArray(rawVal)
                    ? String(rawVal)
                    : ""
                const safeHref = field.type === "link" ? getSafeHref(strVal) : null
                const isWide =
                  field.type === "link" ||
                  field.type === "image" ||
                  (field.type === "select" && Boolean(field.multiple)) ||
                  fields.length === 1

                return (
                  <div
                    key={field.id}
                    className={cn("min-w-0", isWide && "sm:col-span-2")}
                  >
                    <FieldLabel
                      icon={
                        <FieldTypeIcon
                          type={field.type}
                          multiple={field.multiple}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                      }
                    >
                      {field.name}
                    </FieldLabel>

                    {field.type === "select" && (
                      <SelectFieldCombobox
                        field={field}
                        optionsOverride={getFieldOptions(field)}
                        value={rawVal ?? null}
                        onChange={(nextVal) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [field.id]: nextVal,
                          }))
                        }
                        onCreateOption={(name) => handleCreateOption(field, name)}
                      />
                    )}

                    {field.type === "text" && (
                      <input
                        type="text"
                        value={strVal}
                        onChange={(e) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [field.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault()
                            handleSave()
                          }
                        }}
                        placeholder={`Enter ${field.name}...`}
                        className="flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      />
                    )}

                    {field.type === "number" && (
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={strVal}
                        onChange={(e) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [field.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault()
                            handleSave()
                          }
                        }}
                        placeholder="0"
                        className="flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 font-mono text-sm tabular-nums shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      />
                    )}

                    {field.type === "date" && (
                      <DateFieldInput
                        value={strVal || null}
                        onChange={(nextDate) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [field.id]: nextDate,
                          }))
                        }
                      />
                    )}

                    {field.type === "link" &&
                      (() => {
                        const savedPreview = linkPreviews?.[field.id]
                        const previewMatches =
                          !!savedPreview &&
                          !!safeHref &&
                          getSafeHref(savedPreview.url) === safeHref &&
                          !!(savedPreview.title || savedPreview.imageUrl)

                        return (
                          <div className="flex min-w-0 w-full flex-col gap-2">
                            <div className="flex min-w-0 w-full items-center gap-1.5">
                              <input
                                type="url"
                                value={strVal}
                                onChange={(e) =>
                                  setCustomFields((prev) => ({
                                    ...prev,
                                    [field.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault()
                                    handleSave()
                                  }
                                }}
                                placeholder="https://example.com"
                                className="flex h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              />
                              {safeHref && (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                  title="Open link in new tab"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">Open</span>
                                </a>
                              )}
                            </div>

                            {previewMatches && savedPreview && safeHref && (
                              <div className="flex min-w-0 w-full items-center gap-3 overflow-hidden rounded-lg border border-border/70 bg-muted/25 p-2">
                                {savedPreview.imageUrl && (
                                  <ImageThumbnail
                                    src={savedPreview.imageUrl}
                                    alt={savedPreview.title || field.name}
                                    onClick={() =>
                                      onPreviewImage?.(
                                        savedPreview.imageUrl!,
                                        savedPreview.title || field.name,
                                      )
                                    }
                                    className="h-11 w-14 shrink-0 cursor-zoom-in rounded-md"
                                  />
                                )}
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="group/linkcard flex min-w-0 flex-1 items-center gap-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    {savedPreview.title && (
                                      <p className="truncate text-xs font-semibold text-foreground group-hover/linkcard:text-primary transition-colors">
                                        {savedPreview.title}
                                      </p>
                                    )}
                                    {savedPreview.domain && (
                                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                        {savedPreview.domain}
                                      </p>
                                    )}
                                  </div>
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover/linkcard:opacity-100" />
                                </a>
                              </div>
                            )}
                          </div>
                        )
                      })()}

                    {field.type === "image" && (
                      <ImageFieldInput
                        value={strVal || null}
                        onPreview={(url) =>
                          onPreviewImage?.(
                            url,
                            `${desc.trim() || "Item"} (${field.name})`,
                          )
                        }
                        onChange={(nextUrl) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [field.id]: nextUrl,
                          }))
                        }
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Description / Notes section at bottom (matching TaskDetailDialog layout) */}
          <div className="mt-5 border-t border-border/60 pt-4">
            <FieldLabel icon={<FileText className="h-3.5 w-3.5" />}>
              Description
            </FieldLabel>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Add notes or more details..."
              className="flex min-h-[96px] w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2.5 text-sm leading-relaxed text-foreground shadow-xs transition-colors placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>
        </div>

        {/* Footer Bar (matching TaskDetailDialog) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/40 px-4 md:px-5 py-3 shrink-0">
          <div>
            {isEdit && onDelete && item && (
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/20 md:px-2.5 md:py-1.5 md:text-xs whitespace-nowrap"
                title="Delete item"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            )}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-md border border-border bg-background px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground md:px-3 md:py-1.5 md:text-xs whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40 md:px-3.5 md:py-1.5 md:text-xs whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              {isEdit ? "Save" : "Add item"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
