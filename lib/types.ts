export interface UrgencyLevel {
  id: string
  name: string
  color: string
  order: number
}

export type ProjectStatus = "Ongoing" | "Closed"

export type ListFieldType = "text" | "number" | "link" | "image" | "date" | "select"

export interface ListSelectOption {
  id: string
  name: string
  color?: string | null
  icon?: string | null
}

export type ListFieldValue = string | number | string[] | null

export interface ListField {
  id: string
  name: string
  type: ListFieldType
  order: number
  /** Only meaningful when type = "select". false/null = single select, true = multi-select */
  multiple?: boolean | null
  /** Selectable options for type = "select" */
  options?: ListSelectOption[] | null
}

export interface ListSortConfig {
  key: string
  direction: "asc" | "desc"
}

export interface LinkFieldPreview {
  url: string
  title?: string | null
  description?: string | null
  domain?: string | null
  imageUrl?: string | null
  fetched_at?: number | null
}

export interface ListItem {
  id: string
  description: string
  status: "Open" | "Done"
  order: number
  date_created: string
  /** @deprecated Migrated into a removable "Category" select field in list_fields */
  category_id?: string | null
  /** @deprecated Migrated into a removable "Category" select field in list_fields */
  category?: string | null
  details?: string | null
  custom_fields?: Record<string, ListFieldValue> | null
  /** Cached link preview metadata keyed by ListField.id (for link-type fields) */
  link_previews?: Record<string, LinkFieldPreview | null> | null
}

// The unified object can be a task or a note. Both kinds always carry
// context_ids and tag_ids so conversion between them stays lossless.
export type ObjectType = "task" | "note"

/** @deprecated Alias kept for backward compatibility; use ListSelectOption */
export type ListCategory = ListSelectOption

export interface AppObject {
  id: string
  type?: ObjectType
  description: string
  details?: string | null
  date_created: string
  updated_at?: number
  show_on?: string | null
  action_date?: string | null
  project_id?: string | null
  person_id?: string | null
  context_ids: string[]
  tag_ids?: string[]
  processed: boolean
  status: "Open" | "Done"
  urgency_id: string
  archived?: boolean
  google_event_id?: string | null
  bookmarked?: boolean
  icon?: string | null
  color?: string | null
  order?: number
  /** When true the details editor is replaced by a list of ListItems */
  is_list?: boolean | null
  /** The list items. Only meaningful when is_list = true */
  list_items?: ListItem[] | null
  /** The list categories. Only meaningful when is_list = true */
  list_categories?: ListCategory[] | null
  /** Custom field definitions for this list database. Only meaningful when is_list = true */
  list_fields?: ListField[] | null
  /** Persisted sort order for list items. Only meaningful when is_list = true */
  list_sort?: ListSortConfig | null
  /** When true, anyone with the link can view this task/note read-only */
  is_public?: boolean | null
  /** Unguessable random slug for the public URL (/p/<public_id>) */
  public_id?: string | null
}

// `Task` remains the name used across the app; it is now an alias of the
// unified object type so existing imports keep working.
export type Task = AppObject

export interface Project {
  id: string
  name: string
  details?: string | null
  status: ProjectStatus
  updated_at?: number
  linked_person_id?: string | null
  icon?: string | null
  color?: string | null
  background_image?: string | null
  order_dependent?: boolean
  order?: number
  default_context_ids?: string[]
}

export interface Person {
  id: string
  name: string
  initials: string
  color: string
  linked_uid?: string | null
  linked_email?: string | null
  pending_invite_email?: string | null
}

export interface Context {
  id: string
  name: string
  icon: string
  color: string
  order?: number
}

export interface Tag {
  id: string
  name: string
  icon: string
  color: string
}

export interface SavedView {
  id: string
  name: string
  icon: string
  color: string
  // The configuration
  context_ids: string[]
  project_id?: string | null
  person_id?: string | null
  show_status: "all" | "open" | "done"
  is_grouped_by_project: boolean
  show_hidden_by_show_on: boolean
  sort_key: string
  sort_direction: "asc" | "desc"
  filter_mode?: "and" | "or"
  date_created: string
  order: number
}

export type ViewKey =
  | "home"
  | "inbox"
  | "all"
  | "contexts"
  | "persons"
  | "projects"
  | "settings"
  | "saved-view"
  | "today"
  | "notes"
  | "bookmarks"
  | "tags"
