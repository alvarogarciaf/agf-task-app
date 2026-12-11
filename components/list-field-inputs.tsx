"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { v4 as uuidv4 } from "uuid"
import { nanoid } from "nanoid"
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Circle,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  ImageOff,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Settings2,
  Tag,
  Tags,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { IconPicker } from "@/components/icon-picker"
import { COLOR_PALETTE, ICON_OPTIONS } from "@/lib/constants"
import { cn } from "@/lib/utils"
import { uploadImage } from "@/lib/image-upload"
import { preloadImage } from "@/lib/image-cache"
import {
  LIST_FIELD_TYPES,
  countMultiValuedItems,
  formatDateValue,
  getFieldTypeDisplayLabel,
  getNextSelectOptionColor,
  getSafeHref,
  getSelectedOptionIds,
  normalizeDateValue,
  resolveSelectOptions,
  sanitizeCustomFieldValue,
} from "@/lib/list-field-utils"
import type {
  ListField,
  ListFieldType,
  ListFieldValue,
  ListItem,
  ListSelectOption,
} from "@/lib/types"

export function FieldTypeIcon({
  type,
  multiple,
  className,
}: {
  type: ListFieldType
  multiple?: boolean | null
  className?: string
}) {
  switch (type) {
    case "text":
      return <Type className={className} />
    case "number":
      return <Hash className={className} />
    case "link":
      return <Link2 className={className} />
    case "image":
      return <ImageIcon className={className} />
    case "date":
      return <Calendar className={className} />
    case "select":
      return multiple ? <Tags className={className} /> : <Tag className={className} />
  }
}

export function SelectOptionIcon({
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

export function SelectOptionBadge({
  option,
  size = "sm",
  onRemove,
  className,
}: {
  option: ListSelectOption
  size?: "xs" | "sm"
  onRemove?: (e: React.MouseEvent) => void
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-md border font-medium leading-tight",
        size === "xs" ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs",
        className,
      )}
      style={{
        color: option.color || "var(--foreground)",
        borderColor: option.color
          ? `color-mix(in oklch, ${option.color} 35%, transparent)`
          : "var(--border)",
        backgroundColor: option.color
          ? `color-mix(in oklch, ${option.color} 12%, transparent)`
          : "var(--muted)",
      }}
    >
      <SelectOptionIcon
        name={option.icon}
        className={cn("shrink-0", size === "xs" ? "h-2.5 w-2.5" : "h-3 w-3")}
      />
      <span className="truncate">{option.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove(e)
          }}
          aria-label={`Remove ${option.name}`}
          className="ml-0.5 -mr-0.5 rounded-sm p-0.5 opacity-70 transition-opacity hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
    </span>
  )
}

export function SelectFieldCombobox({
  field,
  optionsOverride,
  value,
  onChange,
  onCreateOption,
  onCreateAndSelect,
  variant = "form",
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onTriggerClick,
  placeholder,
}: {
  field: ListField
  optionsOverride?: ListSelectOption[]
  value: ListFieldValue
  onChange: (value: string | string[] | null) => void
  onCreateOption?: (name: string) => ListSelectOption | null
  onCreateAndSelect?: (name: string) => void
  variant?: "form" | "cell"
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onTriggerClick?: (e: React.MouseEvent) => void
  placeholder?: string
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const [search, setSearch] = useState("")

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next)
    controlledOnOpenChange?.(next)
    if (next) setSearch("")
  }

  const isMultiple = Boolean(field.multiple)
  const options = optionsOverride ?? field.options ?? []
  const effectiveField = useMemo(
    () => (optionsOverride ? { ...field, options: optionsOverride } : field),
    [field, optionsOverride],
  )
  const selectedOptions = useMemo(
    () => resolveSelectOptions(effectiveField, value),
    [effectiveField, value],
  )
  const selectedIdSet = useMemo(
    () => new Set(selectedOptions.map((o) => o.id)),
    [selectedOptions],
  )

  const trimmedSearch = search.trim()
  const exactMatchExists = useMemo(
    () =>
      trimmedSearch.length > 0 &&
      options.some((o) => o.name.toLowerCase() === trimmedSearch.toLowerCase()),
    [options, trimmedSearch],
  )

  const handleToggleOption = (optId: string) => {
    if (isMultiple) {
      const currentIds = selectedOptions.map((o) => o.id)
      const nextIds = currentIds.includes(optId)
        ? currentIds.filter((id) => id !== optId)
        : [...currentIds, optId]
      onChange(nextIds.length > 0 ? nextIds : null)
    } else {
      onChange(optId)
      setOpen(false)
    }
  }

  const handleClear = () => {
    onChange(null)
    if (!isMultiple) setOpen(false)
  }

  const handleCreate = () => {
    if (!trimmedSearch) return
    if (onCreateAndSelect) {
      onCreateAndSelect(trimmedSearch)
      setSearch("")
      if (!isMultiple) setOpen(false)
      return
    }
    if (onCreateOption) {
      const created = onCreateOption(trimmedSearch)
      if (created) {
        if (isMultiple) {
          const currentIds = selectedOptions.map((o) => o.id)
          const nextIds = currentIds.includes(created.id)
            ? currentIds
            : [...currentIds, created.id]
          onChange(nextIds)
        } else {
          onChange(created.id)
          setOpen(false)
        }
      }
      setSearch("")
    }
  }

  const canCreate = !!(onCreateAndSelect || onCreateOption)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {variant === "cell" ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onTriggerClick?.(e)
            }}
            className="flex max-w-full flex-wrap items-center gap-1 text-left focus:outline-none"
          >
            {selectedOptions.length > 0 ? (
              selectedOptions.map((opt) => (
                <SelectOptionBadge key={opt.id} option={opt} size="sm" />
              ))
            ) : (
              <span className="rounded px-1.5 py-0.5 text-xs text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground">
                —
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            onClick={onTriggerClick}
            className="flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 py-1.5 text-sm shadow-xs transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {selectedOptions.length > 0 ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {selectedOptions.map((opt) => (
                  <SelectOptionBadge
                    key={opt.id}
                    option={opt}
                    size="sm"
                    onRemove={
                      isMultiple
                        ? () => handleToggleOption(opt.id)
                        : undefined
                    }
                  />
                ))}
              </div>
            ) : (
              <span className="truncate text-muted-foreground">
                {placeholder ||
                  (isMultiple
                    ? `Select or create ${field.name.toLowerCase()}...`
                    : `Select or create ${field.name.toLowerCase()}...`)}
              </span>
            )}
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        className={cn(
          "p-0",
          variant === "cell" ? "w-60" : "w-[--radix-popover-trigger-width] min-w-[220px]",
        )}
        align="start"
      >
        <Command>
          <CommandInput
            placeholder={canCreate ? "Search or create..." : "Search..."}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            <CommandEmpty>
              {canCreate && trimmedSearch ? (
                <button
                  type="button"
                  onClick={handleCreate}
                  className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm hover:bg-muted"
                >
                  <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Create &ldquo;{trimmedSearch}&rdquo;</span>
                </button>
              ) : (
                <span className="block px-2.5 py-2 text-xs text-muted-foreground">
                  {options.length === 0 ? "No options yet — type to create one" : "No matching options"}
                </span>
              )}
            </CommandEmpty>
            <CommandGroup>
              {!isMultiple ? (
                <CommandItem
                  value="__none__"
                  onSelect={handleClear}
                  className="flex items-center gap-2 text-muted-foreground"
                >
                  <Circle className="h-3 w-3 opacity-40" />
                  <span>None</span>
                  <Check
                    className={cn(
                      "ml-auto h-4 w-4",
                      selectedOptions.length === 0 ? "opacity-100" : "opacity-0",
                    )}
                  />
                </CommandItem>
              ) : selectedOptions.length > 0 ? (
                <CommandItem
                  value="__clear_all__"
                  onSelect={handleClear}
                  className="flex items-center gap-2 text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5 opacity-60" />
                  <span>Clear selection ({selectedOptions.length})</span>
                </CommandItem>
              ) : null}

              {options.map((opt) => {
                const isSelected = selectedIdSet.has(opt.id)
                return (
                  <CommandItem
                    key={opt.id}
                    value={opt.name}
                    onSelect={() => handleToggleOption(opt.id)}
                    className="flex items-center gap-2"
                  >
                    <div
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border"
                      style={{
                        color: opt.color || "var(--muted-foreground)",
                        borderColor: opt.color || "var(--border)",
                        backgroundColor: opt.color
                          ? `color-mix(in oklch, ${opt.color} 10%, transparent)`
                          : "var(--muted)",
                      }}
                    >
                      <SelectOptionIcon name={opt.icon} className="h-3 w-3" />
                    </div>
                    <span className="truncate">{opt.name}</span>
                    {isMultiple ? (
                      <span
                        className={cn(
                          "ml-auto flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/40",
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                    ) : (
                      <Check
                        className={cn(
                          "ml-auto h-4 w-4 shrink-0",
                          isSelected ? "opacity-100" : "opacity-0",
                        )}
                      />
                    )}
                  </CommandItem>
                )
              })}

              {canCreate && trimmedSearch && !exactMatchExists && (
                <CommandItem
                  value={trimmedSearch}
                  onSelect={handleCreate}
                >
                  <Plus className="mr-2 h-4 w-4 text-muted-foreground" />
                  <span>Create &ldquo;{trimmedSearch}&rdquo;</span>
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function SelectOptionEditorDialog({
  open,
  onOpenChange,
  fieldName,
  option,
  existingOptions,
  usageCount = 0,
  onSave,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  fieldName: string
  option: ListSelectOption | null
  existingOptions: ListSelectOption[]
  usageCount?: number
  onSave: (option: ListSelectOption) => void
  onDelete?: (optionId: string) => void
}) {
  const isEditing = !!option && existingOptions.some((o) => o.id === option.id)
  const [name, setName] = useState("")
  const [icon, setIcon] = useState("Tag")
  const [color, setColor] = useState(COLOR_PALETTE[0])
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (open && option) {
      setName(option.name)
      setIcon(option.icon || "Tag")
      setColor(option.color || COLOR_PALETTE[0])
      setError(null)
      setConfirmDelete(false)
    }
  }, [open, option])

  const handleSave = () => {
    if (!option) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError("Option name is required.")
      return
    }
    const duplicate = existingOptions.some(
      (o) => o.id !== option.id && o.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
    if (duplicate) {
      setError(`An option named "${trimmed}" already exists in "${fieldName}".`)
      return
    }
    onSave({
      id: option.id,
      name: trimmed,
      icon: icon || "Tag",
      color: color || COLOR_PALETTE[0],
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? `Edit Option — ${fieldName}` : `New Option — ${fieldName}`}
          </DialogTitle>
        </DialogHeader>
        {option && (
          <div className="grid gap-4 py-2">
            <div className="grid gap-1.5">
              <label className="text-sm font-medium">Name</label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (error) setError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleSave()
                  }
                }}
                placeholder="Option label..."
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>

            <div className="grid gap-1.5">
              <label className="text-sm font-medium">Icon</label>
              <IconPicker value={icon} onChange={setIcon} />
            </div>

            <div className="grid gap-1.5">
              <label className="text-sm font-medium">Color</label>
              <div className="flex flex-wrap gap-2">
                {COLOR_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-2 transition-all hover:scale-110"
                    style={{
                      backgroundColor: c,
                      borderColor: color === c ? "var(--foreground)" : "transparent",
                    }}
                    aria-label={c}
                  />
                ))}
              </div>
            </div>

            {confirmDelete && isEditing && onDelete && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs">
                <span className="font-medium text-destructive">
                  Delete &ldquo;{option.name}&rdquo;?
                  {usageCount > 0
                    ? ` Removes it from ${usageCount} ${usageCount === 1 ? "item" : "items"}.`
                    : ""}
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(option.id)
                      onOpenChange(false)
                    }}
                    className="rounded bg-destructive px-2 py-1 text-xs font-medium text-destructive-foreground hover:bg-destructive/90"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}

            <div className="mt-2 flex items-center justify-between">
              {isEditing && onDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="text-sm text-destructive hover:underline"
                >
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function ImageThumbnail({
  src,
  alt,
  className,
  onClick,
}: {
  src: string
  alt: string
  className?: string
  onClick?: (e: React.MouseEvent) => void
}) {
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    setHasError(false)
  }, [src])

  if (hasError || !src) {
    return (
      <div
        onClick={onClick}
        className={cn(
          "flex items-center justify-center rounded-md border border-border bg-muted/60 text-muted-foreground",
          onClick && "cursor-pointer",
          className,
        )}
        title="Image could not be loaded"
      >
        <ImageOff className="h-4 w-4 opacity-60" />
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setHasError(true)}
      onClick={onClick}
      className={cn(
        "rounded-md border border-border object-cover bg-muted/30",
        onClick && "cursor-pointer",
        className,
      )}
      loading="lazy"
    />
  )
}

export function ImageLightboxDialog({
  imageUrl,
  title,
  open,
  onOpenChange,
}: {
  imageUrl: string | null
  title?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const safeHref = getSafeHref(imageUrl)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] flex flex-col gap-3 p-4">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-sm font-medium">
            {title || "Image Preview"}
          </DialogTitle>
        </DialogHeader>
        <div className="flex min-h-[200px] items-center justify-center overflow-hidden rounded-md bg-muted/20 p-2">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={title || "Preview"}
              className="max-h-[75vh] w-auto max-w-full rounded-md object-contain"
            />
          ) : null}
        </div>
        {safeHref && (
          <div className="flex justify-end">
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in new tab
            </a>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function ImageFieldInput({
  value,
  onChange,
  onPreview,
  compact = false,
}: {
  value: string | null
  onChange: (value: string | null) => void
  onPreview?: (url: string) => void
  compact?: boolean
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [urlInput, setUrlInput] = useState("")
  const [showUrlInput, setShowUrlInput] = useState(false)

  useEffect(() => {
    setUrlInput("")
    setShowUrlInput(false)
  }, [value])

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setUploading(true)
      const url = await uploadImage(file)
      preloadImage(url)
      onChange(url)
      toast.success("Image uploaded")
    } catch {
      toast.error("Failed to upload image")
    } finally {
      setUploading(false)
      if (e.target) e.target.value = ""
    }
  }

  const handleApplyUrl = () => {
    const safeUrl = getSafeHref(urlInput)
    if (!safeUrl) {
      toast.error("Please enter a valid http(s) image URL")
      return
    }
    preloadImage(safeUrl)
    onChange(safeUrl)
    setUrlInput("")
    setShowUrlInput(false)
  }

  return (
    <div className={cn("flex min-w-0 w-full flex-col", compact ? "gap-2" : "gap-2.5")}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {value ? (
        <div className="flex min-w-0 w-full flex-col overflow-hidden rounded-lg border border-border bg-muted/20">
          <div className="group/preview relative w-full overflow-hidden bg-muted/40">
            <ImageThumbnail
              src={value}
              alt="Field preview"
              onClick={onPreview ? () => onPreview(value) : undefined}
              className={cn(
                "w-full rounded-none border-0",
                compact ? "h-24" : "h-44",
                onPreview && "cursor-zoom-in",
              )}
            />
            {onPreview && (
              <button
                type="button"
                onClick={() => onPreview(value)}
                className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-background/80 px-2 py-1 text-[11px] font-medium text-foreground shadow-sm backdrop-blur-sm opacity-0 transition-opacity group-hover/preview:opacity-100"
              >
                <ExternalLink className="h-3 w-3" />
                View full
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 bg-card/60 px-2.5 py-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Upload className="h-3 w-3" />
              )}
              Replace
            </button>
            <button
              type="button"
              onClick={() => setShowUrlInput((prev) => !prev)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                showUrlInput
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Link2 className="h-3 w-3" />
              Paste URL
            </button>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50",
            compact ? "px-2.5 py-2" : "px-3 py-3",
          )}
        >
          {uploading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Uploading...
            </>
          ) : (
            <>
              <Upload className="h-3.5 w-3.5" />
              Upload image
            </>
          )}
        </button>
      )}

      {(!value || showUrlInput) && (
        <div className="flex min-w-0 w-full items-center gap-1.5">
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                e.stopPropagation()
                handleApplyUrl()
              }
            }}
            placeholder="Or paste image URL..."
            className="flex h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <button
            type="button"
            onClick={handleApplyUrl}
            disabled={!urlInput.trim()}
            className="h-8 shrink-0 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-40"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  )
}

export function DateFieldInput({
  value,
  onChange,
  placeholder = "No date",
}: {
  value: string | null
  onChange: (value: string | null) => void
  placeholder?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputValue = normalizeDateValue(value) ?? ""

  function openPicker() {
    const el = inputRef.current
    if (!el) return
    el.focus()
    if ("showPicker" in HTMLInputElement.prototype) {
      try {
        el.showPicker()
      } catch {}
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={openPicker}
        className="flex h-9 w-full items-center gap-2 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span
          className={cn(
            "flex-1 truncate text-left",
            !inputValue && "text-muted-foreground",
          )}
        >
          {inputValue ? formatDateValue(inputValue, true) : placeholder}
        </span>
      </button>

      {inputValue ? (
        <button
          type="button"
          aria-label="Clear date"
          onClick={() => onChange(null)}
          className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}

      <input
        ref={inputRef}
        type="date"
        lang="en-GB"
        value={inputValue}
        onChange={(e) => onChange(normalizeDateValue(e.target.value))}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  )
}

function validateFieldName(
  name: string,
  existingFields: ListField[],
  excludeId?: string,
): string | null {
  const trimmed = name.trim()
  if (!trimmed) return "Field name is required."
  const duplicate = existingFields.some(
    (f) => f.id !== excludeId && f.name.trim().toLowerCase() === trimmed.toLowerCase(),
  )
  if (duplicate) return `A field named "${trimmed}" already exists.`
  return null
}

function SelectModeSelector({
  multiple,
  onChange,
  compact = false,
}: {
  multiple: boolean
  onChange: (multiple: boolean) => void
  compact?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Selection mode"
      className="grid grid-cols-2 rounded-md border border-border bg-muted/40 p-0.5"
    >
      <button
        type="button"
        role="radio"
        aria-checked={!multiple}
        onClick={() => onChange(false)}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded font-medium transition-all",
          compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-xs",
          !multiple
            ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Tag className="h-3 w-3 shrink-0" />
        <span>Single</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={multiple}
        onClick={() => onChange(true)}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded font-medium transition-all",
          compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-xs",
          multiple
            ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Tags className="h-3 w-3 shrink-0" />
        <span>Multiple</span>
      </button>
    </div>
  )
}

export function AddFieldDialog({
  open,
  onOpenChange,
  existingFields,
  onAdd,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  existingFields: ListField[]
  onAdd: (field: ListField) => void
}) {
  const [name, setName] = useState("")
  const [type, setType] = useState<ListFieldType>("text")
  const [multiple, setMultiple] = useState(false)
  const [draftOptions, setDraftOptions] = useState<ListSelectOption[]>([])
  const [optionInput, setOptionInput] = useState("")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setName("")
      setType("text")
      setMultiple(false)
      setDraftOptions([])
      setOptionInput("")
      setError(null)
    }
  }, [open])

  const addDraftOption = () => {
    const trimmed = optionInput.trim()
    if (!trimmed) return
    if (draftOptions.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())) {
      setOptionInput("")
      return
    }
    setDraftOptions((prev) => [
      ...prev,
      {
        id: nanoid(),
        name: trimmed,
        color: getNextSelectOptionColor(prev.length),
        icon: "Tag",
      },
    ])
    setOptionInput("")
  }

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    const validationError = validateFieldName(name, existingFields)
    if (validationError) {
      setError(validationError)
      return
    }

    let finalOptions = draftOptions
    if (type === "select" && optionInput.trim()) {
      const trimmed = optionInput.trim()
      if (!finalOptions.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())) {
        finalOptions = [
          ...finalOptions,
          {
            id: nanoid(),
            name: trimmed,
            color: getNextSelectOptionColor(finalOptions.length),
            icon: "Tag",
          },
        ]
      }
    }

    const maxOrder = existingFields.reduce((max, f) => Math.max(max, f.order), -1)
    const newField: ListField = {
      id: `fld_${uuidv4().slice(0, 8)}`,
      name: name.trim(),
      type,
      order: maxOrder + 1,
      multiple: type === "select" ? multiple : null,
      options: type === "select" ? finalOptions : null,
    }
    onAdd(newField)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Field</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4 py-2">
          <div className="grid gap-1.5">
            <label htmlFor="add-field-name" className="text-sm font-medium">
              Field name
            </label>
            <input
              id="add-field-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (error) setError(null)
              }}
              placeholder="e.g. Place name, Status, Price, Reference link..."
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            {error && <p className="text-xs text-destructive">{error}</p>}
          </div>

          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Field type</span>
            <div className="grid grid-cols-2 gap-2">
              {LIST_FIELD_TYPES.map((meta) => {
                const active = type === meta.type
                return (
                  <button
                    key={meta.type}
                    type="button"
                    onClick={() => setType(meta.type)}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors",
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-foreground hover:bg-muted/60",
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <FieldTypeIcon
                        type={meta.type}
                        multiple={meta.type === "select" ? multiple : undefined}
                        className="h-4 w-4"
                      />
                      <span>{meta.label}</span>
                    </div>
                    <span
                      className={cn(
                        "text-xs leading-snug",
                        active ? "text-primary/80" : "text-muted-foreground",
                      )}
                    >
                      {meta.description}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {type === "select" && (
            <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  Selection mode
                </span>
                <SelectModeSelector multiple={multiple} onChange={setMultiple} />
                <span className="text-[11px] text-muted-foreground">
                  {multiple
                    ? "Allow selecting multiple options per item."
                    : "Allow selecting one option per item (can also be used for Group by)."}
                </span>
              </div>

              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  Options <span className="font-normal text-muted-foreground">(optional — you can also add them later)</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={optionInput}
                    onChange={(e) => setOptionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        e.stopPropagation()
                        addDraftOption()
                      }
                    }}
                    placeholder="Add an option..."
                    className="flex h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  <button
                    type="button"
                    onClick={addDraftOption}
                    disabled={!optionInput.trim()}
                    className="h-8 shrink-0 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
                {draftOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {draftOptions.map((opt) => (
                      <SelectOptionBadge
                        key={opt.id}
                        option={opt}
                        size="sm"
                        onRemove={() =>
                          setDraftOptions((prev) => prev.filter((o) => o.id !== opt.id))
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
            >
              Add Field
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function FieldsManagerModal({
  open,
  onOpenChange,
  fields,
  items,
  onAddField,
  onRenameField,
  onReorderFields,
  onDeleteField,
  onToggleSelectMultiple,
  onSaveSelectOption,
  onDeleteSelectOption,
  onReorderSelectOptions,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  fields: ListField[]
  items: ListItem[]
  onAddField: (field: ListField) => void
  onRenameField: (fieldId: string, name: string) => void
  onReorderFields: (fields: ListField[]) => void
  onDeleteField: (fieldId: string) => void
  onToggleSelectMultiple: (fieldId: string, multiple: boolean) => void
  onSaveSelectOption: (fieldId: string, option: ListSelectOption) => void
  onDeleteSelectOption: (fieldId: string, optionId: string) => void
  onReorderSelectOptions: (fieldId: string, options: ListSelectOption[]) => void
}) {
  const sortedFields = useMemo(
    () => [...fields].sort((a, b) => a.order - b.order),
    [fields],
  )

  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState("")
  const [renameError, setRenameError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [expandedFieldId, setExpandedFieldId] = useState<string | null>(null)
  const [confirmSingleFieldId, setConfirmSingleFieldId] = useState<string | null>(null)
  const [editingOptionState, setEditingOptionState] = useState<{
    fieldId: string
    option: ListSelectOption
  } | null>(null)

  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState("")
  const [newType, setNewType] = useState<ListFieldType>("text")
  const [newMultiple, setNewMultiple] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setRenamingId(null)
      setRenameText("")
      setRenameError(null)
      setConfirmDeleteId(null)
      setConfirmSingleFieldId(null)
      setEditingOptionState(null)
      setShowAddForm(fields.length === 0)
      setNewName("")
      setNewType("text")
      setNewMultiple(false)
      setAddError(null)
    }
  }, [open, fields.length])

  const getValueCount = (field: ListField) => {
    let count = 0
    for (const item of items) {
      const val = sanitizeCustomFieldValue(field, item.custom_fields?.[field.id])
      if (val !== null) count++
    }
    return count
  }

  const getOptionUsageCount = (field: ListField, optionId: string) => {
    let count = 0
    for (const item of items) {
      const ids = getSelectedOptionIds(field, item.custom_fields?.[field.id])
      if (ids.includes(optionId)) count++
    }
    return count
  }

  const handleMove = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta
    if (targetIdx < 0 || targetIdx >= sortedFields.length) return
    const next = [...sortedFields]
    const [moved] = next.splice(index, 1)
    next.splice(targetIdx, 0, moved)
    onReorderFields(next.map((f, idx) => ({ ...f, order: idx })))
  }

  const handleMoveOption = (field: ListField, index: number, delta: -1 | 1) => {
    const opts = field.options ?? []
    const targetIdx = index + delta
    if (targetIdx < 0 || targetIdx >= opts.length) return
    const next = [...opts]
    const [moved] = next.splice(index, 1)
    next.splice(targetIdx, 0, moved)
    onReorderSelectOptions(field.id, next)
  }

  const commitRename = (fieldId: string) => {
    const err = validateFieldName(renameText, fields, fieldId)
    if (err) {
      setRenameError(err)
      return
    }
    onRenameField(fieldId, renameText.trim())
    setRenamingId(null)
    setRenameText("")
    setRenameError(null)
  }

  const handleInlineAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const err = validateFieldName(newName, fields)
    if (err) {
      setAddError(err)
      return
    }
    const maxOrder = fields.reduce((max, f) => Math.max(max, f.order), -1)
    const createdId = `fld_${uuidv4().slice(0, 8)}`
    onAddField({
      id: createdId,
      name: newName.trim(),
      type: newType,
      order: maxOrder + 1,
      multiple: newType === "select" ? newMultiple : null,
      options: newType === "select" ? [] : null,
    })
    if (newType === "select") {
      setExpandedFieldId(createdId)
    }
    setNewName("")
    setNewType("text")
    setNewMultiple(false)
    setAddError(null)
    setShowAddForm(false)
  }

  const editingOptionField = editingOptionState
    ? fields.find((f) => f.id === editingOptionState.fieldId) ?? null
    : null

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-hidden flex flex-col p-0">
          <DialogHeader className="p-4 md:p-5 border-b pb-4">
            <DialogTitle>Fields</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto p-4 md:p-5 flex flex-col gap-3">
            {sortedFields.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-3">
                No fields yet. Add fields like select, text, numbers, dates, links, or images to customize this list.
              </p>
            ) : (
              sortedFields.map((field, index) => {
                const count = getValueCount(field)
                const isRenaming = renamingId === field.id
                const isConfirmingDelete = confirmDeleteId === field.id
                const isSelect = field.type === "select"
                const isExpanded = isSelect && expandedFieldId === field.id
                const isConfirmingSingle = confirmSingleFieldId === field.id
                const options = field.options ?? []
                const multiAffectedCount = isSelect
                  ? countMultiValuedItems(items, field.id)
                  : 0

                return (
                  <div
                    key={field.id}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground">
                        <FieldTypeIcon
                          type={field.type}
                          multiple={field.multiple}
                          className="h-4 w-4"
                        />
                      </div>

                      {isRenaming ? (
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={renameText}
                              onChange={(e) => {
                                setRenameText(e.target.value)
                                if (renameError) setRenameError(null)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault()
                                  commitRename(field.id)
                                } else if (e.key === "Escape") {
                                  e.preventDefault()
                                  setRenamingId(null)
                                  setRenameError(null)
                                }
                              }}
                              className="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2.5 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(field.id)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
                              title="Save name"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(null)
                                setRenameError(null)
                              }}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border hover:bg-muted"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {renameError && (
                            <span className="text-xs text-destructive">{renameError}</span>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{field.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {getFieldTypeDisplayLabel(field)}
                              {isSelect
                                ? ` · ${options.length} ${options.length === 1 ? "option" : "options"}`
                                : ""}
                              {" · "}
                              {count} {count === 1 ? "value" : "values"}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {isSelect && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null)
                                  setConfirmSingleFieldId(null)
                                  setExpandedFieldId(isExpanded ? null : field.id)
                                }}
                                className={cn(
                                  "flex h-7 w-7 items-center justify-center rounded transition-colors",
                                  isExpanded
                                    ? "bg-primary/15 text-primary"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                )}
                                title="Configure select options & mode"
                                aria-label="Configure select options"
                              >
                                <Settings2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => handleMove(index, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                              title="Move up"
                              aria-label="Move field up"
                            >
                              <ChevronUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={index === sortedFields.length - 1}
                              onClick={() => handleMove(index, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                              title="Move down"
                              aria-label="Move field down"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null)
                                setRenamingId(field.id)
                                setRenameText(field.name)
                                setRenameError(null)
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Rename field"
                              aria-label="Rename field"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(null)
                                setConfirmSingleFieldId(null)
                                setConfirmDeleteId(isConfirmingDelete ? null : field.id)
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              title="Delete field"
                              aria-label="Delete field"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="flex flex-col gap-3 border-t border-border/60 pt-2.5">
                        {/* Selection mode toggle */}
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">
                              Selection mode
                            </span>
                            <div className="w-44">
                              <SelectModeSelector
                                compact
                                multiple={Boolean(field.multiple)}
                                onChange={(nextMultiple) => {
                                  if (nextMultiple === Boolean(field.multiple)) return
                                  if (nextMultiple) {
                                    setConfirmSingleFieldId(null)
                                    onToggleSelectMultiple(field.id, true)
                                  } else {
                                    setConfirmSingleFieldId(field.id)
                                  }
                                }}
                              />
                            </div>
                          </div>

                          {isConfirmingSingle && (
                            <div className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs">
                              <div className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {multiAffectedCount > 0 ? (
                                    <>
                                      <strong>
                                        {multiAffectedCount}{" "}
                                        {multiAffectedCount === 1 ? "item has" : "items have"}
                                      </strong>{" "}
                                      multiple options selected. Switching to Single select will keep only the first selected option for each item.
                                    </>
                                  ) : (
                                    "Switch to Single select? Items will only allow one selected option at a time."
                                  )}
                                </span>
                              </div>
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmSingleFieldId(null)}
                                  className="rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onToggleSelectMultiple(field.id, false)
                                    setConfirmSingleFieldId(null)
                                  }}
                                  className="rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                                >
                                  Switch to Single
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Options list */}
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                              Options ({options.length})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingOptionState({
                                  fieldId: field.id,
                                  option: {
                                    id: nanoid(),
                                    name: "",
                                    color: getNextSelectOptionColor(options.length),
                                    icon: "Tag",
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
                            >
                              <Plus className="h-3 w-3" />
                              Add option
                            </button>
                          </div>

                          {options.length === 0 ? (
                            <p className="rounded-md border border-dashed border-border py-2 text-center text-xs text-muted-foreground">
                              No options yet. Add one here or create options while editing items.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {options.map((opt, optIdx) => {
                                const usage = getOptionUsageCount(field, opt.id)
                                return (
                                  <div
                                    key={opt.id}
                                    className="flex items-center gap-2 rounded-md border border-border/70 bg-background/60 px-2 py-1.5"
                                  >
                                    <div
                                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border"
                                      style={{
                                        color: opt.color || "var(--foreground)",
                                        borderColor: opt.color
                                          ? `color-mix(in oklch, ${opt.color} 35%, transparent)`
                                          : "var(--border)",
                                        backgroundColor: opt.color
                                          ? `color-mix(in oklch, ${opt.color} 14%, transparent)`
                                          : "var(--muted)",
                                      }}
                                    >
                                      <SelectOptionIcon name={opt.icon} className="h-3.5 w-3.5" />
                                    </div>
                                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                                      {opt.name}
                                    </span>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      {usage}
                                    </span>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={optIdx === 0}
                                        onClick={() => handleMoveOption(field, optIdx, -1)}
                                        className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                                        title="Move option up"
                                      >
                                        <ChevronUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={optIdx === options.length - 1}
                                        onClick={() => handleMoveOption(field, optIdx, 1)}
                                        className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none"
                                        title="Move option down"
                                      >
                                        <ChevronDown className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingOptionState({
                                            fieldId: field.id,
                                            option: { ...opt },
                                          })
                                        }
                                        className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                        title="Edit option"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {isConfirmingDelete && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs">
                        <span className="text-destructive font-medium">
                          Remove &ldquo;{field.name}&rdquo;? Clears {count}{" "}
                          {count === 1 ? "item value" : "item values"}.
                        </span>
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteField(field.id)
                              setConfirmDeleteId(null)
                              if (expandedFieldId === field.id) setExpandedFieldId(null)
                            }}
                            className="rounded bg-destructive px-2 py-1 text-xs font-medium text-destructive-foreground hover:bg-destructive/90"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })
            )}

            {showAddForm ? (
              <form
                onSubmit={handleInlineAdd}
                className="mt-1 flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    New Field
                  </span>
                  {sortedFields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddForm(false)
                        setAddError(null)
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                <div className="grid gap-1">
                  <input
                    type="text"
                    autoFocus
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value)
                      if (addError) setAddError(null)
                    }}
                    placeholder="Field name (e.g. Place name, Status, Price...)"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  {addError && <p className="text-xs text-destructive">{addError}</p>}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {LIST_FIELD_TYPES.map((meta) => {
                    const active = newType === meta.type
                    return (
                      <button
                        key={meta.type}
                        type="button"
                        onClick={() => setNewType(meta.type)}
                        className={cn(
                          "flex flex-col items-center justify-center gap-1 rounded-md border py-2 px-1 text-xs font-medium transition-colors",
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <FieldTypeIcon
                          type={meta.type}
                          multiple={meta.type === "select" ? newMultiple : undefined}
                          className="h-3.5 w-3.5"
                        />
                        <span>{meta.label}</span>
                      </button>
                    )
                  })}
                </div>

                {newType === "select" && (
                  <div className="grid gap-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Selection mode
                    </span>
                    <SelectModeSelector
                      compact
                      multiple={newMultiple}
                      onChange={setNewMultiple}
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Field
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed p-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <Plus className="h-4 w-4" />
                Add Field
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <SelectOptionEditorDialog
        open={!!editingOptionState && !!editingOptionField}
        onOpenChange={(isOpen) => {
          if (!isOpen) setEditingOptionState(null)
        }}
        fieldName={editingOptionField?.name ?? ""}
        option={editingOptionState?.option ?? null}
        existingOptions={editingOptionField?.options ?? []}
        usageCount={
          editingOptionField && editingOptionState
            ? getOptionUsageCount(editingOptionField, editingOptionState.option.id)
            : 0
        }
        onSave={(savedOpt) => {
          if (editingOptionState) {
            onSaveSelectOption(editingOptionState.fieldId, savedOpt)
          }
        }}
        onDelete={
          editingOptionState
            ? (optionId) => onDeleteSelectOption(editingOptionState.fieldId, optionId)
            : undefined
        }
      />
    </>
  )
}
