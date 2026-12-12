import type { ListFieldValue, ListItem, Task } from "@/lib/types"
import { migrateLegacyListData, normalizeListSort } from "@/lib/list-field-utils"

/**
 * Builds an identical copy of a task or note with a `[DUP] ` description prefix,
 * fresh IDs (for the object and any list items), and cleared external/public links.
 * Nullable fields are explicitly normalized to `null` (never `undefined`) for Firestore sync.
 */
export function buildDuplicatedTask(source: Task, defaultUrgencyId = "u_low"): Task {
  const plain: Task =
    typeof (source as unknown as { toJSON?: () => Task }).toJSON === "function"
      ? (source as unknown as { toJSON: () => Task }).toJSON()
      : source

  const isNote = plain.type === "note"

  const migrated = plain.is_list
    ? migrateLegacyListData({
        list_fields: plain.list_fields,
        list_items: plain.list_items,
        list_categories: plain.list_categories,
      })
    : null

  const sourceListItems = migrated ? migrated.list_items : plain.list_items
  const sourceListFields = migrated ? migrated.list_fields : plain.list_fields

  const duplicatedListItems: ListItem[] | null = Array.isArray(sourceListItems)
    ? sourceListItems.map((item) => ({
        id: crypto.randomUUID(),
        description: item.description,
        status: item.status === "Done" ? "Done" : "Open",
        order: typeof item.order === "number" ? item.order : 0,
        date_created: item.date_created,
        category_id: null,
        category: null,
        details: item.details ?? null,
        custom_fields: item.custom_fields
          ? (JSON.parse(JSON.stringify(item.custom_fields)) as Record<string, ListFieldValue>)
          : null,
        link_previews: item.link_previews
          ? (JSON.parse(JSON.stringify(item.link_previews)) as ListItem["link_previews"])
          : null,
      }))
    : null

  return {
    id: crypto.randomUUID(),
    type: plain.type ?? "task",
    icon: plain.icon ?? null,
    color: plain.color ?? null,
    description: plain.description ? `[DUP] ${plain.description}` : "[DUP]",
    details: plain.details ?? null,
    date_created: new Date().toISOString(),
    updated_at: Date.now(),
    show_on: plain.show_on ?? null,
    action_date: plain.action_date ?? null,
    project_id: plain.project_id ?? null,
    person_id: plain.person_id ?? null,
    context_ids: [...(plain.context_ids ?? [])],
    tag_ids: [...(plain.tag_ids ?? [])],
    processed: isNote ? true : Boolean(plain.processed),
    status: plain.status === "Done" ? "Done" : "Open",
    urgency_id: plain.urgency_id || defaultUrgencyId,
    archived: Boolean(plain.archived),
    google_event_id: null,
    bookmarked: Boolean(plain.bookmarked),
    order: typeof plain.order === "number" ? plain.order : 0,
    is_list: plain.is_list ?? null,
    list_items: duplicatedListItems,
    list_categories: null,
    list_fields: Array.isArray(sourceListFields)
      ? JSON.parse(JSON.stringify(sourceListFields))
      : null,
    list_sort: plain.is_list
      ? normalizeListSort(plain.list_sort, sourceListFields)
      : null,
    is_public: false,
    public_id: null,
  }
}
