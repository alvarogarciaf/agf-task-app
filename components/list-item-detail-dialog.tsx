"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import {
  Check,
  ChevronsUpDown,
  Circle,
  CircleCheck,
  ExternalLink,
  FileText,
  List,
  Plus,
  Tag,
  Trash2,
  X,
} from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { ICON_OPTIONS } from "@/lib/constants"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import {
  cleanCustomFields,
  getSafeHref,
  sanitizeCustomFieldValue,
} from "@/lib/list-field-utils"
import {
  DateFieldInput,
  FieldTypeIcon,
  ImageFieldInput,
  ImageThumbnail,
} from "@/components/list-field-inputs"
import type { LinkFieldPreview, ListCategory, ListField, ListItem } from "@/lib/types"

export interface ListItemSavePayload {
  description: string
  status: "Open" | "Done"
  categoryId: string | null
  details: string | null
  newCategoryName?: string | null
  existingItemId?: string
  customFields: Record<string, string | number | null> | null
}

interface ListItemDetailDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item?: ListItem | null
  initialCategory?: string | null
  categories: ListCategory[]
  fields?: ListField[]
  items?: ListItem[]
  isEdit?: boolean
  onSave: (payload: ListItemSavePayload) => void
  onDelete?: (id: string) => void
  onPreviewImage?: (url: string, title?: string) => void
}

function CategoryIcon({
  name,
  className,
}: {
  name?: string | null
  className?: string
}) {
  const IconComp = name
    ? ICON_OPTIONS.find((o) => o.name === name)?.icon || Tag
    : Tag
  return <IconComp className={className} />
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
  initialCategory = null,
  categories,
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
  const [selectedCatId, setSelectedCatId] = useState<string | null>(null)
  const [newCatName, setNewCatName] = useState("")
  const [catOpen, setCatOpen] = useState(false)
  const [catInput, setCatInput] = useState("")
  const [existingItemId, setExistingItemId] = useState<string | undefined>(undefined)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [customFields, setCustomFields] = useState<Record<string, string | number | null>>({})
  const [linkPreviews, setLinkPreviews] = useState<Record<string, LinkFieldPreview | null> | null>(
    null,
  )

  const itemId = item?.id ?? null
  const itemLinkPreviews = item?.link_previews ?? null

  useEffect(() => {
    if (!open) return

    setDesc(item?.description || "")
    setStatus(item?.status || "Open")
    setDetails(item?.details || "")
    setExistingItemId(undefined)
    setShowSuggestions(false)
    setCustomFields(item?.custom_fields ? { ...item.custom_fields } : {})
    setLinkPreviews(item?.link_previews ?? null)

    const catSource = item ? item.category_id || item.category || null : initialCategory
    if (catSource) {
      const found = categories.find((c) => c.id === catSource || c.name === catSource)
      if (found) {
        setSelectedCatId(found.id)
        setNewCatName("")
      } else {
        setSelectedCatId(null)
        setNewCatName(catSource)
      }
    } else {
      setSelectedCatId(null)
      setNewCatName("")
    }
    setCatInput("")
    setCatOpen(false)
    // Intentionally reset form only when opening or switching target item/category
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId, initialCategory])

  useEffect(() => {
    if (!open || !itemId) return
    setLinkPreviews(itemLinkPreviews)
  }, [open, itemId, itemLinkPreviews])

  const handleSave = () => {
    const trimmedDesc = desc.trim()
    if (!trimmedDesc) return

    const sanitizedMap: Record<string, string | number | null> = {}
    for (const field of fields) {
      const val = sanitizeCustomFieldValue(field.type, customFields[field.id])
      if (val !== null) {
        sanitizedMap[field.id] = val
      }
    }

    const finalCustomFields = cleanCustomFields(sanitizedMap)
    onSave({
      description: trimmedDesc,
      status,
      categoryId: selectedCatId,
      details: details.trim() || null,
      newCategoryName: newCatName.trim() || null,
      existingItemId,
      customFields: finalCustomFields,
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

  const selectedCat = useMemo(
    () =>
      categories.find((c) => c.id === selectedCatId) ||
      (newCatName
        ? { id: "temp", name: newCatName, color: undefined, icon: undefined }
        : null),
    [categories, selectedCatId, newCatName],
  )

  const closedMatches = useMemo(() => {
    if (isEdit || !desc.trim()) return []
    const lower = desc.toLowerCase()
    return items.filter(
      (i) => i.status === "Done" && i.description.toLowerCase().includes(lower),
    )
  }, [items, desc, isEdit])

  const hasCompactCustomField = useMemo(
    () => fields.some((f) => f.type === "text" || f.type === "number" || f.type === "date"),
    [fields],
  )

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

          {selectedCat && (
            <span
              className="inline-flex max-w-[200px] items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium shrink-0"
              style={{
                color: selectedCat.color || "var(--muted-foreground)",
                borderColor: selectedCat.color
                  ? `color-mix(in oklch, ${selectedCat.color} 35%, transparent)`
                  : "var(--border)",
                backgroundColor: selectedCat.color
                  ? `color-mix(in oklch, ${selectedCat.color} 10%, transparent)`
                  : "var(--background)",
              }}
            >
              <CategoryIcon name={selectedCat.icon} className="h-3 w-3 shrink-0" />
              <span className="truncate">{selectedCat.name}</span>
            </span>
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
                  const selectClosedItem = () => {
                    setDesc(closedItem.description)
                    setDetails(closedItem.details || "")
                    setCustomFields(
                      closedItem.custom_fields ? { ...closedItem.custom_fields } : {},
                    )
                    setLinkPreviews(closedItem.link_previews ?? null)
                    if (closedItem.category_id) {
                      setSelectedCatId(closedItem.category_id)
                      setNewCatName("")
                    } else if (closedItem.category) {
                      setSelectedCatId(null)
                      setNewCatName(closedItem.category)
                    } else {
                      setSelectedCatId(null)
                      setNewCatName("")
                    }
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
                      {closedItem.category && (
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          Category: {closedItem.category}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Properties Grid */}
          <div className="mt-5 grid min-w-0 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
            {/* Category Combobox */}
            <div className={cn("min-w-0", !hasCompactCustomField && "sm:col-span-2")}>
              <FieldLabel icon={<Tag className="h-3.5 w-3.5" />}>Category</FieldLabel>
              <Popover open={catOpen} onOpenChange={setCatOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    role="combobox"
                    aria-expanded={catOpen}
                    aria-controls="list-item-category-listbox"
                    className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {selectedCat ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <div
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border"
                          style={{
                            color: selectedCat.color || "var(--muted-foreground)",
                            borderColor: selectedCat.color || "var(--border)",
                            backgroundColor: selectedCat.color
                              ? `color-mix(in oklch, ${selectedCat.color} 10%, transparent)`
                              : "var(--muted)",
                          }}
                        >
                          <CategoryIcon name={selectedCat.icon} className="h-3 w-3" />
                        </div>
                        <span className="truncate">{selectedCat.name}</span>
                      </div>
                    ) : (
                      <span className="truncate text-muted-foreground">
                        Select or create category...
                      </span>
                    )}
                    <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[--radix-popover-trigger-width] p-0"
                  align="start"
                >
                  <Command>
                    <CommandInput
                      placeholder="Search or create..."
                      value={catInput}
                      onValueChange={setCatInput}
                    />
                    <CommandList id="list-item-category-listbox">
                      <CommandEmpty>
                        {catInput.trim() ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCatId(null)
                              setNewCatName(catInput.trim())
                              setCatOpen(false)
                            }}
                            className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted"
                          >
                            <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                            Create &ldquo;{catInput.trim()}&rdquo;
                          </button>
                        ) : (
                          <span className="block px-2 py-1.5 text-xs text-muted-foreground">
                            No categories yet
                          </span>
                        )}
                      </CommandEmpty>
                      <CommandGroup>
                        <CommandItem
                          value="__none__"
                          onSelect={() => {
                            setSelectedCatId(null)
                            setNewCatName("")
                            setCatOpen(false)
                          }}
                          className="flex items-center gap-2 text-muted-foreground"
                        >
                          <Circle className="h-3 w-3 opacity-40" />
                          None (No Category)
                          <Check
                            className={cn(
                              "ml-auto h-4 w-4",
                              !selectedCatId && !newCatName ? "opacity-100" : "opacity-0",
                            )}
                          />
                        </CommandItem>
                        {categories.map((c) => {
                          const CatIcon = c.icon
                            ? ICON_OPTIONS.find((o) => o.name === c.icon)?.icon || Tag
                            : Tag
                          return (
                            <CommandItem
                              key={c.id}
                              value={c.name}
                              onSelect={() => {
                                setSelectedCatId(c.id)
                                setNewCatName("")
                                setCatOpen(false)
                              }}
                              className="flex items-center gap-2"
                            >
                              <div
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border"
                                style={{
                                  color: c.color || "var(--muted-foreground)",
                                  borderColor: c.color || "var(--border)",
                                  backgroundColor: c.color
                                    ? `color-mix(in oklch, ${c.color} 10%, transparent)`
                                    : "var(--muted)",
                                }}
                              >
                                <CatIcon className="h-3 w-3" />
                              </div>
                              <span className="truncate">{c.name}</span>
                              <Check
                                className={cn(
                                  "ml-auto h-4 w-4 shrink-0",
                                  selectedCatId === c.id ? "opacity-100" : "opacity-0",
                                )}
                              />
                            </CommandItem>
                          )
                        })}
                        {catInput.trim() &&
                          !categories.some(
                            (c) =>
                              c.name.toLowerCase() === catInput.trim().toLowerCase(),
                          ) && (
                            <CommandItem
                              value={catInput.trim()}
                              onSelect={() => {
                                setSelectedCatId(null)
                                setNewCatName(catInput.trim())
                                setCatOpen(false)
                              }}
                            >
                              <Plus className="mr-2 h-4 w-4 text-muted-foreground" />
                              Create &ldquo;{catInput.trim()}&rdquo;
                            </CommandItem>
                          )}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            {/* Custom Fields */}
            {fields.map((field) => {
              const rawVal = customFields[field.id]
              const strVal = rawVal !== null && rawVal !== undefined ? String(rawVal) : ""
              const safeHref = field.type === "link" ? getSafeHref(strVal) : null
              const isWide = field.type === "link" || field.type === "image"

              return (
                <div
                  key={field.id}
                  className={cn("min-w-0", isWide && "sm:col-span-2")}
                >
                  <FieldLabel
                    icon={
                      <FieldTypeIcon
                        type={field.type}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                    }
                  >
                    {field.name}
                  </FieldLabel>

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
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium transition-colors md:px-3.5 md:py-1.5 md:text-xs whitespace-nowrap",
                canSubmit
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs"
                  : "bg-muted text-muted-foreground border border-border/40 cursor-not-allowed opacity-60",
              )}
            >
              <Check className="h-3.5 w-3.5" />
              {isEdit ? "Save changes" : "Add item"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
