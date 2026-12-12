"use client"

import React, { useMemo, useState } from "react"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Check,
  CheckSquare,
  FileText,
  GripVertical,
  RotateCcw,
  Type,
} from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import { FieldTypeIcon } from "@/components/list-field-inputs"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  DEFAULT_LIST_SORT,
  getCustomFieldId,
  getDefaultSortDirection,
  getFieldTypeDisplayLabel,
  getSortDirectionLabels,
  isCustomColumnKey,
  isDefaultListSort,
  makeCustomColumnKey,
} from "@/lib/list-field-utils"
import { cn } from "@/lib/utils"
import type { ListField, ListSortConfig } from "@/lib/types"

interface SortOption {
  key: string
  label: string
  subtitle: string
  customField?: ListField
}

const BUILTIN_SORT_OPTIONS: SortOption[] = [
  { key: "description", label: "Item", subtitle: "Title" },
  { key: "status", label: "Status", subtitle: "Open / Done" },
  { key: "details", label: "Description", subtitle: "Built-in" },
  { key: "date_created", label: "Created", subtitle: "Date added" },
]

function SortOptionIcon({
  optionKey,
  customField,
  className,
}: {
  optionKey: string
  customField?: ListField
  className?: string
}) {
  if (customField) {
    return (
      <FieldTypeIcon
        type={customField.type}
        multiple={customField.multiple}
        className={className}
      />
    )
  }
  if (optionKey === "order") return <GripVertical className={className} />
  if (optionKey === "description") return <Type className={className} />
  if (optionKey === "status") return <CheckSquare className={className} />
  if (optionKey === "details") return <FileText className={className} />
  if (optionKey === "date_created") return <Calendar className={className} />
  return <ArrowUpDown className={className} />
}

export function ListSortPicker({
  fields,
  sortConfig,
  onChange,
  variant = "toolbar",
}: {
  fields: ListField[]
  sortConfig: ListSortConfig
  onChange: (next: ListSortConfig) => void
  variant?: "toolbar" | "pill"
}) {
  const isMobile = useIsMobile()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const sortedFields = useMemo(
    () => [...fields].sort((a, b) => a.order - b.order),
    [fields],
  )

  const customOptions: SortOption[] = useMemo(
    () =>
      sortedFields
        .filter(
          (f) =>
            f.type !== "image" ||
            sortConfig.key === makeCustomColumnKey(f.id),
        )
        .map((f) => ({
          key: makeCustomColumnKey(f.id),
          label: f.name,
          subtitle: getFieldTypeDisplayLabel(f),
          customField: f,
        })),
    [sortedFields, sortConfig.key],
  )

  const activeField = useMemo(() => {
    if (!isCustomColumnKey(sortConfig.key)) return undefined
    const id = getCustomFieldId(sortConfig.key)
    return sortedFields.find((f) => f.id === id)
  }, [sortConfig.key, sortedFields])

  const isDefault = isDefaultListSort(sortConfig)

  const activeLabel = useMemo(() => {
    if (sortConfig.key === "order") return "Manual order"
    const builtIn = BUILTIN_SORT_OPTIONS.find((o) => o.key === sortConfig.key)
    if (builtIn) return builtIn.label
    if (activeField) return activeField.name
    return "Field"
  }, [sortConfig.key, activeField])

  const directionLabels = useMemo(
    () => getSortDirectionLabels(sortConfig.key, activeField),
    [sortConfig.key, activeField],
  )

  const handleSelectKey = (key: string) => {
    if (key === "order") {
      onChange(DEFAULT_LIST_SORT)
      return
    }
    if (sortConfig.key === key) {
      onChange({
        key,
        direction: sortConfig.direction === "asc" ? "desc" : "asc",
      })
      return
    }
    onChange({
      key,
      direction: getDefaultSortDirection(key),
    })
  }

  const handleSetDirection = (direction: "asc" | "desc") => {
    onChange({ key: sortConfig.key, direction })
  }

  const triggerButton = (
    <button
      type="button"
      title={
        isDefault
          ? "Sort items"
          : `Sorted by ${activeLabel} (${directionLabels[sortConfig.direction]})`
      }
      className={cn(
        "inline-flex items-center gap-1.5 text-xs transition-colors whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
        variant === "pill"
          ? cn(
              "rounded-full px-3 py-1.5 font-semibold",
              isDefault
                ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                : "bg-primary/15 text-primary",
            )
          : cn(
              "rounded-md border px-2.5 py-1",
              isDefault
                ? "border-border bg-background text-muted-foreground hover:text-foreground"
                : "border-primary/40 bg-primary/10 font-medium text-primary hover:bg-primary/15",
            ),
      )}
    >
      {isDefault ? (
        <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
      ) : sortConfig.direction === "asc" ? (
        <ArrowUp className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <ArrowDown className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className={cn(!isDefault && "max-w-[96px] sm:max-w-[130px] truncate")}>
        {isDefault ? "Sort" : activeLabel}
      </span>
    </button>
  )

  if (isMobile) {
    return (
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
        <DrawerContent className="z-[60] max-h-[85dvh] flex flex-col">
          <DrawerHeader className="border-b border-border/60 pb-3 text-left">
            <DrawerTitle className="text-base">Sort items</DrawerTitle>
            <DrawerDescription className="mt-0.5 text-xs">
              {isDefault
                ? "Manual order — drag items to reorder"
                : `Sorted by ${activeLabel} · ${directionLabels[sortConfig.direction]}`}
            </DrawerDescription>

            {!isDefault && (
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => handleSetDirection("asc")}
                  className={cn(
                    "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                    sortConfig.direction === "asc"
                      ? "bg-background text-primary shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{directionLabels.asc}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDirection("desc")}
                  className={cn(
                    "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                    sortConfig.direction === "desc"
                      ? "bg-background text-primary shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{directionLabels.desc}</span>
                </button>
              </div>
            )}
          </DrawerHeader>

          <div
            className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-1.5"
            onTouchMove={(e) => e.stopPropagation()}
          >
            {/* Manual order */}
            <button
              type="button"
              onClick={() => handleSelectKey("order")}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors active:scale-[0.99]",
                isDefault
                  ? "border-primary/30 bg-primary/5"
                  : "border-border bg-card/60",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                  isDefault
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border bg-muted/40 text-muted-foreground",
                )}
              >
                <GripVertical className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  Manual order
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  Drag items to reorder
                </span>
              </span>
              {isDefault && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </button>

            {/* Built-in fields */}
            <div className="mt-2 px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Built-in fields
            </div>
            {BUILTIN_SORT_OPTIONS.map((opt) => {
              const selected = sortConfig.key === opt.key
              const optDirLabels = getSortDirectionLabels(opt.key)
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectKey(opt.key)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors active:scale-[0.99]",
                    selected
                      ? "border-primary/30 bg-primary/5"
                      : "border-border bg-card/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                      selected
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border bg-muted/40 text-muted-foreground",
                    )}
                  >
                    <SortOptionIcon optionKey={opt.key} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {opt.label}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {selected ? optDirLabels[sortConfig.direction] : opt.subtitle}
                    </span>
                  </span>
                  {selected && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary shrink-0">
                      {sortConfig.direction === "asc" ? (
                        <ArrowUp className="h-3 w-3" />
                      ) : (
                        <ArrowDown className="h-3 w-3" />
                      )}
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              )
            })}

            {/* Custom fields */}
            {customOptions.length > 0 && (
              <>
                <div className="mt-2 px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Custom fields
                </div>
                {customOptions.map((opt) => {
                  const selected = sortConfig.key === opt.key
                  const optDirLabels = getSortDirectionLabels(
                    opt.key,
                    opt.customField,
                  )
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectKey(opt.key)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors active:scale-[0.99]",
                        selected
                          ? "border-primary/30 bg-primary/5"
                          : "border-border bg-card/60",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                          selected
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-border bg-muted/40 text-muted-foreground",
                        )}
                      >
                        <SortOptionIcon
                          optionKey={opt.key}
                          customField={opt.customField}
                          className="h-4 w-4"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {selected
                            ? optDirLabels[sortConfig.direction]
                            : opt.subtitle}
                        </span>
                      </span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary shrink-0">
                          {sortConfig.direction === "asc" ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : (
                            <ArrowDown className="h-3 w-3" />
                          )}
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                  )
                })}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-border bg-background/80 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={isDefault}
              onClick={() => onChange(DEFAULT_LIST_SORT)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="ml-auto rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90"
            >
              Done
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{triggerButton}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex items-center justify-between px-2 py-1.5">
          <DropdownMenuLabel className="p-0 font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Sort by
          </DropdownMenuLabel>
          {!isDefault && (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_LIST_SORT)}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              Reset
            </button>
          )}
        </div>

        {!isDefault && (
          <div className="px-2 pb-1.5">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => handleSetDirection("asc")}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors",
                  sortConfig.direction === "asc"
                    ? "bg-background text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowUp className="h-3 w-3 shrink-0" />
                <span className="truncate">{directionLabels.asc}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetDirection("desc")}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors",
                  sortConfig.direction === "desc"
                    ? "bg-background text-primary shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowDown className="h-3 w-3 shrink-0" />
                <span className="truncate">{directionLabels.desc}</span>
              </button>
            </div>
          </div>
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault()
            handleSelectKey("order")
          }}
        >
          <GripVertical className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
          <span className="flex-1">Manual order</span>
          {isDefault && <Check className="ml-auto h-3.5 w-3.5 text-primary" />}
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {BUILTIN_SORT_OPTIONS.map((opt) => {
          const selected = sortConfig.key === opt.key
          return (
            <DropdownMenuItem
              key={opt.key}
              onSelect={(e) => {
                e.preventDefault()
                handleSelectKey(opt.key)
              }}
            >
              <SortOptionIcon
                optionKey={opt.key}
                className="mr-2 h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
              <span className="flex-1 truncate">{opt.label}</span>
              {selected && (
                <span className="ml-2 inline-flex items-center gap-0.5 text-primary shrink-0">
                  {sortConfig.direction === "asc" ? (
                    <ArrowUp className="h-3 w-3" />
                  ) : (
                    <ArrowDown className="h-3 w-3" />
                  )}
                  <Check className="h-3.5 w-3.5" />
                </span>
              )}
            </DropdownMenuItem>
          )
        })}

        {customOptions.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <div className="max-h-56 overflow-y-auto">
              {customOptions.map((opt) => {
                const selected = sortConfig.key === opt.key
                return (
                  <DropdownMenuItem
                    key={opt.key}
                    onSelect={(e) => {
                      e.preventDefault()
                      handleSelectKey(opt.key)
                    }}
                  >
                    <SortOptionIcon
                      optionKey={opt.key}
                      customField={opt.customField}
                      className="mr-2 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="flex-1 truncate">{opt.label}</span>
                    {selected && (
                      <span className="ml-2 inline-flex items-center gap-0.5 text-primary shrink-0">
                        {sortConfig.direction === "asc" ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : (
                          <ArrowDown className="h-3 w-3" />
                        )}
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </DropdownMenuItem>
                )
              })}
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
