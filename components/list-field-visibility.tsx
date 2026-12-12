"use client"

import React, { useMemo, useState } from "react"
import {
  Calendar,
  CheckSquare,
  Eye,
  FileText,
  Plus,
  RotateCcw,
} from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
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
import { getFieldTypeDisplayLabel } from "@/lib/list-field-utils"
import { cn } from "@/lib/utils"
import type { ListField } from "@/lib/types"

export interface VisibilityFieldOption {
  key: string
  label: string
  defaultVisible?: boolean
  customField?: ListField
}

function OptionIcon({
  option,
  className,
}: {
  option: VisibilityFieldOption
  className?: string
}) {
  if (option.customField) {
    return (
      <FieldTypeIcon
        type={option.customField.type}
        multiple={option.customField.multiple}
        className={className}
      />
    )
  }
  if (option.key === "status") return <CheckSquare className={className} />
  if (option.key === "details") return <FileText className={className} />
  if (option.key === "date_created") return <Calendar className={className} />
  return <Eye className={className} />
}

export function FieldVisibilityPicker({
  title,
  triggerLabel,
  triggerIcon,
  options,
  visibility,
  onToggle,
  onSetAllVisible,
  onReset,
  onAddField,
}: {
  title: string
  triggerLabel: string
  triggerIcon?: React.ReactNode
  options: VisibilityFieldOption[]
  visibility: Record<string, boolean>
  onToggle: (key: string) => void
  onSetAllVisible: (visible: boolean) => void
  onReset: () => void
  onAddField: () => void
}) {
  const isMobile = useIsMobile()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const visibleCount = useMemo(
    () => options.filter((o) => !!visibility[o.key]).length,
    [options, visibility],
  )

  const isCustomized = useMemo(
    () =>
      options.some(
        (o) => !!visibility[o.key] !== (o.defaultVisible ?? true),
      ),
    [options, visibility],
  )

  const allVisible = options.length > 0 && visibleCount === options.length
  const noneVisible = visibleCount === 0

  const triggerButton = (
    <button
      type="button"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors whitespace-nowrap",
        isCustomized
          ? "border-primary/40 bg-primary/10 font-medium text-primary hover:bg-primary/15"
          : "border-border bg-background text-muted-foreground hover:text-foreground",
      )}
    >
      {triggerIcon ?? <Eye className="h-3.5 w-3.5 shrink-0" />}
      <span>{triggerLabel}</span>
      <span
        className={cn(
          "ml-0.5 rounded px-1.5 font-mono text-xs",
          isCustomized
            ? "bg-primary/15 text-primary"
            : "bg-muted text-muted-foreground",
        )}
      >
        {visibleCount}/{options.length}
      </span>
    </button>
  )

  if (isMobile) {
    return (
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
        <DrawerContent className="z-[60] max-h-[85dvh] flex flex-col">
          <DrawerHeader className="border-b border-border/60 pb-3 text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <DrawerTitle className="text-base">{title}</DrawerTitle>
                <DrawerDescription className="mt-0.5 text-xs">
                  {visibleCount} of {options.length} fields visible in this view
                </DrawerDescription>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={allVisible}
                  onClick={() => onSetAllVisible(true)}
                  className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                >
                  Show all
                </button>
                <button
                  type="button"
                  disabled={noneVisible}
                  onClick={() => onSetAllVisible(false)}
                  className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  Hide all
                </button>
              </div>
            </div>
          </DrawerHeader>

          <div
            className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-1.5"
            onTouchMove={(e) => e.stopPropagation()}
          >
            {options.map((opt) => {
              const checked = !!visibility[opt.key]
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => onToggle(opt.key)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors active:scale-[0.99]",
                    checked
                      ? "border-primary/30 bg-primary/5"
                      : "border-border bg-card/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                      checked
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border bg-muted/40 text-muted-foreground",
                    )}
                  >
                    <OptionIcon option={opt} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {opt.label}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {opt.customField
                        ? getFieldTypeDisplayLabel(opt.customField)
                        : "Built-in"}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                      checked ? "bg-primary" : "bg-muted-foreground/30",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-4 w-4 rounded-full bg-background shadow-sm transition-transform",
                        checked ? "translate-x-[18px]" : "translate-x-0.5",
                      )}
                    />
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 border-t border-border bg-background/80 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false)
                onAddField()
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
            >
              <Plus className="h-3.5 w-3.5" />
              Add field
            </button>
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
            {title}
          </DropdownMenuLabel>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={allVisible}
              onClick={() => onSetAllVisible(true)}
              className="text-[11px] font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline"
            >
              All
            </button>
            <span className="text-[10px] text-muted-foreground/50">·</span>
            <button
              type="button"
              disabled={noneVisible}
              onClick={() => onSetAllVisible(false)}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline disabled:opacity-40 disabled:no-underline"
            >
              None
            </button>
          </div>
        </div>
        <DropdownMenuSeparator />
        {options.map((opt) => (
          <DropdownMenuCheckboxItem
            key={opt.key}
            checked={!!visibility[opt.key]}
            onCheckedChange={() => onToggle(opt.key)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="flex items-center gap-2 truncate">
              <OptionIcon
                option={opt}
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
              <span className="truncate">{opt.label}</span>
            </span>
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={onAddField}
          className="text-xs font-medium text-primary"
        >
          <Plus className="mr-2 h-3.5 w-3.5" />
          Add field
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onReset} className="text-xs">
          <RotateCcw className="mr-2 h-3 w-3" />
          Reset to defaults
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
