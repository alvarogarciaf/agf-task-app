"use client";

import { createRxDatabase, addRxPlugin, type RxDatabase } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { DatabaseCollections } from './schema';
import { migrateLegacyListData } from '../list-field-utils';
import { RxDBQueryBuilderPlugin } from 'rxdb/plugins/query-builder';
import { RxDBUpdatePlugin } from 'rxdb/plugins/update';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';

// Add necessary plugins
addRxPlugin(RxDBQueryBuilderPlugin);
addRxPlugin(RxDBUpdatePlugin);
addRxPlugin(RxDBMigrationSchemaPlugin);

const dbCache: Record<string, Promise<RxDatabase>> = {};
const resolvedDbCache: Record<string, RxDatabase> = {};

export const getDatabaseSync = (userUid: string) => {
  return resolvedDbCache[`taskeragf_${userUid}`] || null;
};

export const getDatabase = async (userUid: string) => {
  const dbName = `taskeragf_${userUid}`;
  
  // Prevent multiple creations for the same user
  if (dbName in dbCache) return dbCache[dbName];

  const create = async () => {
    const db = await createRxDatabase({
      name: dbName,
      storage: getRxStorageDexie(),
      multiInstance: true,
      eventReduce: true,
    });

    // Add collections
    await db.addCollections({
      ...DatabaseCollections,
      tasks: {
        ...DatabaseCollections.tasks,
        migrationStrategies: {
          // 1: Migrate from version 0 to 1
          1: (oldDoc: any) => {
            oldDoc.status = oldDoc.status || "Open";
            oldDoc.processed = oldDoc.processed ?? true;
            return oldDoc;
          },
          // 2: Migrate from version 1 to 2
          2: (oldDoc: any) => {
            oldDoc.status = oldDoc.status || "Open";
            oldDoc.processed = oldDoc.processed ?? true;
            oldDoc.urgency_id = oldDoc.urgency_id || "u_medium";
            return oldDoc;
          },
          // 3: Migrate from version 2 to 3 (ensure details is not undefined for Firestore)
          3: (oldDoc: any) => {
            oldDoc.details = oldDoc.details ?? null;
            return oldDoc;
          },
          // 4: Migrate from version 3 to 4 (add google_event_id)
          4: (oldDoc: any) => {
            oldDoc.google_event_id = oldDoc.google_event_id ?? null;
            return oldDoc;
          },
          // 5: Migrate from version 4 to 5 (unified object: add type + tag_ids)
          5: (oldDoc: any) => {
            oldDoc.type = oldDoc.type ?? 'task';
            oldDoc.tag_ids = oldDoc.tag_ids ?? [];
            return oldDoc;
          },
          // 6: Migrate from version 5 to 6 (add bookmarked)
          6: (oldDoc: any) => {
            oldDoc.bookmarked = oldDoc.bookmarked ?? false;
            return oldDoc;
          },
          // 7: Migrate from version 6 to 7 (add order)
          7: (oldDoc: any) => {
            oldDoc.order = oldDoc.order ?? 0;
            return oldDoc;
          },
          // 8: Migrate from version 7 to 8 (add is_list)
          8: (oldDoc: any) => {
            oldDoc.is_list = oldDoc.is_list ?? null;
            return oldDoc;
          },
          // 9: Migrate from version 8 to 9 (add list_items)
          9: (oldDoc: any) => {
            oldDoc.list_items = oldDoc.list_items ?? null;
            return oldDoc;
          },
          // 10: Migrate from version 9 to 10 (add list_categories)
          10: (oldDoc: any) => {
            oldDoc.list_categories = oldDoc.list_categories ?? null;
            return oldDoc;
          },
          // 11: Migrate from version 10 to 11 (add details to list_items)
          11: (oldDoc: any) => {
            if (oldDoc.list_items) {
              oldDoc.list_items = oldDoc.list_items.map((item: any) => ({
                ...item,
                details: item.details ?? null,
              }));
            }
            return oldDoc;
          },
          // 12: Migrate from version 11 to 12 (add icon to task/note)
          12: (oldDoc: any) => {
            oldDoc.icon = oldDoc.icon ?? null;
            return oldDoc;
          },
          // 13: Migrate from version 12 to 13 (add updated_at to task/note)
          13: (oldDoc: any) => {
            oldDoc.updated_at = oldDoc.updated_at ?? Date.now();
            return oldDoc;
          },
          // 14: Migrate from version 13 to 14 (add category_id to list_items and backfill from category)
          14: (oldDoc: any) => {
            if (Array.isArray(oldDoc.list_items)) {
              const categories = Array.isArray(oldDoc.list_categories) ? [...oldDoc.list_categories] : [];
              let catsModified = false;
              oldDoc.list_items = oldDoc.list_items.map((item: any) => {
                let category_id = item.category_id ?? null;
                if (!category_id && item.category) {
                  let matched = categories.find((c: any) => c.name === item.category || c.id === item.category);
                  if (!matched) {
                    matched = {
                      id: "cat_" + Math.random().toString(36).substring(2, 9),
                      name: item.category,
                    };
                    categories.push(matched);
                    catsModified = true;
                  }
                  category_id = matched.id;
                }
                return {
                  ...item,
                  category_id,
                };
              });
              if (catsModified) {
                oldDoc.list_categories = categories;
              }
            }
            return oldDoc;
          },
          // 15: Migrate from version 14 to 15 (add color to task/note)
          15: (oldDoc: any) => {
            oldDoc.color = oldDoc.color ?? null;
            return oldDoc;
          },
          // 16: Migrate from version 15 to 16 (add list_fields and custom_fields on list_items)
          16: (oldDoc: any) => {
            oldDoc.list_fields = oldDoc.list_fields ?? null;
            if (Array.isArray(oldDoc.list_items)) {
              oldDoc.list_items = oldDoc.list_items.map((item: any) => ({
                ...item,
                custom_fields: item.custom_fields ?? null,
              }));
            }
            return oldDoc;
          },
          // 17: Migrate from version 16 to 17 (allow 'date' custom list field type)
          17: (oldDoc: any) => {
            return oldDoc;
          },
          // 18: Migrate from version 17 to 18 (add link_previews on list_items)
          18: (oldDoc: any) => {
            if (Array.isArray(oldDoc.list_items)) {
              oldDoc.list_items = oldDoc.list_items.map((item: any) => ({
                ...item,
                link_previews: item.link_previews ?? null,
              }));
            }
            return oldDoc;
          },
          // 19: Migrate from version 18 to 19 (add is_public and public_id for public page sharing)
          19: (oldDoc: any) => {
            oldDoc.is_public = oldDoc.is_public ?? false;
            oldDoc.public_id = oldDoc.public_id ?? null;
            return oldDoc;
          },
          // 20: Migrate from version 19 to 20 (select/multi-select list fields & migrate existing list_categories)
          20: (oldDoc: any) => {
            const migrated = migrateLegacyListData({
              list_fields: oldDoc.list_fields,
              list_items: oldDoc.list_items,
              list_categories: oldDoc.list_categories,
            });
            if (migrated.changed) {
              oldDoc.list_fields = migrated.list_fields;
              oldDoc.list_items = migrated.list_items;
              oldDoc.list_categories = null;
            }
            return oldDoc;
          },
          // 21: Migrate from version 20 to 21 (add persisted list_sort config)
          21: (oldDoc: any) => {
            oldDoc.list_sort = oldDoc.list_sort ?? null;
            return oldDoc;
          }
        }
      },
      projects: {
        ...DatabaseCollections.projects,
        migrationStrategies: {
          // 1: Ensure details is not undefined for Firestore
          1: (oldDoc: any) => {
            oldDoc.details = oldDoc.details ?? null;
            return oldDoc;
          },
          // 2: Add linked_person_id field
          2: (oldDoc: any) => {
            oldDoc.linked_person_id = oldDoc.linked_person_id ?? null;
            return oldDoc;
          },
          // 3: Add icon and color fields
          3: (oldDoc: any) => {
            oldDoc.icon = oldDoc.icon ?? null;
            oldDoc.color = oldDoc.color ?? null;
            return oldDoc;
          },
          // 4: Add order_dependent, order and background_image fields
          4: (oldDoc: any) => {
            oldDoc.order_dependent = oldDoc.order_dependent ?? false;
            oldDoc.order = oldDoc.order ?? 0;
            oldDoc.background_image = oldDoc.background_image ?? null;
            return oldDoc;
          },
          // 5: Migrate from version 4 to 5 (add updated_at)
          5: (oldDoc: any) => {
            oldDoc.updated_at = oldDoc.updated_at ?? Date.now();
            return oldDoc;
          },
          // 6: Migrate from version 5 to 6 (add default_context_ids)
          6: (oldDoc: any) => {
            oldDoc.default_context_ids = oldDoc.default_context_ids ?? [];
            return oldDoc;
          }
        }
      },
      saved_views: {
        ...DatabaseCollections.saved_views,
        migrationStrategies: {
          // 1: Add default icon and color
          1: (oldDoc: any) => {
            oldDoc.icon = oldDoc.icon || "LayoutList";
            oldDoc.color = oldDoc.color || "#78716c";
            return oldDoc;
          },
          // 2: Add order field
          2: (oldDoc: any) => {
            oldDoc.order = oldDoc.order ?? 0;
            return oldDoc;
          },
          // 3: Convert context_id to context_ids array
          3: (oldDoc: any) => {
            if (oldDoc.context_id) {
              oldDoc.context_ids = [oldDoc.context_id];
            } else {
              oldDoc.context_ids = [];
            }
            delete oldDoc.context_id;
            return oldDoc;
          },
          // 4: Add default filter_mode
          4: (oldDoc: any) => {
            oldDoc.filter_mode = oldDoc.filter_mode || "and";
            return oldDoc;
          }
        }
      },
      persons: {
        ...DatabaseCollections.persons,
        migrationStrategies: {
          1: (oldDoc: any) => {
            oldDoc.linked_uid = oldDoc.linked_uid ?? null;
            oldDoc.pending_invite_email = oldDoc.pending_invite_email ?? null;
            return oldDoc;
          },
          2: (oldDoc: any) => {
            oldDoc.linked_email = oldDoc.linked_email ?? null;
            return oldDoc;
          }
        }
      },
      contexts: {
        ...DatabaseCollections.contexts,
        migrationStrategies: {
          1: (oldDoc: any) => {
            oldDoc.order = oldDoc.order ?? 0;
            return oldDoc;
          }
        }
      }
    });
    
    // Starter data (urgencies, contexts, sample project, tags, and sample task)
    // is seeded once in Firestore by the `seedNewUser` Auth onCreate Cloud Function
    // and replicated down to clients. A post-replication fallback in DbProvider
    // ensures legacy accounts still receive default urgencies if none exist in the cloud.

    resolvedDbCache[dbName] = db;
    return db;
  };

  dbCache[dbName] = create();
  return dbCache[dbName];
};
