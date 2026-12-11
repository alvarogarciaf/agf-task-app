import "server-only";
import { randomUUID } from "crypto";
import {
  firestoreGet,
  firestoreList,
  firestoreUpsertWithServerTimestamp,
} from "@/lib/firebase/admin-rest";
import type {
  AppObject,
  Context,
  ListCategory,
  ListField,
  ListFieldType,
  ListItem,
  ObjectType,
  Person,
  Project,
  ProjectStatus,
  SavedView,
  Tag,
  UrgencyLevel,
} from "@/lib/types";
import { isTaskHiddenOnlyByShowOn } from "@/lib/show-on-filter";
import {
  cleanCustomFields,
  reconcileItemLinkPreviews,
  sanitizeCustomFieldValue,
} from "@/lib/list-field-utils";

function isTaskForTodaySection(
  task: { status: string; action_date?: string | null },
  filter: "today_only" | "today_and_overdue",
  todayStr: string
): boolean {
  if (task.status === "Done" || !task.action_date) return false;
  const taskDateStr = task.action_date.slice(0, 10);
  if (filter === "today_and_overdue") {
    return taskDateStr <= todayStr;
  }
  return taskDateStr === todayStr;
}

export type SyncCollectionName =
  | "tasks"
  | "projects"
  | "persons"
  | "contexts"
  | "tags"
  | "urgencies"
  | "saved_views";

/**
 * Recursively replaces `undefined` with `null` so Firestore REST writes and
 * RxDB replication never encounter undefined values.
 */
function cleanUndefined<T>(value: T): T {
  if (value === undefined) return null as unknown as T;
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value.map((item) => cleanUndefined(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = cleanUndefined(v);
  }
  return out as T;
}

/**
 * Normalize YYYY-MM-DD or ISO date string into the UTC-midnight ISO format
 * used across Tasker AGF (`dateInputToIso`).
 */
export function normalizeDateValue(input?: string | null): string | null {
  if (input === undefined || input === null) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00.000Z`).toISOString();
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date value: "${input}". Expected YYYY-MM-DD or ISO-8601 date string.`);
  }
  return parsed.toISOString();
}

function stripReplicationMeta<T extends { id: string }>(
  id: string,
  raw: Record<string, any>
): T {
  const { _deleted, serverTimestamp, ...rest } = raw;
  return { id, ...rest } as T;
}

async function listCollection<T extends { id: string }>(
  uid: string,
  col: SyncCollectionName
): Promise<T[]> {
  const docs = await firestoreList(`users/${uid}/${col}`);
  const items: T[] = [];
  for (const doc of docs) {
    const data = doc.data();
    if (!data || data._deleted === true) continue;
    items.push(stripReplicationMeta<T>(doc.id, data));
  }
  return items;
}

async function getRawDoc(
  uid: string,
  col: SyncCollectionName,
  id: string
): Promise<Record<string, any> | null> {
  const doc = await firestoreGet(`users/${uid}/${col}/${id}`);
  if (!doc.exists) return null;
  const data = doc.data();
  if (!data || data._deleted === true) return null;
  return data;
}

async function writeRxDoc(
  uid: string,
  col: SyncCollectionName,
  id: string,
  docFields: Record<string, unknown>,
  deleted: boolean = false
): Promise<void> {
  const { id: _stripId, serverTimestamp: _stripTs, ...rest } = docFields as Record<string, any>;
  const cleaned = cleanUndefined({
    ...rest,
    _deleted: deleted,
  });
  await firestoreUpsertWithServerTimestamp(`users/${uid}/${col}/${id}`, cleaned);
}

// ── Reference Collections ───────────────────────────────────────────────

export async function listProjects(uid: string): Promise<Project[]> {
  const projects = await listCollection<Project>(uid, "projects");
  return projects.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function listContexts(uid: string): Promise<Context[]> {
  const contexts = await listCollection<Context>(uid, "contexts");
  return contexts.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function listTags(uid: string): Promise<Tag[]> {
  const tags = await listCollection<Tag>(uid, "tags");
  return tags.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listPersons(uid: string): Promise<Person[]> {
  const persons = await listCollection<Person>(uid, "persons");
  return persons.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listUrgencies(uid: string): Promise<UrgencyLevel[]> {
  const urgencies = await listCollection<UrgencyLevel>(uid, "urgencies");
  return urgencies.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function listSavedViews(uid: string): Promise<SavedView[]> {
  const views = await listCollection<SavedView>(uid, "saved_views");
  return views.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function listAllTasks(uid: string): Promise<AppObject[]> {
  const tasks = await listCollection<AppObject>(uid, "tasks");
  return tasks.sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
}

export interface WorkspaceRefs {
  projects: Project[];
  contexts: Context[];
  tags: Tag[];
  persons: Person[];
  urgencies: UrgencyLevel[];
}

export async function loadWorkspaceRefs(uid: string): Promise<WorkspaceRefs> {
  const [projects, contexts, tags, persons, urgencies] = await Promise.all([
    listProjects(uid),
    listContexts(uid),
    listTags(uid),
    listPersons(uid),
    listUrgencies(uid),
  ]);
  return { projects, contexts, tags, persons, urgencies };
}

function matchByIdOrName<T extends { id: string; name: string }>(
  items: T[],
  idOrName: string,
  entityLabel: string
): T {
  const needle = idOrName.trim();
  const byId = items.find((i) => i.id === needle);
  if (byId) return byId;
  const lower = needle.toLowerCase();
  const exact = items.find((i) => i.name.toLowerCase() === lower);
  if (exact) return exact;
  const partial = items.filter((i) => i.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  const available = items.map((i) => `${i.name} (${i.id})`).join(", ");
  throw new Error(
    `Could not uniquely match ${entityLabel} "${idOrName}". Available ${entityLabel}s: ${available || "none"}`
  );
}

export function resolveDefaultUrgencyId(urgencies: UrgencyLevel[]): string {
  const medium =
    urgencies.find((u) => u.id === "u_medium") ||
    urgencies.find((u) => u.name.toLowerCase() === "medium");
  if (medium) return medium.id;
  if (urgencies.length > 0) {
    return urgencies[Math.floor(urgencies.length / 2)].id;
  }
  return "u_medium";
}

export interface EnrichedItem extends AppObject {
  project_name?: string | null;
  person_name?: string | null;
  urgency_name?: string | null;
  context_names?: string[];
  tag_names?: string[];
}

export function enrichItem(item: AppObject, refs: WorkspaceRefs): EnrichedItem {
  const project = item.project_id ? refs.projects.find((p) => p.id === item.project_id) : null;
  const person = item.person_id ? refs.persons.find((p) => p.id === item.person_id) : null;
  const urgency = refs.urgencies.find((u) => u.id === item.urgency_id);
  const contextNames = (item.context_ids || [])
    .map((cid) => refs.contexts.find((c) => c.id === cid)?.name)
    .filter((n): n is string => Boolean(n));
  const tagNames = (item.tag_ids || [])
    .map((tid) => refs.tags.find((t) => t.id === tid)?.name)
    .filter((n): n is string => Boolean(n));

  return {
    ...item,
    type: item.type ?? "task",
    project_name: project?.name ?? null,
    person_name: person?.name ?? null,
    urgency_name: urgency?.name ?? null,
    context_names: contextNames,
    tag_names: tagNames,
  };
}

// ── Queries ─────────────────────────────────────────────────────────────

export async function getWorkspaceOverview(uid: string, todayStr?: string) {
  const [refs, items, savedViews] = await Promise.all([
    loadWorkspaceRefs(uid),
    listAllTasks(uid),
    listSavedViews(uid),
  ]);

  const effectiveToday = todayStr || new Date().toISOString().slice(0, 10);
  const activeItems = items.filter((t) => !t.archived);
  const tasks = activeItems.filter((t) => (t.type ?? "task") === "task");
  const notes = activeItems.filter((t) => t.type === "note");
  const openTasks = tasks.filter((t) => t.status === "Open");
  const inboxCount = openTasks.filter((t) => !t.processed).length;
  const todayDueCount = openTasks.filter((t) =>
    isTaskForTodaySection(t, "today_only", effectiveToday)
  ).length;
  const todayAndOverdueCount = openTasks.filter((t) =>
    isTaskForTodaySection(t, "today_and_overdue", effectiveToday)
  ).length;
  const listCount = activeItems.filter((t) => t.is_list === true).length;

  return {
    summary: {
      total_active_tasks: tasks.length,
      open_tasks: openTasks.length,
      inbox_tasks: inboxCount,
      due_today: todayDueCount,
      due_today_or_overdue: todayAndOverdueCount,
      notes: notes.length,
      lists: listCount,
      archived_items: items.length - activeItems.length,
    },
    projects: refs.projects.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      linked_person_id: p.linked_person_id ?? null,
      order_dependent: p.order_dependent ?? false,
    })),
    contexts: refs.contexts.map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color })),
    tags: refs.tags.map((t) => ({ id: t.id, name: t.name, icon: t.icon, color: t.color })),
    persons: refs.persons.map((p) => ({ id: p.id, name: p.name, initials: p.initials })),
    urgencies: refs.urgencies.map((u) => ({ id: u.id, name: u.name, order: u.order })),
    saved_views: savedViews.map((v) => ({ id: v.id, name: v.name })),
  };
}

export interface QueryItemsFilter {
  type?: "task" | "note" | "all";
  status?: "Open" | "Done" | "all";
  processed?: boolean;
  archived?: boolean;
  bookmarked?: boolean;
  is_list?: boolean;
  project?: string;
  context?: string;
  tag?: string;
  person?: string;
  urgency?: string;
  search?: string;
  due_before?: string;
  due_after?: string;
  include_hidden_by_show_on?: boolean;
  limit?: number;
}

export async function queryItems(uid: string, filter: QueryItemsFilter = {}): Promise<EnrichedItem[]> {
  const [refs, allItems] = await Promise.all([loadWorkspaceRefs(uid), listAllTasks(uid)]);

  const projectId = filter.project
    ? matchByIdOrName(refs.projects, filter.project, "project").id
    : undefined;
  const contextId = filter.context
    ? matchByIdOrName(refs.contexts, filter.context, "context").id
    : undefined;
  const tagId = filter.tag ? matchByIdOrName(refs.tags, filter.tag, "tag").id : undefined;
  const personId = filter.person
    ? matchByIdOrName(refs.persons, filter.person, "person").id
    : undefined;
  const urgencyId = filter.urgency
    ? matchByIdOrName(refs.urgencies, filter.urgency, "urgency").id
    : undefined;

  const searchLower = filter.search?.trim().toLowerCase();
  const dueBefore = filter.due_before?.slice(0, 10);
  const dueAfter = filter.due_after?.slice(0, 10);

  let results = allItems.filter((item) => {
    const itemType: ObjectType = item.type ?? "task";
    if (filter.type && filter.type !== "all" && itemType !== filter.type) return false;

    const archivedVal = Boolean(item.archived);
    if (filter.archived !== undefined) {
      if (archivedVal !== filter.archived) return false;
    } else if (archivedVal) {
      return false; // Exclude archived by default
    }

    if (filter.status && filter.status !== "all" && item.status !== filter.status) return false;
    if (filter.processed !== undefined && Boolean(item.processed) !== filter.processed) return false;
    if (filter.bookmarked !== undefined && Boolean(item.bookmarked) !== filter.bookmarked) return false;
    if (filter.is_list !== undefined && Boolean(item.is_list) !== filter.is_list) return false;

    if (projectId && item.project_id !== projectId) return false;
    if (contextId && !(item.context_ids || []).includes(contextId)) return false;
    if (tagId && !(item.tag_ids || []).includes(tagId)) return false;
    if (personId && item.person_id !== personId) return false;
    if (urgencyId && item.urgency_id !== urgencyId) return false;

    if (!filter.include_hidden_by_show_on && itemType === "task" && isTaskHiddenOnlyByShowOn(item)) {
      return false;
    }

    if (dueBefore) {
      if (!item.action_date || item.action_date.slice(0, 10) > dueBefore) return false;
    }
    if (dueAfter) {
      if (!item.action_date || item.action_date.slice(0, 10) < dueAfter) return false;
    }

    if (searchLower) {
      const inDesc = item.description.toLowerCase().includes(searchLower);
      const inDetails = (item.details || "").toLowerCase().includes(searchLower);
      const inListItems = (item.list_items || []).some(
        (li) =>
          li.description.toLowerCase().includes(searchLower) ||
          (li.details || "").toLowerCase().includes(searchLower)
      );
      if (!inDesc && !inDetails && !inListItems) return false;
    }

    return true;
  });

  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  results = results.slice(0, limit);
  return results.map((item) => enrichItem(item, refs));
}

export async function getTodayItems(
  uid: string,
  options: { include_overdue?: boolean; date?: string } = {}
): Promise<EnrichedItem[]> {
  const [refs, allItems] = await Promise.all([loadWorkspaceRefs(uid), listAllTasks(uid)]);
  const todayStr = options.date?.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const mode = options.include_overdue === false ? "today_only" : "today_and_overdue";

  const matched = allItems.filter(
    (t) =>
      !t.archived &&
      (t.type ?? "task") === "task" &&
      isTaskForTodaySection(t, mode, todayStr)
  );

  // Sort by action_date ascending, then urgency order ascending
  const urgencyOrder = new Map(refs.urgencies.map((u) => [u.id, u.order]));
  matched.sort((a, b) => {
    const da = (a.action_date || "").slice(0, 10);
    const db = (b.action_date || "").slice(0, 10);
    if (da !== db) return da.localeCompare(db);
    return (urgencyOrder.get(a.urgency_id) ?? 99) - (urgencyOrder.get(b.urgency_id) ?? 99);
  });

  return matched.map((item) => enrichItem(item, refs));
}

export async function getItemById(uid: string, id: string): Promise<EnrichedItem | null> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", id)]);
  if (!raw) return null;
  const item = stripReplicationMeta<AppObject>(id, raw);
  return enrichItem(item, refs);
}

// ── Create / Update / Delete Tasks & Notes ──────────────────────────────

function resolveCustomFieldsInput(
  rawMap: Record<string, string | number | null> | null | undefined,
  listFields: ListField[],
  existingCustomFields?: Record<string, string | number | null> | null,
  merge: boolean = false
): Record<string, string | number | null> | null {
  if (rawMap === null) return null;
  if (rawMap === undefined) return merge ? (existingCustomFields ?? null) : null;

  const allowedFieldIds = new Set(listFields.map((f) => f.id));
  const next: Record<string, string | number | null> =
    merge && existingCustomFields ? { ...existingCustomFields } : {};

  for (const [key, rawVal] of Object.entries(rawMap)) {
    const trimmedKey = key.trim();
    const field =
      listFields.find((f) => f.id === trimmedKey) ||
      listFields.find((f) => f.name.toLowerCase() === trimmedKey.toLowerCase());
    if (!field) {
      const available = listFields.map((f) => `${f.name} (${f.type}, id=${f.id})`).join(", ");
      throw new Error(
        `Unknown custom column "${key}". Defined columns on this list: ${
          available || "none (define columns via list_fields or add_list_fields first)"
        }`
      );
    }
    next[field.id] = sanitizeCustomFieldValue(field.type, rawVal);
  }

  return cleanCustomFields(next, allowedFieldIds);
}

export interface CreateItemInput {
  type?: ObjectType;
  description: string;
  details?: string | null;
  action_date?: string | null;
  show_on?: string | null;
  project?: string | null;
  contexts?: string[];
  tags?: string[];
  person?: string | null;
  urgency?: string | null;
  processed?: boolean;
  bookmarked?: boolean;
  icon?: string | null;
  color?: string | null;
  is_list?: boolean;
  list_fields?: Array<{
    name: string;
    type: ListFieldType;
  }>;
  list_categories?: Array<{
    name: string;
    color?: string | null;
    icon?: string | null;
  }>;
  list_items?: Array<{
    description: string;
    details?: string | null;
    category?: string | null;
    status?: "Open" | "Done";
    custom_fields?: Record<string, string | number | null>;
  }>;
}

export async function createItem(uid: string, input: CreateItemInput): Promise<EnrichedItem> {
  const refs = await loadWorkspaceRefs(uid);
  const type: ObjectType = input.type ?? "task";
  const isNote = type === "note";

  const projectObj = input.project
    ? matchByIdOrName(refs.projects, input.project, "project")
    : null;
  const personObj = input.person
    ? matchByIdOrName(refs.persons, input.person, "person")
    : null;
  const urgencyId = input.urgency
    ? matchByIdOrName(refs.urgencies, input.urgency, "urgency").id
    : resolveDefaultUrgencyId(refs.urgencies);

  let contextIds = (input.contexts || []).map(
    (c) => matchByIdOrName(refs.contexts, c, "context").id
  );
  // Apply project default contexts if none explicitly provided
  if (contextIds.length === 0 && projectObj?.default_context_ids?.length) {
    contextIds = [...projectObj.default_context_ids];
  }
  const tagIds = (input.tags || []).map((t) => matchByIdOrName(refs.tags, t, "tag").id);

  // If project has a linked person and no person was passed, inherit it
  const finalPersonId = personObj?.id ?? projectObj?.linked_person_id ?? null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const id = randomUUID();

  const hasListData =
    (input.list_items && input.list_items.length > 0) ||
    (input.list_fields && input.list_fields.length > 0) ||
    (input.list_categories && input.list_categories.length > 0);
  const isList = input.is_list ?? (hasListData ? true : null);
  let listItems: ListItem[] | null = null;
  let listCategories: ListCategory[] | null = null;
  let listFields: ListField[] | null = null;

  if (isList) {
    // 1. Build custom column definitions
    const builtFields: ListField[] = [];
    const seenFieldNames = new Set<string>();
    for (const f of input.list_fields || []) {
      const name = f.name.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenFieldNames.has(key)) continue;
      seenFieldNames.add(key);
      builtFields.push({
        id: randomUUID(),
        name,
        type: f.type,
        order: builtFields.length,
      });
    }
    listFields = builtFields;

    // 2. Seed explicit categories first (preserving optional color/icon)
    const categoryMap = new Map<string, ListCategory>();
    for (const c of input.list_categories || []) {
      const name = c.name.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (categoryMap.has(key)) continue;
      const cat: ListCategory = { id: randomUUID(), name };
      if (c.color) cat.color = c.color;
      if (c.icon) cat.icon = c.icon;
      categoryMap.set(key, cat);
    }

    // 3. Build list items and resolve categories + custom column values by name or ID
    listItems = (input.list_items || []).map((li, idx) => {
      let categoryId: string | null = null;
      let categoryName: string | null = null;
      if (li.category && li.category.trim()) {
        const key = li.category.trim().toLowerCase();
        let cat = categoryMap.get(key);
        if (!cat) {
          cat = { id: randomUUID(), name: li.category.trim() };
          categoryMap.set(key, cat);
        }
        categoryId = cat.id;
        categoryName = cat.name;
      }
      const customFields = resolveCustomFieldsInput(li.custom_fields, builtFields);
      return {
        id: randomUUID(),
        description: li.description.trim(),
        status: li.status ?? "Open",
        order: idx,
        date_created: nowIso,
        category_id: categoryId,
        category: categoryName,
        details: li.details ?? null,
        custom_fields: customFields,
        link_previews: null,
      };
    });
    listCategories = categoryMap.size > 0 ? Array.from(categoryMap.values()) : [];
  }

  const newDoc: AppObject = {
    id,
    type,
    description: input.description.trim(),
    details: input.details ?? null,
    date_created: nowIso,
    updated_at: nowMs,
    show_on: normalizeDateValue(input.show_on),
    action_date: normalizeDateValue(input.action_date),
    project_id: projectObj?.id ?? null,
    person_id: finalPersonId,
    context_ids: contextIds,
    tag_ids: tagIds,
    processed: isNote ? true : (input.processed ?? false),
    status: "Open",
    urgency_id: urgencyId,
    archived: false,
    google_event_id: null,
    bookmarked: input.bookmarked ?? false,
    icon: input.icon ?? null,
    color: input.color ?? null,
    order: 0,
    is_list: isList,
    list_items: listItems,
    list_categories: listCategories,
    list_fields: isList ? listFields : null,
    is_public: false,
    public_id: null,
  };

  await writeRxDoc(uid, "tasks", id, newDoc as unknown as Record<string, unknown>, false);
  return enrichItem(newDoc, refs);
}

export interface UpdateItemInput {
  id: string;
  type?: ObjectType;
  description?: string;
  details?: string | null;
  status?: "Open" | "Done";
  action_date?: string | null;
  show_on?: string | null;
  project?: string | null;
  contexts?: string[];
  tags?: string[];
  person?: string | null;
  urgency?: string;
  processed?: boolean;
  archived?: boolean;
  bookmarked?: boolean;
  icon?: string | null;
  color?: string | null;
  is_list?: boolean | null;
}

export async function updateItem(uid: string, input: UpdateItemInput): Promise<EnrichedItem> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", input.id)]);
  if (!raw) {
    throw new Error(`Item not found: ${input.id}`);
  }
  const existing = stripReplicationMeta<AppObject>(input.id, raw);
  const updated: AppObject = { ...existing };

  if (input.type !== undefined) updated.type = input.type;
  if (input.description !== undefined) updated.description = input.description.trim();
  if (input.details !== undefined) updated.details = input.details;
  if (input.status !== undefined) updated.status = input.status;
  if (input.action_date !== undefined) updated.action_date = normalizeDateValue(input.action_date);
  if (input.show_on !== undefined) updated.show_on = normalizeDateValue(input.show_on);

  if (input.project !== undefined) {
    updated.project_id = input.project
      ? matchByIdOrName(refs.projects, input.project, "project").id
      : null;
  }
  if (input.person !== undefined) {
    updated.person_id = input.person
      ? matchByIdOrName(refs.persons, input.person, "person").id
      : null;
  }
  if (input.contexts !== undefined) {
    updated.context_ids = input.contexts.map(
      (c) => matchByIdOrName(refs.contexts, c, "context").id
    );
  }
  if (input.tags !== undefined) {
    updated.tag_ids = input.tags.map((t) => matchByIdOrName(refs.tags, t, "tag").id);
  }
  if (input.urgency !== undefined) {
    updated.urgency_id = matchByIdOrName(refs.urgencies, input.urgency, "urgency").id;
  }
  if (input.processed !== undefined) updated.processed = input.processed;
  if (input.archived !== undefined) updated.archived = input.archived;
  if (input.bookmarked !== undefined) updated.bookmarked = input.bookmarked;
  if (input.icon !== undefined) updated.icon = input.icon;
  if (input.color !== undefined) updated.color = input.color;
  if (input.is_list !== undefined) {
    updated.is_list = input.is_list;
    if (input.is_list && !updated.list_items) {
      updated.list_items = [];
    }
    if (input.is_list && !updated.list_categories) {
      updated.list_categories = [];
    }
    if (input.is_list && !updated.list_fields) {
      updated.list_fields = [];
    }
  }

  updated.updated_at = Date.now();
  await writeRxDoc(uid, "tasks", input.id, updated as unknown as Record<string, unknown>, false);
  return enrichItem(updated, refs);
}

export async function deleteItem(uid: string, id: string): Promise<{ deleted: true; id: string }> {
  const raw = await getRawDoc(uid, "tasks", id);
  if (!raw) {
    throw new Error(`Item not found: ${id}`);
  }
  const existing = stripReplicationMeta<AppObject>(id, raw);
  existing.updated_at = Date.now();
  await writeRxDoc(uid, "tasks", id, existing as unknown as Record<string, unknown>, true);
  return { deleted: true, id };
}

// ── List Column (Custom Field) Operations ───────────────────────────────

export async function addListFields(
  uid: string,
  taskId: string,
  fieldsToAdd: Array<{ name: string; type: ListFieldType }>
): Promise<{ item: EnrichedItem; added: ListField[] }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listFields: ListField[] = Array.isArray(existing.list_fields)
    ? [...existing.list_fields]
    : [];
  let nextOrder = listFields.reduce((max, f) => Math.max(max, f.order ?? -1), -1) + 1;
  const added: ListField[] = [];

  for (const entry of fieldsToAdd) {
    const name = entry.name.trim();
    if (!name) continue;
    const duplicate = listFields.find((f) => f.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      throw new Error(
        `A column named "${duplicate.name}" already exists on "${existing.description}" (id=${duplicate.id}, type=${duplicate.type}).`
      );
    }
    const newField: ListField = {
      id: randomUUID(),
      name,
      type: entry.type,
      order: nextOrder++,
    };
    listFields.push(newField);
    added.push(newField);
  }

  const updated: AppObject = {
    ...existing,
    is_list: true,
    list_fields: listFields,
    list_items: existing.list_items ?? [],
    list_categories: existing.list_categories ?? [],
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), added };
}

export async function updateListField(
  uid: string,
  taskId: string,
  fieldIdOrName: string,
  patch: { name?: string; type?: ListFieldType; order?: number }
): Promise<{ item: EnrichedItem; updated_field: ListField }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listFields: ListField[] = Array.isArray(existing.list_fields)
    ? existing.list_fields.map((f) => ({ ...f }))
    : [];
  const needle = fieldIdOrName.trim();
  const idx = listFields.findIndex(
    (f) => f.id === needle || f.name.toLowerCase() === needle.toLowerCase()
  );
  if (idx === -1) {
    const available = listFields.map((f) => `${f.name} (${f.id})`).join(", ");
    throw new Error(
      `Column "${fieldIdOrName}" not found on "${existing.description}". Available: ${available || "none"}`
    );
  }

  const target = listFields[idx];
  const prevType = target.type;
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) throw new Error("Column name cannot be empty.");
    const conflict = listFields.find(
      (f, i) => i !== idx && f.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (conflict) throw new Error(`Column name "${trimmed}" already exists.`);
    target.name = trimmed;
  }
  if (patch.type !== undefined) target.type = patch.type;
  if (patch.order !== undefined) target.order = patch.order;

  // If the field type changed, re-sanitize existing item values for this column
  let listItems = Array.isArray(existing.list_items) ? existing.list_items : [];
  if (patch.type !== undefined && patch.type !== prevType) {
    const allowedFieldIds = new Set(listFields.map((f) => f.id));
    listItems = listItems.map((li) => {
      if (!li.custom_fields || !(target.id in li.custom_fields)) return li;
      const nextCf = {
        ...li.custom_fields,
        [target.id]: sanitizeCustomFieldValue(target.type, li.custom_fields[target.id]),
      };
      const cleaned = cleanCustomFields(nextCf, allowedFieldIds);
      return {
        ...li,
        custom_fields: cleaned,
        link_previews: reconcileItemLinkPreviews(li, cleaned, listFields),
      };
    });
  }

  listFields.sort((a, b) => a.order - b.order);

  const updated: AppObject = {
    ...existing,
    list_fields: listFields,
    list_items: listItems,
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), updated_field: target };
}

export async function removeListField(
  uid: string,
  taskId: string,
  fieldIdOrName: string
): Promise<{ item: EnrichedItem; removed: ListField }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listFields: ListField[] = Array.isArray(existing.list_fields)
    ? [...existing.list_fields]
    : [];
  const needle = fieldIdOrName.trim();
  const idx = listFields.findIndex(
    (f) => f.id === needle || f.name.toLowerCase() === needle.toLowerCase()
  );
  if (idx === -1) {
    throw new Error(`Column "${fieldIdOrName}" not found on "${existing.description}".`);
  }

  const [removed] = listFields.splice(idx, 1);
  const allowedFieldIds = new Set(listFields.map((f) => f.id));

  const listItems = (Array.isArray(existing.list_items) ? existing.list_items : []).map((li) => {
    const cleanedCf = cleanCustomFields(li.custom_fields, allowedFieldIds);
    const cleanedLp = reconcileItemLinkPreviews(li, cleanedCf, listFields);
    return {
      ...li,
      custom_fields: cleanedCf,
      link_previews: cleanedLp,
    };
  });

  const updated: AppObject = {
    ...existing,
    list_fields: listFields,
    list_items: listItems,
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), removed };
}

// ── List Item Operations ────────────────────────────────────────────────

export async function addListItems(
  uid: string,
  taskId: string,
  itemsToAdd: Array<{
    description: string;
    details?: string | null;
    category?: string | null;
    status?: "Open" | "Done";
    custom_fields?: Record<string, string | number | null>;
  }>
): Promise<{ item: EnrichedItem; added: ListItem[] }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List item container not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listItems: ListItem[] = Array.isArray(existing.list_items) ? [...existing.list_items] : [];
  const listCategories: ListCategory[] = Array.isArray(existing.list_categories)
    ? [...existing.list_categories]
    : [];
  const listFields: ListField[] = Array.isArray(existing.list_fields)
    ? [...existing.list_fields]
    : [];

  let nextOrder = listItems.reduce((max, li) => Math.max(max, li.order ?? -1), -1) + 1;
  const nowIso = new Date().toISOString();
  const added: ListItem[] = [];

  for (const entry of itemsToAdd) {
    let categoryId: string | null = null;
    let categoryName: string | null = null;
    if (entry.category && entry.category.trim()) {
      const needle = entry.category.trim();
      let found = listCategories.find(
        (c) => c.id === needle || c.name.toLowerCase() === needle.toLowerCase()
      );
      if (!found) {
        found = { id: randomUUID(), name: needle };
        listCategories.push(found);
      }
      categoryId = found.id;
      categoryName = found.name;
    }

    const resolvedCustomFields = resolveCustomFieldsInput(entry.custom_fields, listFields);

    const newListItem: ListItem = {
      id: randomUUID(),
      description: entry.description.trim(),
      status: entry.status ?? "Open",
      order: nextOrder++,
      date_created: nowIso,
      category_id: categoryId,
      category: categoryName,
      details: entry.details ?? null,
      custom_fields: resolvedCustomFields,
      link_previews: null,
    };
    listItems.push(newListItem);
    added.push(newListItem);
  }

  const updated: AppObject = {
    ...existing,
    is_list: true,
    list_items: listItems,
    list_categories: listCategories,
    list_fields: listFields,
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), added };
}

export async function updateListItem(
  uid: string,
  taskId: string,
  listItemIdOrDescription: string,
  patch: {
    description?: string;
    status?: "Open" | "Done";
    details?: string | null;
    category?: string | null;
    custom_fields?: Record<string, string | number | null> | null;
  }
): Promise<{ item: EnrichedItem; updated_list_item: ListItem }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listItems: ListItem[] = Array.isArray(existing.list_items) ? [...existing.list_items] : [];
  const listCategories: ListCategory[] = Array.isArray(existing.list_categories)
    ? [...existing.list_categories]
    : [];
  const listFields: ListField[] = Array.isArray(existing.list_fields)
    ? [...existing.list_fields]
    : [];

  const needle = listItemIdOrDescription.trim();
  let idx = listItems.findIndex((li) => li.id === needle);
  if (idx === -1) {
    const lower = needle.toLowerCase();
    idx = listItems.findIndex((li) => li.description.toLowerCase() === lower);
  }
  if (idx === -1) {
    throw new Error(`List item "${listItemIdOrDescription}" not found in "${existing.description}"`);
  }

  const target = { ...listItems[idx] };
  if (patch.description !== undefined) target.description = patch.description.trim();
  if (patch.status !== undefined) target.status = patch.status;
  if (patch.details !== undefined) target.details = patch.details;
  if (patch.custom_fields !== undefined) {
    const resolvedCf = resolveCustomFieldsInput(
      patch.custom_fields,
      listFields,
      target.custom_fields,
      true
    );
    target.custom_fields = resolvedCf;
    target.link_previews = reconcileItemLinkPreviews(target, resolvedCf, listFields);
  }

  if (patch.category !== undefined) {
    if (patch.category === null || !patch.category.trim()) {
      target.category_id = null;
      target.category = null;
    } else {
      const catNeedle = patch.category.trim();
      let found = listCategories.find(
        (c) => c.id === catNeedle || c.name.toLowerCase() === catNeedle.toLowerCase()
      );
      if (!found) {
        found = { id: randomUUID(), name: catNeedle };
        listCategories.push(found);
      }
      target.category_id = found.id;
      target.category = found.name;
    }
  }

  listItems[idx] = target;

  const updated: AppObject = {
    ...existing,
    list_items: listItems,
    list_categories: listCategories,
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), updated_list_item: target };
}

export async function removeListItem(
  uid: string,
  taskId: string,
  listItemIdOrDescription: string
): Promise<{ item: EnrichedItem; removed: ListItem }> {
  const [refs, raw] = await Promise.all([loadWorkspaceRefs(uid), getRawDoc(uid, "tasks", taskId)]);
  if (!raw) throw new Error(`List not found: ${taskId}`);
  const existing = stripReplicationMeta<AppObject>(taskId, raw);

  const listItems: ListItem[] = Array.isArray(existing.list_items) ? [...existing.list_items] : [];
  const needle = listItemIdOrDescription.trim();
  let idx = listItems.findIndex((li) => li.id === needle);
  if (idx === -1) {
    const lower = needle.toLowerCase();
    idx = listItems.findIndex((li) => li.description.toLowerCase() === lower);
  }
  if (idx === -1) {
    throw new Error(`List item "${listItemIdOrDescription}" not found in "${existing.description}"`);
  }

  const [removed] = listItems.splice(idx, 1);

  const updated: AppObject = {
    ...existing,
    list_items: listItems,
    updated_at: Date.now(),
  };

  await writeRxDoc(uid, "tasks", taskId, updated as unknown as Record<string, unknown>, false);
  return { item: enrichItem(updated, refs), removed };
}

// ── Projects CRUD ───────────────────────────────────────────────────────

export async function createProject(
  uid: string,
  input: {
    name: string;
    details?: string | null;
    status?: ProjectStatus;
    linked_person?: string | null;
    icon?: string | null;
    color?: string | null;
    order_dependent?: boolean;
    default_contexts?: string[];
  }
): Promise<Project> {
  const refs = await loadWorkspaceRefs(uid);
  const maxOrder = refs.projects.reduce((max, p) => Math.max(max, p.order ?? -1), -1);
  const linkedPersonId = input.linked_person
    ? matchByIdOrName(refs.persons, input.linked_person, "person").id
    : null;
  const defaultContextIds = (input.default_contexts || []).map(
    (c) => matchByIdOrName(refs.contexts, c, "context").id
  );

  const project: Project = {
    id: randomUUID(),
    name: input.name.trim(),
    details: input.details ?? null,
    status: input.status ?? "Ongoing",
    updated_at: Date.now(),
    linked_person_id: linkedPersonId,
    icon: input.icon ?? null,
    color: input.color ?? null,
    background_image: null,
    order_dependent: input.order_dependent ?? false,
    order: maxOrder + 1,
    default_context_ids: defaultContextIds,
  };

  await writeRxDoc(uid, "projects", project.id, project as unknown as Record<string, unknown>, false);
  return project;
}

export async function updateProject(
  uid: string,
  input: {
    id: string;
    name?: string;
    details?: string | null;
    status?: ProjectStatus;
    linked_person?: string | null;
    icon?: string | null;
    color?: string | null;
    order_dependent?: boolean;
    default_contexts?: string[];
  }
): Promise<Project> {
  const [refs, raw] = await Promise.all([
    loadWorkspaceRefs(uid),
    getRawDoc(uid, "projects", input.id),
  ]);
  if (!raw) throw new Error(`Project not found: ${input.id}`);
  const existing = stripReplicationMeta<Project>(input.id, raw);
  const updated: Project = { ...existing };

  if (input.name !== undefined) updated.name = input.name.trim();
  if (input.details !== undefined) updated.details = input.details;
  if (input.status !== undefined) updated.status = input.status;
  if (input.linked_person !== undefined) {
    updated.linked_person_id = input.linked_person
      ? matchByIdOrName(refs.persons, input.linked_person, "person").id
      : null;
  }
  if (input.icon !== undefined) updated.icon = input.icon;
  if (input.color !== undefined) updated.color = input.color;
  if (input.order_dependent !== undefined) updated.order_dependent = input.order_dependent;
  if (input.default_contexts !== undefined) {
    updated.default_context_ids = input.default_contexts.map(
      (c) => matchByIdOrName(refs.contexts, c, "context").id
    );
  }
  updated.updated_at = Date.now();

  await writeRxDoc(uid, "projects", updated.id, updated as unknown as Record<string, unknown>, false);
  return updated;
}

export async function deleteProject(uid: string, id: string): Promise<{ deleted: true; id: string }> {
  const raw = await getRawDoc(uid, "projects", id);
  if (!raw) throw new Error(`Project not found: ${id}`);
  const existing = stripReplicationMeta<Project>(id, raw);
  existing.updated_at = Date.now();
  await writeRxDoc(uid, "projects", id, existing as unknown as Record<string, unknown>, true);
  return { deleted: true, id };
}

// ── Contexts / Tags / Persons Creation ──────────────────────────────────

export async function createContext(
  uid: string,
  input: { name: string; icon?: string; color?: string }
): Promise<Context> {
  const existing = await listContexts(uid);
  const maxOrder = existing.reduce((max, c) => Math.max(max, c.order ?? -1), -1);
  const ctx: Context = {
    id: randomUUID(),
    name: input.name.trim(),
    icon: input.icon?.trim() || "Hash",
    color: input.color?.trim() || "#3b82f6",
    order: maxOrder + 1,
  };
  await writeRxDoc(uid, "contexts", ctx.id, ctx as unknown as Record<string, unknown>, false);
  return ctx;
}

export async function createTag(
  uid: string,
  input: { name: string; icon?: string; color?: string }
): Promise<Tag> {
  const tag: Tag = {
    id: randomUUID(),
    name: input.name.trim(),
    icon: input.icon?.trim() || "Tag",
    color: input.color?.trim() || "#3b82f6",
  };
  await writeRxDoc(uid, "tags", tag.id, tag as unknown as Record<string, unknown>, false);
  return tag;
}

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export async function createPerson(
  uid: string,
  input: { name: string; initials?: string; color?: string }
): Promise<Person> {
  const person: Person = {
    id: randomUUID(),
    name: input.name.trim(),
    initials: input.initials?.trim().toUpperCase() || deriveInitials(input.name),
    color: input.color?.trim() || "#3b82f6",
    linked_uid: null,
    linked_email: null,
    pending_invite_email: null,
  };
  await writeRxDoc(uid, "persons", person.id, person as unknown as Record<string, unknown>, false);
  return person;
}
