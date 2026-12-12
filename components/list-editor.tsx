"use client"

import React, { useState, useRef, useCallback, useEffect, useMemo } from "react"
import { nanoid } from "nanoid"
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
  useSortable,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import {
  ArrowUpRight,
  GripVertical,
  Plus,
  MoreVertical,
  Trash2,
  RotateCcw,
  Columns3,
  Check,
  Tag,
  List,
  LayoutGrid,
  Table2,
  SlidersHorizontal,
  Link2,
  ExternalLink,
  Calendar,
  ChevronDown,
  Circle,
} from "lucide-react"
import { toast } from "sonner"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useDatabase } from "@/components/db-provider"
import { useIsMobile } from "@/hooks/use-mobile"
import { useDynamicTableColumns, type DynamicColumnSpec } from "@/hooks/use-table-columns"
import { cn } from "@/lib/utils"
import { fetchLinkPreviewMetadata } from "@/lib/link-preview-client"
import {
  DEFAULT_LIST_SORT,
  MIGRATED_CATEGORY_FIELD_ID,
  cleanCustomFields,
  cleanLinkPreviews,
  compareListItems,
  convertSelectFieldValues,
  formatDateValue,
  formatLinkLabel,
  formatNumberValue,
  getCustomFieldId,
  getMatchingLinkPreview,
  getNextSelectOptionColor,
  getSafeHref,
  getSelectedOptionIds,
  isCustomColumnKey,
  isDefaultListSort,
  isSingleSelectField,
  makeCustomColumnKey,
  migrateLegacyListData,
  normalizeListSort,
  reconcileItemLinkPreviews,
  removeSelectOptionFromItems,
  resolveSelectOptions,
  sanitizeCustomFieldValue,
} from "@/lib/list-field-utils"
import {
  AddFieldDialog,
  FieldsManagerModal,
  ImageLightboxDialog,
  ImageThumbnail,
  SelectOptionBadge,
  SelectOptionIcon,
} from "@/components/list-field-inputs"
import {
  FieldVisibilityPicker,
  type VisibilityFieldOption,
} from "@/components/list-field-visibility"
import { ListSortPicker } from "@/components/list-sort-picker"
import {
  ListItemDetailDialog,
  type ListItemSavePayload,
} from "@/components/list-item-detail-dialog"
import { ListCardsView } from "@/components/list-cards-view"
import { ListTableView } from "@/components/list-table-view"
import type {
  ListCategory,
  ListField,
  ListFieldValue,
  ListItem,
  ListSelectOption,
  ListSortConfig,
} from "@/lib/types"

const MAX_ITEMS = 200

type BuiltInListFieldKey = "status" | "details" | "date_created"

const BUILTIN_LIST_FIELDS: {
  key: BuiltInListFieldKey
  label: string
  defaultVisible: boolean
}[] = [
  { key: "status", label: "Status checkbox", defaultVisible: true },
  { key: "details", label: "Description", defaultVisible: true },
  { key: "date_created", label: "Created", defaultVisible: false },
]

const BUILTIN_LIST_LABEL_MAP: Record<BuiltInListFieldKey, string> = {
  status: "Status checkbox",
  details: "Description",
  date_created: "Created",
}

// ─── SortableListRow ────────────────────────────────────────────────────────

function SortableListRow({
  item,
  fields = [],
  visibility,
  hiddenFieldId,
  canDrag = true,
  onToggleStatus,
  onDelete,
  onEdit,
  onPreviewImage,
}: {
  item: ListItem
  fields?: ListField[]
  visibility?: Record<string, boolean>
  hiddenFieldId?: string | null
  canDrag?: boolean
  onToggleStatus: (id: string) => void
  onDelete: (id: string) => void
  onEdit: () => void
  onPreviewImage?: (url: string, title?: string) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id, disabled: !canDrag })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : undefined,
    position: "relative" as const,
    zIndex: isDragging ? 1 : 0,
  }

  const [menuOpen, setMenuOpen] = useState(false)
  const isDone = item.status === "Done"

  const showStatus = visibility ? visibility["status"] !== false : true
  const showDetails = visibility ? visibility["details"] !== false : true
  const showCreated = visibility ? !!visibility["date_created"] : false

  const createdFormatted = useMemo(() => {
    if (!showCreated || !item.date_created) return ""
    const dt = new Date(item.date_created)
    if (Number.isNaN(dt.getTime())) return ""
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" })
  }, [showCreated, item.date_created])

  const populatedMetaFields = useMemo(() => {
    if (!fields.length || !item.custom_fields) return []
    const entries: (
      | { kind: "select"; field: ListField; options: ListSelectOption[] }
      | { kind: "scalar"; field: ListField; value: string | number }
    )[] = []

    for (const field of fields) {
      if (field.type === "image") continue
      if (hiddenFieldId && field.id === hiddenFieldId) continue
      if (visibility && visibility[makeCustomColumnKey(field.id)] === false) continue
      if (field.type === "select") {
        const opts = resolveSelectOptions(field, item.custom_fields[field.id])
        if (opts.length > 0) {
          entries.push({ kind: "select", field, options: opts })
        }
        continue
      }
      const val = sanitizeCustomFieldValue(field, item.custom_fields[field.id])
      if (val !== null && !Array.isArray(val)) {
        entries.push({ kind: "scalar", field, value: val })
      }
    }
    return entries
  }, [fields, item.custom_fields, hiddenFieldId, visibility])

  const populatedImageFields = useMemo(() => {
    if (!fields.length || !item.custom_fields) return []
    const entries: { field: ListField; value: string }[] = []
    for (const field of fields) {
      if (field.type !== "image") continue
      if (visibility && visibility[makeCustomColumnKey(field.id)] === false) continue
      const val = sanitizeCustomFieldValue("image", item.custom_fields[field.id])
      if (typeof val === "string") entries.push({ field, value: val })
    }
    return entries
  }, [fields, item.custom_fields, visibility])

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onEdit}
      className={cn(
        "group flex cursor-pointer items-start gap-2 rounded-lg border bg-card p-2 transition-colors hover:border-primary/40",
        isDone ? "border-muted/50 bg-muted/20" : "border-border shadow-sm",
        menuOpen && "border-primary/50 shadow-md",
      )}
    >
      <div
        {...(canDrag ? attributes : {})}
        {...(canDrag ? listeners : {})}
        onClick={(e) => e.stopPropagation()}
        title={canDrag ? "Drag to reorder" : "Clear sort to reorder"}
        className={cn(
          "mt-0.5 flex items-center justify-center text-muted-foreground transition-opacity",
          canDrag
            ? "cursor-grab opacity-30 hover:opacity-100 active:cursor-grabbing"
            : "cursor-default opacity-15",
        )}
      >
        <GripVertical className="h-4 w-4" />
      </div>

      {showStatus && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleStatus(item.id)
          }}
          className={cn(
            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
            isDone
              ? "border-primary bg-primary text-primary-foreground"
              : "border-muted-foreground text-transparent hover:border-primary",
          )}
        >
          {isDone && <Check className="h-3 w-3" />}
        </button>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "truncate text-sm font-medium leading-tight transition-colors group-hover:text-primary",
            isDone ? "text-muted-foreground line-through" : "text-foreground",
          )}
        >
          {item.description}
        </span>
        {showDetails && item.details && (
          <span
            className={cn(
              "mt-0.5 truncate text-xs text-muted-foreground",
              isDone && "opacity-60",
            )}
          >
            {item.details}
          </span>
        )}
        {(populatedMetaFields.length > 0 || createdFormatted) && (
          <div
            className={cn(
              "mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5",
              isDone && "opacity-65",
            )}
          >
            {createdFormatted && (
              <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                <Calendar className="h-3 w-3 shrink-0" />
                {createdFormatted}
              </span>
            )}
            {populatedMetaFields.map((entry) => {
              if (entry.kind === "select") {
                return (
                  <span
                    key={entry.field.id}
                    className="inline-flex flex-wrap items-center gap-1 text-xs"
                  >
                    <span className="font-medium text-muted-foreground">
                      {entry.field.name}:
                    </span>
                    {entry.options.map((opt) => (
                      <SelectOptionBadge key={opt.id} option={opt} size="xs" />
                    ))}
                  </span>
                )
              }

              const { field, value } = entry

              if (field.type === "number") {
                return (
                  <span
                    key={field.id}
                    className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-foreground/85"
                  >
                    <span className="font-sans text-muted-foreground">{field.name}:</span>
                    {formatNumberValue(value)}
                  </span>
                )
              }

              if (field.type === "date") {
                const formatted = formatDateValue(value)
                if (!formatted) return null
                return (
                  <span
                    key={field.id}
                    className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/85"
                    title={`${field.name}: ${formatDateValue(value, true)}`}
                  >
                    <Calendar className="h-3 w-3 shrink-0 text-muted-foreground" />
                    <span className="font-sans text-muted-foreground">{field.name}:</span>
                    {formatted}
                  </span>
                )
              }

              if (field.type === "link") {
                const strVal = String(value)
                const safeHref = getSafeHref(strVal)
                if (safeHref) {
                  const preview = getMatchingLinkPreview(item, field.id)
                  const displayLabel = preview?.title || formatLinkLabel(strVal)
                  return (
                    <a
                      key={field.id}
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex max-w-[240px] items-center gap-1 text-xs font-medium text-primary hover:underline"
                      title={
                        preview?.title
                          ? `${field.name}: ${preview.title} (${safeHref})`
                          : `${field.name}: ${safeHref}`
                      }
                    >
                      <Link2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        {field.name}: {displayLabel}
                      </span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
                    </a>
                  )
                }
              }

              return (
                <span
                  key={field.id}
                  className="inline-flex max-w-[220px] items-center gap-1 text-xs text-muted-foreground"
                  title={`${field.name}: ${String(value)}`}
                >
                  <span className="font-medium text-foreground/75 shrink-0">{field.name}:</span>
                  <span className="truncate">{String(value)}</span>
                </span>
              )
            })}
          </div>
        )}
      </div>

      {populatedImageFields.length > 0 && (
        <div className="flex items-center gap-1.5 shrink-0">
          {populatedImageFields.map(({ field, value }) => (
            <ImageThumbnail
              key={field.id}
              src={value}
              alt={`${item.description} - ${field.name}`}
              onClick={(e) => {
                e.stopPropagation()
                onPreviewImage?.(value, `${item.description} (${field.name})`)
              }}
              className="h-9 w-9 shrink-0 cursor-zoom-in transition-transform hover:scale-105"
            />
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onEdit()
        }}
        className="hidden md:group-hover:inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/5 hover:bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary transition-colors shrink-0 cursor-pointer"
        title="Open item"
      >
        <ArrowUpRight className="h-3.5 w-3.5" />
        <span>Open</span>
      </button>

      <div onClick={(e) => e.stopPropagation()}>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
                menuOpen && "bg-muted text-foreground",
              )}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onClick={onEdit}>
              <ArrowUpRight className="mr-2 h-4 w-4 text-muted-foreground" />
              Open
            </DropdownMenuItem>
            {isDone ? (
              <DropdownMenuItem onClick={() => onToggleStatus(item.id)}>
                <RotateCcw className="mr-2 h-4 w-4 text-muted-foreground" />
                Reopen
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => onToggleStatus(item.id)}>
                <Check className="mr-2 h-4 w-4 text-muted-foreground" />
                Done
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onDelete(item.id)} className="text-destructive focus:bg-destructive/10">
              <Trash2 className="mr-2 h-4 w-4 text-destructive" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

// ─── ListEditor (main export) ────────────────────────────────────────────────

export type ListViewMode = "list" | "cards" | "table"

type StatusFilter = "all" | "open" | "done"

export function ListEditor({
  listId,
  items: rawItems,
  onChange,
  categories: legacyCategories = [],
  fields: rawFields = [],
  onFieldsChange = () => {},
  sort: persistedSort = null,
  onSortChange,
  onBatchChange,
  onBackgroundItemsUpdate,
  onViewModeChange,
}: {
  listId?: string
  items: ListItem[]
  onChange: (items: ListItem[]) => void
  /** @deprecated Legacy categories passed only for seamless read-time migration */
  categories?: ListCategory[]
  fields?: ListField[]
  onFieldsChange?: (fields: ListField[]) => void
  sort?: ListSortConfig | null
  onSortChange?: (sort: ListSortConfig | null) => void
  onBatchChange?: (patch: {
    list_items?: ListItem[]
    list_categories?: ListCategory[] | null
    list_fields?: ListField[]
    list_sort?: ListSortConfig | null
  }) => void
  onBackgroundItemsUpdate?: (updater: (prevItems: ListItem[]) => ListItem[]) => void
  onViewModeChange?: (mode: ListViewMode) => void
}) {
  const db = useDatabase()
  const isMobile = useIsMobile()

  // Normalize any unmigrated legacy list_categories (e.g. pulled onto a fresh device)
  const normalizedData = useMemo(
    () =>
      migrateLegacyListData({
        list_fields: rawFields,
        list_items: rawItems,
        list_categories: legacyCategories,
      }),
    [rawFields, rawItems, legacyCategories],
  )

  const fields = normalizedData.list_fields
  const items = normalizedData.list_items
  const hadLegacyCategories = normalizedData.changed

  const sortedFields = useMemo(
    () => [...fields].sort((a, b) => a.order - b.order),
    [fields],
  )

  const singleSelectFields = useMemo(
    () => sortedFields.filter(isSingleSelectField),
    [sortedFields],
  )

  const [filter, setFilter] = useState<StatusFilter>("open")
  const [groupByFieldId, setGroupByFieldId] = useState<string | null>(() => {
    if (typeof window !== "undefined" && listId) {
      const stored = localStorage.getItem(`list_group_by_${listId}`)
      if (stored !== null) return stored || null
      // Backward compatibility with legacy boolean grouping toggle
      const legacyGrouped = localStorage.getItem(`list_grouped_${listId}`)
      if (legacyGrouped === "true") {
        return MIGRATED_CATEGORY_FIELD_ID
      }
    }
    return null
  })

  const [localSort, setLocalSort] = useState<ListSortConfig | null>(() => {
    if (onSortChange || typeof window === "undefined" || !listId) return null
    try {
      const raw = localStorage.getItem(`list_sort_${listId}`)
      if (raw) return normalizeListSort(JSON.parse(raw))
    } catch {
      // ignore corrupted local storage
    }
    return null
  })

  useEffect(() => {
    if (onSortChange || !listId) return
    try {
      if (localSort) {
        localStorage.setItem(`list_sort_${listId}`, JSON.stringify(localSort))
      } else {
        localStorage.removeItem(`list_sort_${listId}`)
      }
    } catch {
      // ignore storage errors
    }
  }, [localSort, listId, onSortChange])

  const effectiveSort: ListSortConfig = useMemo(
    () => normalizeListSort(onSortChange ? persistedSort : localSort, fields) ?? DEFAULT_LIST_SORT,
    [onSortChange, persistedSort, localSort, fields],
  )

  const canDragItems = isDefaultListSort(effectiveSort)

  const [viewMode, setViewMode] = useState<ListViewMode>(() => {
    if (typeof window !== "undefined" && listId) {
      const stored = localStorage.getItem(`list_view_mode_${listId}`)
      if (stored === "table" || stored === "cards" || stored === "list") return stored
    }
    return "list"
  })

  const effectiveViewMode: ListViewMode = isMobile && viewMode === "table" ? "list" : viewMode

  const activeGroupByField = useMemo(() => {
    if (!groupByFieldId) return null
    return singleSelectFields.find((f) => f.id === groupByFieldId) ?? null
  }, [groupByFieldId, singleSelectFields])

  // Clear persisted group-by if the target field was deleted or switched to multi-select
  useEffect(() => {
    if (groupByFieldId && !activeGroupByField) {
      setGroupByFieldId(null)
    }
  }, [groupByFieldId, activeGroupByField])

  useEffect(() => {
    if (listId) {
      localStorage.setItem(`list_group_by_${listId}`, activeGroupByField?.id ?? "")
    }
  }, [activeGroupByField, listId])

  useEffect(() => {
    if (listId) {
      localStorage.setItem(`list_view_mode_${listId}`, viewMode)
    }
  }, [viewMode, listId])

  useEffect(() => {
    onViewModeChange?.(effectiveViewMode)
  }, [effectiveViewMode, onViewModeChange])

  const [showFieldsModal, setShowFieldsModal] = useState(false)
  const [showAddFieldModal, setShowAddFieldModal] = useState(false)
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title?: string } | null>(null)

  // Independent per-view field visibility for List view
  const listFieldSpecs: DynamicColumnSpec[] = useMemo(
    () => [
      ...BUILTIN_LIST_FIELDS.map((f) => ({
        key: f.key,
        defaultVisible: f.defaultVisible,
      })),
      ...sortedFields.map((f) => ({
        key: makeCustomColumnKey(f.id),
        defaultVisible: true,
      })),
    ],
    [sortedFields],
  )

  const listFieldsStorageKey = listId ? `velocity:list-view:${listId}:fields` : undefined
  const {
    order: listFieldOrder,
    visibility: listFieldVisibility,
    toggle: toggleListFieldVisibility,
    setAllVisible: setAllListFieldsVisible,
    reset: resetListFieldVisibility,
  } = useDynamicTableColumns(listFieldsStorageKey, listFieldSpecs, {
    allowNoneVisible: true,
  })

  const listVisibilityOptions: VisibilityFieldOption[] = useMemo(() => {
    const fieldMap = new Map<string, ListField>()
    for (const f of sortedFields) fieldMap.set(f.id, f)
    const defaultMap = new Map<string, boolean>()
    for (const spec of listFieldSpecs) defaultMap.set(spec.key, spec.defaultVisible)
    const validKeys = new Set(listFieldSpecs.map((s) => s.key))

    return listFieldOrder
      .filter((k) => validKeys.has(k))
      .map((key) => {
        const customField = isCustomColumnKey(key)
          ? fieldMap.get(getCustomFieldId(key))
          : undefined
        return {
          key,
          label: customField
            ? customField.name
            : (BUILTIN_LIST_LABEL_MAP[key as BuiltInListFieldKey] ?? key),
          defaultVisible: defaultMap.get(key) ?? true,
          customField,
        }
      })
  }, [listFieldOrder, listFieldSpecs, sortedFields])

  // States for Item Modal
  const [addingInitialValues, setAddingInitialValues] = useState<
    Record<string, ListFieldValue> | null | undefined
  >(undefined)
  const [editingItem, setEditingItem] = useState<ListItem | null>(null)

  const commitBatch = useCallback(
    (patch: {
      list_items?: ListItem[]
      list_categories?: ListCategory[] | null
      list_fields?: ListField[]
      list_sort?: ListSortConfig | null
    }) => {
      const finalPatch: {
        list_items?: ListItem[]
        list_categories?: ListCategory[] | null
        list_fields?: ListField[]
        list_sort?: ListSortConfig | null
      } = { ...patch }

      // If this list still had legacy categories in DB, flush the migrated structure cleanly
      if (hadLegacyCategories) {
        if (finalPatch.list_fields === undefined) finalPatch.list_fields = fields
        if (finalPatch.list_items === undefined) finalPatch.list_items = items
        finalPatch.list_categories = null
      }

      if (onBatchChange) {
        onBatchChange(finalPatch)
        return
      }
      if (finalPatch.list_fields !== undefined) onFieldsChange(finalPatch.list_fields)
      if (finalPatch.list_items !== undefined) onChange(finalPatch.list_items)
      if (finalPatch.list_sort !== undefined) onSortChange?.(finalPatch.list_sort)
    },
    [hadLegacyCategories, fields, items, onBatchChange, onFieldsChange, onChange, onSortChange],
  )

  const handleSortChange = useCallback(
    (next: ListSortConfig) => {
      const normalized = normalizeListSort(next, fields)
      if (onSortChange) {
        if (hadLegacyCategories) {
          commitBatch({ list_sort: normalized })
        } else {
          onSortChange(normalized)
        }
      } else {
        setLocalSort(normalized)
      }
    },
    [fields, onSortChange, hadLegacyCategories, commitBatch],
  )

  const commitItems = useCallback(
    (nextItems: ListItem[]) => {
      if (hadLegacyCategories) {
        commitBatch({ list_items: nextItems })
      } else {
        onChange(nextItems)
      }
    },
    [hadLegacyCategories, commitBatch, onChange],
  )

  const commitFields = useCallback(
    (nextFields: ListField[]) => {
      if (hadLegacyCategories) {
        commitBatch({ list_fields: nextFields })
      } else {
        onFieldsChange(nextFields)
      }
    },
    [hadLegacyCategories, commitBatch, onFieldsChange],
  )

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleReorderItems = useCallback(
    (activeId: string, overId: string, targetGroupOptionId?: string | null) => {
      const oldIndex = items.findIndex((i) => i.id === activeId)
      const newIndex = items.findIndex((i) => i.id === overId)
      if (oldIndex === -1 || newIndex === -1) return

      let reordered = arrayMove(items, oldIndex, newIndex)

      if (activeGroupByField && targetGroupOptionId !== undefined) {
        const fieldId = activeGroupByField.id
        reordered = reordered.map((item) => {
          if (item.id !== activeId) return item
          const nextMap: Record<string, ListFieldValue> = {
            ...(item.custom_fields || {}),
          }
          if (targetGroupOptionId) {
            nextMap[fieldId] = targetGroupOptionId
          } else {
            delete nextMap[fieldId]
          }
          return {
            ...item,
            custom_fields: cleanCustomFields(nextMap),
          }
        })
      }

      commitItems(reordered.map((item, idx) => ({ ...item, order: idx })))
    },
    [items, activeGroupByField, commitItems],
  )

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      if (!canDragItems) return
      const { active, over } = event
      if (!over || active.id === over.id) return
      const activeId = String(active.id)
      const overId = String(over.id)
      let targetGroupOptionId: string | null | undefined = undefined
      if (activeGroupByField) {
        const targetItem = items.find((i) => i.id === overId)
        if (targetItem) {
          const opt = resolveSelectOptions(
            activeGroupByField,
            targetItem.custom_fields?.[activeGroupByField.id],
          )[0]
          targetGroupOptionId = opt ? opt.id : null
        }
      }
      handleReorderItems(activeId, overId, targetGroupOptionId)
    },
    [canDragItems, items, activeGroupByField, handleReorderItems],
  )

  const handleToggleStatus = useCallback(
    (id: string) => {
      commitItems(
        items.map((item) =>
          item.id === id ? { ...item, status: item.status === "Done" ? "Open" : "Done" } : item,
        ),
      )
    },
    [items, commitItems],
  )

  const handleDelete = useCallback(
    (id: string) => {
      commitItems(items.filter((item) => item.id !== id))
    },
    [items, commitItems],
  )

  const handleUpdateItem = useCallback(
    (id: string, patch: Partial<ListItem>) => {
      commitItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
    },
    [items, commitItems],
  )

  const handleUpdateItemCustomField = useCallback(
    (itemId: string, fieldId: string, value: ListFieldValue) => {
      const field = fields.find((f) => f.id === fieldId)
      const sanitized = field ? sanitizeCustomFieldValue(field, value) : value
      commitItems(
        items.map((item) => {
          if (item.id !== itemId) return item
          const nextMap: Record<string, ListFieldValue> = {
            ...(item.custom_fields || {}),
          }
          if (
            sanitized === null ||
            sanitized === undefined ||
            sanitized === "" ||
            (Array.isArray(sanitized) && sanitized.length === 0)
          ) {
            delete nextMap[fieldId]
          } else {
            nextMap[fieldId] = sanitized
          }
          const cleanedCustomFields = cleanCustomFields(nextMap)
          if (field?.type === "link") {
            return {
              ...item,
              custom_fields: cleanedCustomFields,
              link_previews: reconcileItemLinkPreviews(
                item,
                cleanedCustomFields,
                fields,
              ),
            }
          }
          return { ...item, custom_fields: cleanedCustomFields }
        }),
      )
    },
    [fields, items, commitItems],
  )

  const handleCreateAndSelectOption = useCallback(
    (itemId: string, fieldId: string, rawOptionName: string) => {
      const trimmed = rawOptionName.trim()
      if (!trimmed) return
      const field = fields.find((f) => f.id === fieldId && f.type === "select")
      if (!field) return

      const currentOptions = field.options ?? []
      let targetOption = currentOptions.find(
        (o) => o.name.toLowerCase() === trimmed.toLowerCase(),
      )
      let nextFields = fields
      if (!targetOption) {
        targetOption = {
          id: nanoid(),
          name: trimmed,
          color: getNextSelectOptionColor(currentOptions.length),
          icon: "Tag",
        }
        nextFields = fields.map((f) =>
          f.id === fieldId ? { ...f, options: [...currentOptions, targetOption!] } : f,
        )
      }

      const nextItems = items.map((item) => {
        if (item.id !== itemId) return item
        const nextMap: Record<string, ListFieldValue> = {
          ...(item.custom_fields || {}),
        }
        if (field.multiple) {
          const existingIds = getSelectedOptionIds(field, nextMap[fieldId])
          const nextIds = existingIds.includes(targetOption!.id)
            ? existingIds
            : [...existingIds, targetOption!.id]
          nextMap[fieldId] = nextIds
        } else {
          nextMap[fieldId] = targetOption!.id
        }
        return {
          ...item,
          custom_fields: cleanCustomFields(nextMap),
        }
      })

      commitBatch({ list_fields: nextFields, list_items: nextItems })
    },
    [fields, items, commitBatch],
  )

  const mergeUpdatedFieldOptions = useCallback(
    (updatedFieldOptions?: Record<string, ListSelectOption[]>): ListField[] | null => {
      if (!updatedFieldOptions || Object.keys(updatedFieldOptions).length === 0) {
        return null
      }
      return fields.map((f) =>
        f.type === "select" && updatedFieldOptions[f.id]
          ? { ...f, options: updatedFieldOptions[f.id] }
          : f,
      )
    },
    [fields],
  )

  const handleRename = useCallback(
    (id: string, payload: ListItemSavePayload) => {
      const { description, status, details, customFields, updatedFieldOptions } = payload
      const nextFields = mergeUpdatedFieldOptions(updatedFieldOptions)
      const effectiveFields = nextFields ?? fields
      const cleanedCustomFields = cleanCustomFields(customFields)
      const nextItems = items.map((item) =>
        item.id === id
          ? {
              ...item,
              description,
              status,
              details,
              category_id: null,
              category: null,
              custom_fields: cleanedCustomFields,
              link_previews: reconcileItemLinkPreviews(
                item,
                cleanedCustomFields,
                effectiveFields,
              ),
            }
          : item,
      )
      if (nextFields) {
        commitBatch({ list_fields: nextFields, list_items: nextItems })
      } else {
        commitItems(nextItems)
      }
    },
    [items, fields, mergeUpdatedFieldOptions, commitBatch, commitItems],
  )

  const handleAdd = useCallback(
    (payload: ListItemSavePayload) => {
      const {
        description,
        details,
        existingItemId,
        customFields,
        updatedFieldOptions,
      } = payload
      const nextFields = mergeUpdatedFieldOptions(updatedFieldOptions)
      const effectiveFields = nextFields ?? fields
      const cleanedCustomFields = cleanCustomFields(customFields)

      if (existingItemId) {
        const nextItems = items.map((item) =>
          item.id === existingItemId
            ? {
                ...item,
                status: "Open" as const,
                description,
                details,
                category_id: null,
                category: null,
                custom_fields: cleanedCustomFields,
                link_previews: reconcileItemLinkPreviews(
                  item,
                  cleanedCustomFields,
                  effectiveFields,
                ),
              }
            : item,
        )
        if (nextFields) {
          commitBatch({ list_fields: nextFields, list_items: nextItems })
        } else {
          commitItems(nextItems)
        }
        setAddingInitialValues(undefined)
        return
      }

      if (items.length >= MAX_ITEMS) return
      const now = new Date().toISOString()

      const newItem: ListItem = {
        id: nanoid(),
        description,
        status: "Open",
        order: items.length,
        date_created: now,
        category_id: null,
        category: null,
        details,
        custom_fields: cleanedCustomFields,
        link_previews: null,
      }
      const nextItems = [...items, newItem]
      if (nextFields) {
        commitBatch({ list_fields: nextFields, list_items: nextItems })
      } else {
        commitItems(nextItems)
      }
      setAddingInitialValues(undefined)
    },
    [items, fields, mergeUpdatedFieldOptions, commitBatch, commitItems],
  )

  const handleAddField = useCallback(
    (field: ListField) => {
      commitFields([...fields, field])
    },
    [fields, commitFields],
  )

  const handleRenameField = useCallback(
    (fieldId: string, name: string) => {
      commitFields(fields.map((f) => (f.id === fieldId ? { ...f, name } : f)))
    },
    [fields, commitFields],
  )

  const handleReorderFields = useCallback(
    (reordered: ListField[]) => {
      commitFields(reordered.map((f, idx) => ({ ...f, order: idx })))
    },
    [commitFields],
  )

  const handleDeleteField = useCallback(
    (fieldId: string) => {
      const nextFields = fields
        .filter((f) => f.id !== fieldId)
        .map((f, idx) => ({ ...f, order: idx }))
      const allowedIds = new Set(nextFields.map((f) => f.id))
      const nextItems = items.map((item) => {
        const hasCustom = !!item.custom_fields && fieldId in item.custom_fields
        const hasPreview = !!item.link_previews && fieldId in item.link_previews
        if (!hasCustom && !hasPreview) return item

        let nextCustom = item.custom_fields ?? null
        if (hasCustom && item.custom_fields) {
          const nextMap = { ...item.custom_fields }
          delete nextMap[fieldId]
          nextCustom = cleanCustomFields(nextMap, allowedIds)
        }

        let nextPreviews = item.link_previews ?? null
        if (hasPreview && item.link_previews) {
          const nextPreviewMap = { ...item.link_previews }
          delete nextPreviewMap[fieldId]
          nextPreviews = cleanLinkPreviews(nextPreviewMap, allowedIds)
        }

        return {
          ...item,
          custom_fields: nextCustom,
          link_previews: nextPreviews,
        }
      })
      if (groupByFieldId === fieldId) {
        setGroupByFieldId(null)
      }
      const deletedSortedField = effectiveSort.key === makeCustomColumnKey(fieldId)
      if (deletedSortedField && !onSortChange) {
        setLocalSort(null)
      }
      commitBatch({
        list_fields: nextFields,
        list_items: nextItems,
        ...(deletedSortedField ? { list_sort: null } : {}),
      })
    },
    [fields, items, groupByFieldId, effectiveSort.key, onSortChange, commitBatch],
  )

  const handleToggleSelectMultiple = useCallback(
    (fieldId: string, multiple: boolean) => {
      const targetField = fields.find((f) => f.id === fieldId && f.type === "select")
      if (!targetField) return
      const nextFields = fields.map((f) =>
        f.id === fieldId ? { ...f, multiple } : f,
      )
      const nextItems = convertSelectFieldValues(items, fieldId, multiple)
      if (multiple && groupByFieldId === fieldId) {
        setGroupByFieldId(null)
      }
      commitBatch({ list_fields: nextFields, list_items: nextItems })
      toast.success(
        multiple
          ? `"${targetField.name}" switched to Multi-select`
          : `"${targetField.name}" switched to Single select`,
      )
    },
    [fields, items, groupByFieldId, commitBatch],
  )

  const handleSaveSelectOption = useCallback(
    (fieldId: string, option: ListSelectOption) => {
      const nextFields = fields.map((f) => {
        if (f.id !== fieldId || f.type !== "select") return f
        const current = f.options ?? []
        const idx = current.findIndex((o) => o.id === option.id)
        const nextOptions = [...current]
        if (idx >= 0) nextOptions[idx] = option
        else nextOptions.push(option)
        return { ...f, options: nextOptions }
      })
      commitFields(nextFields)
    },
    [fields, commitFields],
  )

  const handleDeleteSelectOption = useCallback(
    (fieldId: string, optionId: string) => {
      const field = fields.find((f) => f.id === fieldId && f.type === "select")
      if (!field) return
      const nextFields = fields.map((f) =>
        f.id === fieldId
          ? { ...f, options: (f.options ?? []).filter((o) => o.id !== optionId) }
          : f,
      )
      const nextItems = removeSelectOptionFromItems(
        items,
        fieldId,
        optionId,
        Boolean(field.multiple),
      )
      commitBatch({ list_fields: nextFields, list_items: nextItems })
    },
    [fields, items, commitBatch],
  )

  const handleReorderSelectOptions = useCallback(
    (fieldId: string, nextOptions: ListSelectOption[]) => {
      commitFields(
        fields.map((f) =>
          f.id === fieldId && f.type === "select" ? { ...f, options: nextOptions } : f,
        ),
      )
    },
    [fields, commitFields],
  )

  // Background metadata enrichment for link-type custom fields
  const isMountedRef = useRef(true)
  const latestItemsRef = useRef(items)
  const latestFieldsRef = useRef(fields)
  const onChangeRef = useRef(onChange)
  const onBackgroundItemsUpdateRef = useRef(onBackgroundItemsUpdate)
  const inFlightKeysRef = useRef<Set<string>>(new Set())
  const attemptedKeysRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    latestItemsRef.current = items
  }, [items])

  useEffect(() => {
    latestFieldsRef.current = fields
  }, [fields])

  useEffect(() => {
    onChangeRef.current = onChange
    onBackgroundItemsUpdateRef.current = onBackgroundItemsUpdate
  }, [onChange, onBackgroundItemsUpdate])

  useEffect(() => {
    const linkFields = sortedFields.filter((f) => f.type === "link")
    if (linkFields.length === 0 || items.length === 0) return

    const pending: {
      itemId: string
      fieldId: string
      safeHref: string
      key: string
    }[] = []

    for (const item of items) {
      if (!item.custom_fields) continue
      for (const field of linkFields) {
        const rawUrl = item.custom_fields[field.id]
        if (typeof rawUrl !== "string") continue
        const safeHref = getSafeHref(rawUrl)
        if (!safeHref) continue
        if (getMatchingLinkPreview(item, field.id)) continue

        const key = `${item.id}:${field.id}:${safeHref}`
        if (
          inFlightKeysRef.current.has(key) ||
          attemptedKeysRef.current.has(key)
        ) {
          continue
        }
        pending.push({ itemId: item.id, fieldId: field.id, safeHref, key })
      }
    }

    if (pending.length === 0) return

    for (const entry of pending) {
      inFlightKeysRef.current.add(entry.key)
      attemptedKeysRef.current.add(entry.key)
    }

    let index = 0
    const MAX_CONCURRENCY = 3

    const runWorker = async () => {
      while (index < pending.length) {
        const entry = pending[index++]
        if (!entry) break

        try {
          const preview = await fetchLinkPreviewMetadata(entry.safeHref)
          if (!preview) continue

          const applyPreview = (currentItems: ListItem[]): ListItem[] => {
            let didChange = false
            const allowedIds = new Set(latestFieldsRef.current.map((f) => f.id))
            const nextItems = currentItems.map((it) => {
              if (it.id !== entry.itemId) return it
              const currentHref = getSafeHref(
                typeof it.custom_fields?.[entry.fieldId] === "string"
                  ? String(it.custom_fields[entry.fieldId])
                  : null,
              )
              if (currentHref !== entry.safeHref) return it

              const existingMatch = getMatchingLinkPreview(it, entry.fieldId)
              if (
                existingMatch &&
                existingMatch.url === preview.url &&
                existingMatch.imageUrl === preview.imageUrl &&
                existingMatch.title === preview.title
              ) {
                return it
              }

              didChange = true
              const merged = cleanLinkPreviews(
                { ...(it.link_previews || {}), [entry.fieldId]: preview },
                allowedIds,
              )
              return { ...it, link_previews: merged }
            })
            return didChange ? nextItems : currentItems
          }

          if (isMountedRef.current) {
            if (onBackgroundItemsUpdateRef.current) {
              onBackgroundItemsUpdateRef.current(applyPreview)
            } else {
              onChangeRef.current(applyPreview(latestItemsRef.current))
            }
          } else if (db && listId) {
            const doc = await db.tasks.findOne(listId).exec()
            if (doc) {
              const currentDbItems = (doc.toJSON().list_items ?? []) as ListItem[]
              const nextDbItems = applyPreview(currentDbItems)
              if (nextDbItems !== currentDbItems) {
                await doc.incrementalPatch({
                  list_items: nextDbItems,
                  updated_at: Date.now(),
                })
              }
            }
          }
        } finally {
          inFlightKeysRef.current.delete(entry.key)
        }
      }
    }

    const workerCount = Math.min(MAX_CONCURRENCY, pending.length)
    for (let i = 0; i < workerCount; i++) {
      void runWorker()
    }
  }, [items, sortedFields, db, listId])

  const visibleItems = useMemo(() => {
    const filtered = items.filter((i) => {
      if (filter === "open") return i.status === "Open"
      if (filter === "done") return i.status === "Done"
      return true
    })
    if (isDefaultListSort(effectiveSort)) {
      return [...filtered].sort((a, b) => a.order - b.order)
    }
    return [...filtered].sort((a, b) =>
      compareListItems(
        a,
        b,
        effectiveSort.key,
        effectiveSort.direction,
        sortedFields,
      ),
    )
  }, [items, filter, effectiveSort, sortedFields])

  const groupedItems = useMemo(() => {
    if (!activeGroupByField) return null
    const options = activeGroupByField.options ?? []
    const optionIndexMap = new Map<string, number>()
    const optionDefMap = new Map<string, ListSelectOption>()
    options.forEach((opt, idx) => {
      optionIndexMap.set(opt.id, idx)
      optionDefMap.set(opt.id, opt)
    })

    const groups: Record<string, ListItem[]> = {}
    visibleItems.forEach((t) => {
      const opt = resolveSelectOptions(
        activeGroupByField,
        t.custom_fields?.[activeGroupByField.id],
      )[0]
      const gid = opt ? opt.id : "none"
      if (!groups[gid]) groups[gid] = []
      groups[gid].push(t)
    })

    return Object.entries(groups)
      .map(([gid, groupItems]) => {
        const opt = optionDefMap.get(gid)
        return {
          id: gid,
          name: opt ? opt.name : `No ${activeGroupByField.name}`,
          optDef: opt,
          items: groupItems,
        }
      })
      .sort((a, b) => {
        if (a.id === "none") return 1
        if (b.id === "none") return -1
        const idxA = optionIndexMap.get(a.id) ?? Number.MAX_SAFE_INTEGER
        const idxB = optionIndexMap.get(b.id) ?? Number.MAX_SAFE_INTEGER
        if (idxA !== idxB) return idxA - idxB
        return a.name.localeCompare(b.name)
      })
  }, [visibleItems, activeGroupByField])

  const atLimit = items.length >= MAX_ITEMS
  const canGroup = singleSelectFields.length > 0

  const [showGroupInMenu, setShowGroupInMenu] = useState(() => {
    if (typeof window !== "undefined") return window.innerWidth < 480
    return false
  })
  const barContainerRef = useRef<HTMLDivElement>(null)
  const filtersRef = useRef<HTMLDivElement>(null)
  const rightControlsRef = useRef<HTMLDivElement>(null)
  const groupMeasureRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const container = barContainerRef.current
    if (!container) return

    const checkFit = () => {
      const containerWidth = container.clientWidth
      if (!containerWidth) return

      const filtersWidth = filtersRef.current?.offsetWidth || 0
      const rightWidth = rightControlsRef.current?.offsetWidth || 0
      const groupWidth = canGroup ? groupMeasureRef.current?.offsetWidth || 135 : 0
      const totalNeeded = filtersWidth + groupWidth + rightWidth + 28

      setShowGroupInMenu(containerWidth < totalNeeded)
    }

    checkFit()

    const observer = new ResizeObserver(checkFit)
    observer.observe(container)
    return () => observer.disconnect()
  }, [
    items.length,
    sortedFields.length,
    effectiveViewMode,
    atLimit,
    isMobile,
    canGroup,
    activeGroupByField?.name,
  ])

  const groupByButtonLabel = activeGroupByField
    ? `Group: ${activeGroupByField.name}`
    : "Group by"

  return (
    <div className={cn("flex flex-col gap-3 relative", effectiveViewMode === "list" ? "pb-20" : "pb-6")}>
      {/* Invisible measurement element to calculate natural Group By button width */}
      <button
        ref={groupMeasureRef}
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none invisible absolute -left-[9999px] -top-[9999px] flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold"
      >
        <Columns3 className="h-3.5 w-3.5" />
        <span>{groupByButtonLabel}</span>
        <ChevronDown className="h-3 w-3" />
      </button>

      {/* Filter & view toolbar */}
      <div
        ref={barContainerRef}
        className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar pb-1 -mb-1"
      >
        <div ref={filtersRef} className="flex items-center gap-1.5 shrink-0">
          {(["all", "open", "done"] as StatusFilter[]).map((f) => {
            const active = filter === f
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            )
          })}

          {canGroup && !showGroupInMenu && (
            <div className="w-px h-4 bg-border mx-1 shrink-0" />
          )}
        </div>

        {canGroup && !showGroupInMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="Group items by a single-select field"
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeGroupByField
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Columns3 className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[140px] truncate">{groupByButtonLabel}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Group by
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setGroupByFieldId(null)}>
                <Circle className="mr-2 h-3.5 w-3.5 opacity-40" />
                <span className="flex-1">None</span>
                {!activeGroupByField && <Check className="ml-auto h-4 w-4 text-primary" />}
              </DropdownMenuItem>
              {singleSelectFields.map((field) => (
                <DropdownMenuItem
                  key={field.id}
                  onClick={() => setGroupByFieldId(field.id)}
                >
                  <Tag className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                  <span className="flex-1 truncate">{field.name}</span>
                  {activeGroupByField?.id === field.id && (
                    <Check className="ml-auto h-4 w-4 text-primary" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <div ref={rightControlsRef} className="ml-auto flex items-center gap-2 shrink-0">
          {atLimit && (
            <span className="text-xs text-amber-500 font-medium whitespace-nowrap">
              {MAX_ITEMS} item limit
            </span>
          )}

          {/* List / Cards / Table View Switcher (Table hidden on mobile) */}
          <div
            role="radiogroup"
            aria-label="List display mode"
            className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={effectiveViewMode === "list"}
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors",
                effectiveViewMode === "list"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="List view"
            >
              <List className="h-3.5 w-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={effectiveViewMode === "cards"}
              onClick={() => setViewMode("cards")}
              className={cn(
                "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors",
                effectiveViewMode === "cards"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              title="Cards view"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Cards</span>
            </button>
            {!isMobile && (
              <button
                type="button"
                role="radio"
                aria-checked={effectiveViewMode === "table"}
                onClick={() => setViewMode("table")}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors",
                  effectiveViewMode === "table"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
                title="Table view"
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>Table</span>
              </button>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="More list options"
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  showGroupInMenu && activeGroupByField && "text-primary bg-primary/15 hover:bg-primary/25",
                )}
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {canGroup && showGroupInMenu && (
                <>
                  <DropdownMenuLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                    Group by
                  </DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => setGroupByFieldId(null)}>
                    <Circle className="mr-2 h-3.5 w-3.5 opacity-40" />
                    <span className="flex-1">None</span>
                    {!activeGroupByField && <Check className="ml-auto h-4 w-4 text-primary" />}
                  </DropdownMenuItem>
                  {singleSelectFields.map((field) => (
                    <DropdownMenuItem
                      key={field.id}
                      onClick={() => setGroupByFieldId(field.id)}
                    >
                      <Tag className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                      <span className="flex-1 truncate">{field.name}</span>
                      {activeGroupByField?.id === field.id && (
                        <Check className="ml-auto h-4 w-4 text-primary" />
                      )}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onClick={() => setShowFieldsModal(true)}>
                <SlidersHorizontal className="mr-2 h-4 w-4 text-muted-foreground" />
                <span className="flex-1">Fields</span>
                {sortedFields.length > 0 && (
                  <span className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {sortedFields.length}
                  </span>
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Main Content: Table View vs Cards View vs List View */}
      {effectiveViewMode === "table" ? (
        <ListTableView
          listId={listId}
          items={visibleItems}
          allItemsCount={items.length}
          fields={sortedFields}
          filter={filter}
          groupByField={activeGroupByField}
          sortConfig={effectiveSort}
          onSortChange={handleSortChange}
          atLimit={atLimit}
          onToggleStatus={handleToggleStatus}
          onDeleteItem={handleDelete}
          onEditItem={(item) => setEditingItem(item)}
          onAddItem={(initialVals) => setAddingInitialValues(initialVals ?? null)}
          onUpdateItem={handleUpdateItem}
          onUpdateCustomField={handleUpdateItemCustomField}
          onCreateAndSelectOption={handleCreateAndSelectOption}
          onReorderItems={handleReorderItems}
          onOpenAddField={() => setShowAddFieldModal(true)}
          onOpenFieldsManager={() => setShowFieldsModal(true)}
          onPreviewImage={(url, title) => setLightboxImage({ url, title })}
        />
      ) : effectiveViewMode === "cards" ? (
        <ListCardsView
          listId={listId}
          items={visibleItems}
          allItemsCount={items.length}
          fields={sortedFields}
          filter={filter}
          groupByField={activeGroupByField}
          sortConfig={effectiveSort}
          onSortChange={handleSortChange}
          atLimit={atLimit}
          onToggleStatus={handleToggleStatus}
          onDeleteItem={handleDelete}
          onEditItem={(item) => setEditingItem(item)}
          onAddItem={(initialVals) => setAddingInitialValues(initialVals ?? null)}
          onReorderItems={handleReorderItems}
          onOpenAddField={() => setShowAddFieldModal(true)}
          onOpenFieldsManager={() => setShowFieldsModal(true)}
          onPreviewImage={(url, title) => setLightboxImage({ url, title })}
        />
      ) : (
        <>
          {/* List view sub-toolbar (matching Cards & Table views) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {visibleItems.length} {visibleItems.length === 1 ? "item" : "items"}
              {visibleItems.length !== items.length ? ` of ${items.length}` : ""}
            </span>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <ListSortPicker
                fields={sortedFields}
                sortConfig={effectiveSort}
                onChange={handleSortChange}
              />

              <button
                type="button"
                onClick={() => setShowFieldsModal(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Fields</span>
                {sortedFields.length > 0 && (
                  <span className="rounded bg-muted px-1.5 font-mono text-xs text-muted-foreground">
                    {sortedFields.length}
                  </span>
                )}
              </button>

              <FieldVisibilityPicker
                title="Show in list"
                triggerLabel="List fields"
                triggerIcon={<List className="h-3.5 w-3.5 shrink-0" />}
                options={listVisibilityOptions}
                visibility={listFieldVisibility}
                onToggle={toggleListFieldVisibility}
                onSetAllVisible={setAllListFieldsVisible}
                onReset={resetListFieldVisibility}
                onAddField={() => setShowAddFieldModal(true)}
              />
            </div>
          </div>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            {groupedItems && activeGroupByField ? (
              <div className="flex flex-col gap-6 p-0 mt-1">
                {groupedItems.map((group) => (
                  <div key={group.id} className="flex flex-col gap-2">
                    <div className="sticky top-0 z-10 flex items-center justify-between bg-background/95 md:bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-background/75 md:supports-[backdrop-filter]:bg-card/75 py-2 px-1">
                      <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <span
                          className="flex items-center justify-center shrink-0 h-5 w-5 md:h-6 md:w-6 rounded-sm"
                          style={{
                            color: group.optDef?.color || "var(--primary)",
                            backgroundColor: group.optDef?.color
                              ? `color-mix(in oklch, ${group.optDef.color} 15%, transparent)`
                              : undefined,
                          }}
                        >
                          {group.optDef ? (
                            <SelectOptionIcon
                              name={group.optDef.icon}
                              className="h-3 w-3 md:h-4 md:w-4"
                            />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          )}
                        </span>
                        {group.name}
                        <span className="ml-2 font-mono text-xs uppercase tracking-wider text-muted-foreground font-normal">
                          {group.items.length}
                        </span>
                      </h3>
                      {filter !== "done" && !atLimit && (
                        <button
                          type="button"
                          onClick={() =>
                            setAddingInitialValues(
                              group.id === "none"
                                ? null
                                : { [activeGroupByField.id]: group.id },
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20 shrink-0"
                        >
                          <Plus className="h-3 w-3" />
                          Add item
                        </button>
                      )}
                    </div>
                    <SortableContext items={group.items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                      <div className="flex flex-col gap-2">
                        {group.items.map((item) => (
                          <SortableListRow
                            key={item.id}
                            item={item}
                            fields={sortedFields}
                            visibility={listFieldVisibility}
                            hiddenFieldId={activeGroupByField.id}
                            canDrag={canDragItems}
                            onToggleStatus={handleToggleStatus}
                            onDelete={handleDelete}
                            onEdit={() => setEditingItem(item)}
                            onPreviewImage={(url, title) => setLightboxImage({ url, title })}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </div>
                ))}
              </div>
            ) : (
              <SortableContext items={visibleItems.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <div className="flex flex-col gap-2 mt-1">
                  {visibleItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <p className="text-sm font-medium text-muted-foreground">
                        {filter === "all" ? "No items yet" : filter === "done" ? "No done items" : "No open items"}
                      </p>
                      {filter === "all" && (
                        <p className="mt-1 text-xs text-muted-foreground/60">
                          Add your first item below
                        </p>
                      )}
                    </div>
                  ) : (
                    visibleItems.map((item) => (
                      <SortableListRow
                        key={item.id}
                        item={item}
                        fields={sortedFields}
                        visibility={listFieldVisibility}
                        canDrag={canDragItems}
                        onToggleStatus={handleToggleStatus}
                        onDelete={handleDelete}
                        onEdit={() => setEditingItem(item)}
                        onPreviewImage={(url, title) => setLightboxImage({ url, title })}
                      />
                    ))
                  )}
                </div>
              </SortableContext>
            )}
          </DndContext>

          {/* Add item at bottom (only when not filtered and not grouped) */}
          {!activeGroupByField && filter !== "done" && !atLimit && (
            <button
              type="button"
              onClick={() => setAddingInitialValues(null)}
              className="mt-2 flex w-full items-center gap-2 rounded-lg border border-dashed border-border p-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Plus className="h-4 w-4" />
              Add item
            </button>
          )}

          {/* Floating Add Button (FAB) */}
          {!atLimit && (
            <div className="sticky bottom-4 mt-8 flex justify-end right-4 z-50 pointer-events-none">
              <button
                type="button"
                onClick={() => setAddingInitialValues(null)}
                className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg hover:scale-105 active:scale-95 transition-transform"
                aria-label="Add item"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
          )}
        </>
      )}

      <FieldsManagerModal
        open={showFieldsModal}
        onOpenChange={setShowFieldsModal}
        fields={sortedFields}
        items={items}
        onAddField={handleAddField}
        onRenameField={handleRenameField}
        onReorderFields={handleReorderFields}
        onDeleteField={handleDeleteField}
        onToggleSelectMultiple={handleToggleSelectMultiple}
        onSaveSelectOption={handleSaveSelectOption}
        onDeleteSelectOption={handleDeleteSelectOption}
        onReorderSelectOptions={handleReorderSelectOptions}
      />

      <AddFieldDialog
        open={showAddFieldModal}
        onOpenChange={setShowAddFieldModal}
        existingFields={fields}
        onAdd={handleAddField}
      />

      <ImageLightboxDialog
        open={!!lightboxImage}
        onOpenChange={(open) => {
          if (!open) setLightboxImage(null)
        }}
        imageUrl={lightboxImage?.url ?? null}
        title={lightboxImage?.title}
      />

      <ListItemDetailDialog
        open={addingInitialValues !== undefined}
        onOpenChange={(open) => {
          if (!open) setAddingInitialValues(undefined)
        }}
        initialFieldValues={addingInitialValues || null}
        fields={sortedFields}
        items={items}
        onPreviewImage={(url, title) => setLightboxImage({ url, title })}
        onSave={handleAdd}
      />
      <ListItemDetailDialog
        open={!!editingItem}
        onOpenChange={(open) => {
          if (!open) setEditingItem(null)
        }}
        item={
          editingItem
            ? items.find((i) => i.id === editingItem.id) ?? editingItem
            : null
        }
        fields={sortedFields}
        items={items}
        isEdit
        onPreviewImage={(url, title) => setLightboxImage({ url, title })}
        onDelete={(id) => {
          handleDelete(id)
          setEditingItem(null)
        }}
        onSave={(payload) => {
          if (editingItem) {
            handleRename(editingItem.id, payload)
            setEditingItem(null)
          }
        }}
      />
    </div>
  )
}
