import type {
  LinkFieldPreview,
  ListCategory,
  ListField,
  ListFieldType,
  ListFieldValue,
  ListItem,
  ListSelectOption,
  ListSortConfig,
} from "@/lib/types"

export interface ListFieldTypeMeta {
  type: ListFieldType
  label: string
  description: string
  placeholder: string
}

export const LIST_FIELD_TYPES: ListFieldTypeMeta[] = [
  {
    type: "text",
    label: "Text",
    description: "Short notes, labels, or comments",
    placeholder: "Enter text...",
  },
  {
    type: "number",
    label: "Number",
    description: "Quantities, prices, ratings, or counts",
    placeholder: "0",
  },
  {
    type: "select",
    label: "Select",
    description: "Single or multiple custom options with icons & colors",
    placeholder: "Select option...",
  },
  {
    type: "date",
    label: "Date",
    description: "Due dates, milestones, or schedules",
    placeholder: "YYYY-MM-DD",
  },
  {
    type: "link",
    label: "Link",
    description: "Clickable website or reference URL",
    placeholder: "https://example.com",
  },
  {
    type: "image",
    label: "Image",
    description: "Upload a photo or paste an image URL",
    placeholder: "https://...",
  },
]

export const DEFAULT_SELECT_COLORS = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308",
  "#84cc16", "#22c55e", "#14b8a6", "#06b6d4",
  "#3b82f6", "#6366f1", "#8b5cf6", "#a855f7",
  "#d946ef", "#ec4899", "#f43f5e", "#78716c",
]

export function getNextSelectOptionColor(existingCount: number): string {
  return DEFAULT_SELECT_COLORS[existingCount % DEFAULT_SELECT_COLORS.length]
}

export const MIGRATED_CATEGORY_FIELD_ID = "fld_category"

const CUSTOM_COLUMN_PREFIX = "custom:"

export function makeCustomColumnKey(fieldId: string): string {
  return `${CUSTOM_COLUMN_PREFIX}${fieldId}`
}

export function isCustomColumnKey(key: string): boolean {
  return key.startsWith(CUSTOM_COLUMN_PREFIX)
}

export function getCustomFieldId(key: string): string {
  return key.slice(CUSTOM_COLUMN_PREFIX.length)
}

export function isSelectField(field: ListField | undefined | null): field is ListField {
  return !!field && field.type === "select"
}

export function isSingleSelectField(field: ListField | undefined | null): field is ListField {
  return !!field && field.type === "select" && !field.multiple
}

export function isMultiSelectField(field: ListField | undefined | null): field is ListField {
  return !!field && field.type === "select" && Boolean(field.multiple)
}

export function getFieldTypeDisplayLabel(field: ListField): string {
  if (field.type === "select") {
    return field.multiple ? "Multi-select" : "Select"
  }
  const meta = LIST_FIELD_TYPES.find((t) => t.type === field.type)
  return meta ? meta.label : field.type
}

export function getSelectedOptionIds(field: ListField, raw: unknown): string[] {
  if (field.type !== "select" || raw === null || raw === undefined) return []
  const out: string[] = []
  const seen = new Set<string>()
  const push = (candidate: unknown) => {
    if (typeof candidate !== "string") return
    const trimmed = candidate.trim()
    if (!trimmed || seen.has(trimmed)) return
    seen.add(trimmed)
    out.push(trimmed)
  }

  if (Array.isArray(raw)) {
    for (const entry of raw) push(entry)
  } else {
    push(raw)
  }

  if (!field.multiple && out.length > 1) {
    return [out[0]]
  }
  return out
}

export function resolveSelectOptions(
  field: ListField,
  raw: unknown,
): ListSelectOption[] {
  if (field.type !== "select") return []
  const options = field.options ?? []
  if (options.length === 0) return []
  const ids = getSelectedOptionIds(field, raw)
  if (ids.length === 0) return []

  const byId = new Map<string, ListSelectOption>()
  for (const opt of options) byId.set(opt.id, opt)

  const resolved: ListSelectOption[] = []
  const seenIds = new Set<string>()
  for (const id of ids) {
    const match =
      byId.get(id) ||
      options.find((o) => o.name.toLowerCase() === id.toLowerCase())
    if (match && !seenIds.has(match.id)) {
      seenIds.add(match.id)
      resolved.push(match)
    }
  }
  return field.multiple ? resolved : resolved.slice(0, 1)
}

/**
 * Normalizes a user-supplied URL and ensures only http(s) links are allowed,
 * preventing javascript: or data: URL injection.
 */
export function getSafeHref(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim()
  if (!trimmed) return null

  let candidate = trimmed
  if (trimmed.startsWith("//")) {
    candidate = `https:${trimmed}`
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    candidate = `https://${trimmed}`
  }

  try {
    const parsed = new URL(candidate)
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href
    }
    return null
  } catch {
    return null
  }
}

export function formatLinkLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
}

export function formatNumberValue(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return ""
  const num = typeof val === "number" ? val : Number(val)
  if (!Number.isFinite(num)) return ""
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(num)
}

export function normalizeDateValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null
  }
  return `${match[1]}-${match[2]}-${match[3]}`
}

export function formatDateValue(
  val: string | number | string[] | null | undefined,
  alwaysIncludeYear = false,
): string {
  if (Array.isArray(val)) return ""
  const normalized = normalizeDateValue(
    val !== null && val !== undefined ? String(val) : null,
  )
  if (!normalized) return ""
  const [y, m, d] = normalized.split("-").map(Number)
  const dt = new Date(y, m - 1, d)
  if (Number.isNaN(dt.getTime())) return ""
  const includeYear = alwaysIncludeYear || y !== new Date().getFullYear()
  return dt.toLocaleDateString(
    undefined,
    includeYear
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" },
  )
}

export function sanitizeCustomFieldValue(
  fieldOrType: ListField | ListFieldType,
  raw: unknown,
  multipleOverride?: boolean,
): ListFieldValue {
  if (raw === null || raw === undefined) return null

  const type: ListFieldType =
    typeof fieldOrType === "string" ? fieldOrType : fieldOrType.type
  const isMultiple =
    multipleOverride !== undefined
      ? multipleOverride
      : typeof fieldOrType === "string"
        ? false
        : Boolean(fieldOrType.multiple)

  if (type === "select") {
    const out: string[] = []
    const seen = new Set<string>()
    const addStr = (candidate: unknown) => {
      if (typeof candidate !== "string") return
      const trimmed = candidate.trim()
      if (!trimmed || seen.has(trimmed)) return
      seen.add(trimmed)
      out.push(trimmed)
    }

    if (Array.isArray(raw)) {
      for (const entry of raw) addStr(entry)
    } else {
      addStr(raw)
    }

    if (out.length === 0) return null
    return isMultiple ? out : out[0]
  }

  if (type === "number") {
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? raw : null
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim()
      if (!trimmed) return null
      const num = Number(trimmed)
      return Number.isFinite(num) ? num : null
    }
    return null
  }

  if (type === "date") {
    return normalizeDateValue(raw)
  }

  if (typeof raw !== "string" && typeof raw !== "number") return null
  const str = String(raw).trim()
  return str.length > 0 ? str : null
}

export function cleanCustomFields(
  map: Record<string, ListFieldValue> | null | undefined,
  allowedFieldIds?: Set<string>,
): Record<string, ListFieldValue> | null {
  if (!map || typeof map !== "object") return null
  const result: Record<string, ListFieldValue> = {}
  let count = 0

  for (const [key, value] of Object.entries(map)) {
    if (allowedFieldIds && !allowedFieldIds.has(key)) continue
    if (value === null || value === undefined) continue
    if (typeof value === "number") {
      if (!Number.isFinite(value)) continue
      result[key] = value
      count++
    } else if (typeof value === "string") {
      const trimmed = value.trim()
      if (!trimmed) continue
      result[key] = trimmed
      count++
    } else if (Array.isArray(value)) {
      const deduped: string[] = []
      const seen = new Set<string>()
      for (const entry of value) {
        if (typeof entry !== "string") continue
        const trimmed = entry.trim()
        if (!trimmed || seen.has(trimmed)) continue
        seen.add(trimmed)
        deduped.push(trimmed)
      }
      if (deduped.length === 0) continue
      result[key] = deduped
      count++
    }
  }

  return count > 0 ? result : null
}

export function countMultiValuedItems(items: ListItem[], fieldId: string): number {
  let count = 0
  for (const item of items) {
    const val = item.custom_fields?.[fieldId]
    if (Array.isArray(val)) {
      const unique = new Set(
        val
          .filter((v): v is string => typeof v === "string")
          .map((v) => v.trim())
          .filter(Boolean),
      )
      if (unique.size > 1) count++
    }
  }
  return count
}

export function convertSelectFieldValues(
  items: ListItem[],
  fieldId: string,
  toMultiple: boolean,
): ListItem[] {
  return items.map((item) => {
    if (!item.custom_fields || !(fieldId in item.custom_fields)) return item
    const nextVal = sanitizeCustomFieldValue("select", item.custom_fields[fieldId], toMultiple)
    const nextMap: Record<string, ListFieldValue> = { ...item.custom_fields }
    if (nextVal === null) {
      delete nextMap[fieldId]
    } else {
      nextMap[fieldId] = nextVal
    }
    return {
      ...item,
      custom_fields: cleanCustomFields(nextMap),
    }
  })
}

export function removeSelectOptionFromItems(
  items: ListItem[],
  fieldId: string,
  optionId: string,
  multiple: boolean,
): ListItem[] {
  return items.map((item) => {
    if (!item.custom_fields || !(fieldId in item.custom_fields)) return item
    const raw = item.custom_fields[fieldId]
    const nextMap: Record<string, ListFieldValue> = { ...item.custom_fields }
    let changed = false

    if (Array.isArray(raw)) {
      const filtered = raw.filter((id) => id !== optionId)
      if (filtered.length !== raw.length) {
        changed = true
        if (filtered.length === 0) {
          delete nextMap[fieldId]
        } else {
          nextMap[fieldId] = multiple ? filtered : filtered[0]
        }
      }
    } else if (raw === optionId) {
      changed = true
      delete nextMap[fieldId]
    }

    if (!changed) return item
    return {
      ...item,
      custom_fields: cleanCustomFields(nextMap),
    }
  })
}

export function hasLegacyCategories(
  listCategories?: ListCategory[] | null,
  listItems?: ListItem[] | null,
): boolean {
  if (Array.isArray(listCategories) && listCategories.length > 0) {
    return true
  }
  if (Array.isArray(listItems)) {
    return listItems.some(
      (item) =>
        (typeof item.category_id === "string" && item.category_id.trim().length > 0) ||
        (typeof item.category === "string" && item.category.trim().length > 0),
    )
  }
  return false
}

function deterministicOptionId(name: string, existingIds: Set<string>): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32)
  const base = `opt_${slug || "cat"}`
  if (!existingIds.has(base)) return base
  let suffix = 2
  while (existingIds.has(`${base}_${suffix}`)) suffix++
  return `${base}_${suffix}`
}

/**
 * Deterministically and idempotently migrates legacy `list_categories` and
 * `ListItem.category_id` / `ListItem.category` into a removable `"Category"`
 * single-select field in `list_fields`.
 *
 * Lists with no categories and no categorized items are left untouched
 * (no default Category field is created).
 */
export function migrateLegacyListData(input: {
  list_fields?: ListField[] | null
  list_items?: ListItem[] | null
  list_categories?: ListCategory[] | null
}): {
  changed: boolean
  list_fields: ListField[]
  list_items: ListItem[]
  list_categories: null
} {
  const existingFields: ListField[] = Array.isArray(input.list_fields)
    ? input.list_fields.map((f) => ({
        ...f,
        multiple: f.type === "select" ? Boolean(f.multiple) : (f.multiple ?? null),
        options:
          f.type === "select" && Array.isArray(f.options)
            ? f.options.map((o) => ({
                id: o.id,
                name: o.name,
                color: o.color ?? null,
                icon: o.icon ?? null,
              }))
            : (f.options ?? null),
      }))
    : []
  const existingItems: ListItem[] = Array.isArray(input.list_items)
    ? input.list_items.map((item) => ({ ...item }))
    : []
  const legacyCategories = Array.isArray(input.list_categories)
    ? input.list_categories
    : []

  if (!hasLegacyCategories(legacyCategories, existingItems)) {
    return {
      changed: false,
      list_fields: existingFields,
      list_items: existingItems,
      list_categories: null,
    }
  }

  // Locate an existing migrated Category select field if present
  const existingCatFieldIdx = existingFields.findIndex(
    (f) =>
      f.type === "select" &&
      (f.id === MIGRATED_CATEGORY_FIELD_ID ||
        f.name.trim().toLowerCase() === "category"),
  )

  const options: ListSelectOption[] =
    existingCatFieldIdx >= 0 && Array.isArray(existingFields[existingCatFieldIdx].options)
      ? existingFields[existingCatFieldIdx].options!.map((o) => ({ ...o }))
      : []

  const usedOptionIds = new Set(options.map((o) => o.id))

  const findOption = (idOrName?: string | null, fallbackName?: string | null) => {
    const idNeedle = idOrName?.trim()
    const nameNeedle = fallbackName?.trim()
    if (idNeedle) {
      const byId = options.find((o) => o.id === idNeedle)
      if (byId) return byId
    }
    if (nameNeedle) {
      const byName = options.find(
        (o) => o.name.toLowerCase() === nameNeedle.toLowerCase(),
      )
      if (byName) return byName
    }
    if (idNeedle) {
      const byNameFromId = options.find(
        (o) => o.name.toLowerCase() === idNeedle.toLowerCase(),
      )
      if (byNameFromId) return byNameFromId
    }
    return undefined
  }

  for (const cat of legacyCategories) {
    const name = typeof cat?.name === "string" ? cat.name.trim() : ""
    if (!name) continue
    const existing = findOption(cat.id, name)
    if (existing) continue
    const optId =
      typeof cat.id === "string" && cat.id.trim() && !usedOptionIds.has(cat.id.trim())
        ? cat.id.trim()
        : deterministicOptionId(name, usedOptionIds)
    usedOptionIds.add(optId)
    options.push({
      id: optId,
      name,
      color: typeof cat.color === "string" && cat.color ? cat.color : getNextSelectOptionColor(options.length),
      icon: typeof cat.icon === "string" && cat.icon ? cat.icon : "Tag",
    })
  }

  // Ensure any orphan item.category_id / item.category values also become options
  for (const item of existingItems) {
    const rawId = typeof item.category_id === "string" ? item.category_id.trim() : ""
    const rawName = typeof item.category === "string" ? item.category.trim() : ""
    if (!rawId && !rawName) continue
    if (findOption(rawId, rawName)) continue
    const label = rawName || rawId
    const optId =
      rawId && !usedOptionIds.has(rawId)
        ? rawId
        : deterministicOptionId(label, usedOptionIds)
    usedOptionIds.add(optId)
    options.push({
      id: optId,
      name: label,
      color: getNextSelectOptionColor(options.length),
      icon: "Tag",
    })
  }

  let nextFields: ListField[]
  let categoryField: ListField

  if (existingCatFieldIdx >= 0) {
    categoryField = {
      ...existingFields[existingCatFieldIdx],
      options,
    }
    nextFields = existingFields.map((f, idx) =>
      idx === existingCatFieldIdx ? categoryField : f,
    )
  } else {
    const fieldId = existingFields.some((f) => f.id === MIGRATED_CATEGORY_FIELD_ID)
      ? `${MIGRATED_CATEGORY_FIELD_ID}_legacy`
      : MIGRATED_CATEGORY_FIELD_ID
    const fieldName = existingFields.some(
      (f) => f.name.trim().toLowerCase() === "category",
    )
      ? "Category (Migrated)"
      : "Category"

    categoryField = {
      id: fieldId,
      name: fieldName,
      type: "select",
      order: 0,
      multiple: false,
      options,
    }
    const sortedExisting = [...existingFields].sort((a, b) => a.order - b.order)
    nextFields = [categoryField, ...sortedExisting].map((f, idx) => ({
      ...f,
      order: idx,
    }))
  }

  const nextItems: ListItem[] = existingItems.map((item) => {
    const rawId = typeof item.category_id === "string" ? item.category_id.trim() : ""
    const rawName = typeof item.category === "string" ? item.category.trim() : ""
    const matched = rawId || rawName ? findOption(rawId, rawName) : undefined

    const nextCustomMap: Record<string, ListFieldValue> = {
      ...(item.custom_fields || {}),
    }

    if (matched) {
      const existingVal = nextCustomMap[categoryField.id]
      const hasExisting =
        existingVal !== null &&
        existingVal !== undefined &&
        !(typeof existingVal === "string" && !existingVal.trim()) &&
        !(Array.isArray(existingVal) && existingVal.length === 0)

      if (!hasExisting) {
        nextCustomMap[categoryField.id] = categoryField.multiple
          ? [matched.id]
          : matched.id
      }
    }

    return {
      ...item,
      category_id: null,
      category: null,
      custom_fields: cleanCustomFields(nextCustomMap),
    }
  })

  return {
    changed: true,
    list_fields: nextFields,
    list_items: nextItems,
    list_categories: null,
  }
}

function cleanOptionalText(val: unknown): string | null {
  if (typeof val !== "string") return null
  const trimmed = val.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function cleanLinkPreviews(
  map: Record<string, LinkFieldPreview | null | undefined> | null | undefined,
  allowedFieldIds?: Set<string>,
): Record<string, LinkFieldPreview> | null {
  if (!map || typeof map !== "object") return null
  const result: Record<string, LinkFieldPreview> = {}
  let count = 0

  for (const [key, preview] of Object.entries(map)) {
    if (allowedFieldIds && !allowedFieldIds.has(key)) continue
    if (!preview || typeof preview !== "object") continue
    const rawUrl = typeof preview.url === "string" ? preview.url.trim() : ""
    if (!rawUrl) continue

    result[key] = {
      url: rawUrl,
      title: cleanOptionalText(preview.title),
      description: cleanOptionalText(preview.description),
      domain: cleanOptionalText(preview.domain),
      imageUrl: cleanOptionalText(preview.imageUrl),
      fetched_at:
        typeof preview.fetched_at === "number" && Number.isFinite(preview.fetched_at)
          ? preview.fetched_at
          : null,
    }
    count++
  }

  return count > 0 ? result : null
}

export function getMatchingLinkPreview(
  item: ListItem,
  fieldId: string,
): LinkFieldPreview | null {
  const rawFieldUrl = item.custom_fields?.[fieldId]
  if (typeof rawFieldUrl !== "string") return null
  const normalizedFieldUrl = getSafeHref(rawFieldUrl)
  if (!normalizedFieldUrl) return null

  const preview = item.link_previews?.[fieldId]
  if (!preview || typeof preview.url !== "string") return null
  const normalizedPreviewUrl = getSafeHref(preview.url)
  if (!normalizedPreviewUrl || normalizedPreviewUrl !== normalizedFieldUrl) {
    return null
  }

  return preview
}

export function reconcileItemLinkPreviews(
  item: ListItem,
  nextCustomFields: Record<string, ListFieldValue> | null | undefined,
  fields: ListField[],
): Record<string, LinkFieldPreview> | null {
  if (!item.link_previews || !nextCustomFields) return null
  const linkFieldIds = new Set(
    fields.filter((f) => f.type === "link").map((f) => f.id),
  )
  const kept: Record<string, LinkFieldPreview> = {}

  for (const [fieldId, preview] of Object.entries(item.link_previews)) {
    if (!linkFieldIds.has(fieldId) || !preview) continue
    const rawNextUrl = nextCustomFields[fieldId]
    if (typeof rawNextUrl !== "string") continue
    const normalizedNext = getSafeHref(rawNextUrl)
    const normalizedPrev = getSafeHref(preview.url)
    if (normalizedNext && normalizedPrev && normalizedNext === normalizedPrev) {
      kept[fieldId] = preview
    }
  }

  return cleanLinkPreviews(kept, linkFieldIds)
}

export function compareListItems(
  a: ListItem,
  b: ListItem,
  sortKey: string,
  direction: "asc" | "desc",
  fields: ListField[],
): number {
  const dir = direction === "asc" ? 1 : -1

  if (sortKey === "order") {
    return (a.order - b.order) * dir
  }

  if (sortKey === "status") {
    const rankA = a.status === "Done" ? 1 : 0
    const rankB = b.status === "Done" ? 1 : 0
    if (rankA !== rankB) return (rankA - rankB) * dir
    return a.order - b.order
  }

  if (sortKey === "description") {
    const cmp = a.description.localeCompare(b.description, undefined, { sensitivity: "base" })
    if (cmp !== 0) return cmp * dir
    return a.order - b.order
  }

  if (sortKey === "details") {
    const valA = a.details?.trim() || null
    const valB = b.details?.trim() || null
    if (valA === null && valB === null) return a.order - b.order
    if (valA === null) return 1
    if (valB === null) return -1
    const cmp = valA.localeCompare(valB, undefined, { sensitivity: "base" })
    if (cmp !== 0) return cmp * dir
    return a.order - b.order
  }

  if (sortKey === "date_created") {
    const timeA = new Date(a.date_created).getTime()
    const timeB = new Date(b.date_created).getTime()
    if (timeA !== timeB) return (timeA - timeB) * dir
    return a.order - b.order
  }

  if (isCustomColumnKey(sortKey)) {
    const fieldId = getCustomFieldId(sortKey)
    const field = fields.find((f) => f.id === fieldId)
    if (!field) return a.order - b.order

    if (field.type === "select") {
      const optsA = resolveSelectOptions(field, a.custom_fields?.[fieldId])
      const optsB = resolveSelectOptions(field, b.custom_fields?.[fieldId])
      const labelA = optsA.length > 0 ? optsA.map((o) => o.name).join(", ") : null
      const labelB = optsB.length > 0 ? optsB.map((o) => o.name).join(", ") : null
      if (labelA === null && labelB === null) return a.order - b.order
      if (labelA === null) return 1
      if (labelB === null) return -1
      const cmp = labelA.localeCompare(labelB, undefined, { sensitivity: "base" })
      if (cmp !== 0) return cmp * dir
      return a.order - b.order
    }

    const valA = sanitizeCustomFieldValue(field, a.custom_fields?.[fieldId])
    const valB = sanitizeCustomFieldValue(field, b.custom_fields?.[fieldId])

    if (valA === null && valB === null) return a.order - b.order
    if (valA === null) return 1
    if (valB === null) return -1

    if (field.type === "number") {
      const numA = typeof valA === "number" ? valA : Number(valA)
      const numB = typeof valB === "number" ? valB : Number(valB)
      if (numA !== numB) return (numA - numB) * dir
      return a.order - b.order
    }

    if (field.type === "date") {
      const cmp = String(valA).localeCompare(String(valB))
      if (cmp !== 0) return cmp * dir
      return a.order - b.order
    }

    if (field.type === "image") {
      const cmp = String(valA).localeCompare(String(valB), undefined, { sensitivity: "base" })
      if (cmp !== 0) return cmp * dir
      return a.order - b.order
    }

    const cmp = String(valA).localeCompare(String(valB), undefined, { sensitivity: "base" })
    if (cmp !== 0) return cmp * dir
    return a.order - b.order
  }

  return a.order - b.order
}

export const DEFAULT_LIST_SORT: ListSortConfig = {
  key: "order",
  direction: "asc",
}

const BUILTIN_SORT_KEYS = new Set([
  "order",
  "status",
  "description",
  "details",
  "date_created",
])

export function isDefaultListSort(sort?: ListSortConfig | null): boolean {
  if (!sort) return true
  return sort.key === "order" && sort.direction === "asc"
}

/**
 * Validates and normalizes a persisted list_sort value.
 * Returns `null` when unset, invalid, referencing a deleted custom field,
 * or equivalent to default manual order ({ key: "order", direction: "asc" }).
 */
export function normalizeListSort(
  raw: unknown,
  fields?: ListField[] | null,
): ListSortConfig | null {
  if (!raw || typeof raw !== "object") return null
  const candidate = raw as { key?: unknown; direction?: unknown }
  if (typeof candidate.key !== "string" || !candidate.key) return null
  const direction =
    candidate.direction === "desc"
      ? "desc"
      : candidate.direction === "asc"
        ? "asc"
        : null
  if (!direction) return null

  const key = candidate.key
  if (key === "order" && direction === "asc") return null

  if (!BUILTIN_SORT_KEYS.has(key)) {
    if (!isCustomColumnKey(key)) return null
    if (fields) {
      const fieldId = getCustomFieldId(key)
      if (!fields.some((f) => f.id === fieldId)) return null
    }
  }

  return { key, direction }
}

export function getDefaultSortDirection(key: string): "asc" | "desc" {
  if (key === "date_created") return "desc"
  return "asc"
}

export function getSortDirectionLabels(
  key: string,
  field?: ListField,
): { asc: string; desc: string } {
  if (key === "order") {
    return { asc: "Manual order", desc: "Reverse manual" }
  }
  if (key === "status") {
    return { asc: "Open first", desc: "Done first" }
  }
  if (key === "date_created" || field?.type === "date") {
    return { asc: "Oldest → Newest", desc: "Newest → Oldest" }
  }
  if (field?.type === "number") {
    return { asc: "Low → High", desc: "High → Low" }
  }
  return { asc: "A → Z", desc: "Z → A" }
}
