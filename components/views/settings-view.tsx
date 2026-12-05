"use client"

import React, { useState, useEffect, useRef } from "react"
import { Users, AlertCircle, Plus, Edit2, Trash2, Check, X, RefreshCw, Info, Database, Calendar, Copy, LogOut, Bell, BellOff, BellRing, CheckCircle2, XCircle, ShieldAlert, ShieldCheck, HardDrive, Eye, Download } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useGoogleCalendar } from "@/components/google-calendar-provider"
import { listGoogleCalendars, type GoogleCalendar } from "@/lib/google-calendar"
import { useAuth } from "@/components/auth-provider"
import { collection, doc, setDoc, deleteDoc, getDocs } from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import { firestoreDb, functions } from "@/lib/firebase/config"
import type { Person, UrgencyLevel } from "@/lib/types"
import type { SyncStatus } from "@/components/db-provider"
import { useDatabase } from "@/components/db-provider"
import { useSubscription } from "@/hooks/use-subscription"
import { useTodaySectionFilter, setTodaySectionFilter } from "@/lib/today-filter"
import { useDefaultFilterMatchMode, setDefaultFilterMatchMode } from "@/lib/filter-match-mode"
import { MAX_IMAGE_CACHE_ENTRIES } from "@/lib/image-cache"
import {
  clearImageCache,
  formatBytes,
  getStorageHealth,
  requestPersistentStorage,
  type StorageHealthStatus,
} from "@/lib/storage-persistence"
import { CreditCard, Loader2, Sparkles } from "lucide-react"
import { useTour } from "@/components/onboarding/tour-provider"

export type TabKey = "view" | "contexts" | "tags" | "calendar" | "billing" | "data" | "notifications" | "troubleshoot"

interface SettingsViewProps {
  activeTab?: TabKey
  onTabChange?: (tab: TabKey) => void
  persons: Person[]
  urgencies: UrgencyLevel[]
  onAddPerson: (person: Omit<Person, "id">) => void
  onUpdatePerson: (person: Person) => void
  onDeletePerson: (id: string) => void
  onAddUrgency: (urgency: Omit<UrgencyLevel, "id">) => void
  onUpdateUrgency: (urgency: UrgencyLevel) => void
  onDeleteUrgency: (id: string) => void
  onDeleteAllTasks?: () => void
  onResetDatabase?: () => void
  userUid?: string
  userCreationTime?: string
  onSyncCalendar?: (accessToken: string) => Promise<void>
  syncStatus?: SyncStatus
}

export function SettingsView({
  activeTab: controlledTab,
  onTabChange,
  persons,
  urgencies,
  onAddPerson,
  onUpdatePerson,
  onDeletePerson,
  onAddUrgency,
  onUpdateUrgency,
  onDeleteUrgency,
  onDeleteAllTasks,
  onResetDatabase,
  syncStatus,
  userUid,
  userCreationTime,
  onSyncCalendar,
}: SettingsViewProps) {
  const [internalTab, setInternalTab] = useState<TabKey>("view")
  const rawTab = controlledTab || internalTab
  const tab = rawTab === "contexts" || rawTab === "tags" ? "view" : rawTab
  const setTab = onTabChange || setInternalTab
  const activeTabRef = useRef<HTMLButtonElement | null>(null)
  const { accessToken, isConnected, connect, disconnect, selectedCalendarId, selectCalendar } = useGoogleCalendar()
  const [isSyncing, setIsSyncing] = useState(false)
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([])
  const [isLoadingCalendars, setIsLoadingCalendars] = useState(false)

  // Scroll active tab button into view on mobile when tab changes
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" })
  }, [tab])

  // Fetch calendars when tab is opened
  useEffect(() => {
    if (tab === "calendar" && accessToken) {
      const fetchCalendars = async () => {
        setIsLoadingCalendars(true)
        try {
          const list = await listGoogleCalendars(accessToken)
          setCalendars(list)
          
          // If no calendar is selected, default to primary
          if (!selectedCalendarId || selectedCalendarId === 'primary') {
            const primary = list.find(c => c.primary)?.id || 'primary'
            if (primary !== 'primary') selectCalendar(primary)
          }
        } catch (err) {
          console.error("Failed to fetch calendars:", err)
          toast.error("Could not load your calendars.")
        } finally {
          setIsLoadingCalendars(false)
        }
      }
      fetchCalendars()
    }
  }, [tab, accessToken, selectedCalendarId, selectCalendar])

  const handleSync = async () => {
    if (!accessToken || !onSyncCalendar) return
    setIsSyncing(true)
    try {
      await onSyncCalendar(accessToken)
      toast.success("Calendar synced successfully!")
    } catch (err: any) {
      console.error("Sync failed:", err)
      toast.error(err.message || "Failed to sync calendar.")
    } finally {
      setIsSyncing(false)
    }
  }

  const handleConnect = async () => {
    try {
      await connect()
      toast.success("Google Calendar connected!")
    } catch (err) {
      toast.error("Failed to connect Google Calendar.")
    }
  }

  const handleDisconnect = async () => {
    try {
      await disconnect()
      toast.success("Google Calendar disconnected.")
    } catch (err) {
      toast.error("Failed to disconnect.")
    }
  }

  const db = useDatabase()
  const { signOut } = useAuth()
  const { subscription, isPro, isLegacy, loading: subLoading } = useSubscription(userUid, userCreationTime)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [billingLoading, setBillingLoading] = useState(false)

  const handleUpgrade = async () => {
    if (process.env.NEXT_PUBLIC_STRIPE_ENABLED !== "true") {
      toast.info("Stripe billing is currently disconnected in this environment.");
      return;
    }

    setBillingLoading(true)
    try {
      const createCheckoutSession = httpsCallable(functions, "createCheckoutSession")
      const result = await createCheckoutSession()
      const data = result.data as { url: string }
      if (data.url) window.location.href = data.url
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || "Failed to start checkout.")
    } finally {
      setBillingLoading(false)
    }
  }

  const handleManageBilling = async () => {
    if (process.env.NEXT_PUBLIC_STRIPE_ENABLED !== "true") {
      toast.info("Stripe billing is currently disconnected in this environment.");
      return;
    }

    setBillingLoading(true)
    try {
      const createPortalSession = httpsCallable(functions, "createPortalSession")
      const result = await createPortalSession()
      const data = result.data as { url: string }
      if (data.url) window.location.href = data.url
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || "Failed to open billing portal.")
    } finally {
      setBillingLoading(false)
    }
  }

  const handleExportData = async () => {
    setIsExporting(true)
    try {
      const collections = ["tasks", "projects", "persons", "contexts", "tags", "urgencies", "saved_views"]
      const exportData: Record<string, any[]> = {}
      for (const col of collections) {
        if (db[col as keyof typeof db]) {
          const docs = await (db[col as keyof typeof db] as any).find().exec()
          exportData[col] = docs.map((d: any) => d.toJSON())
        }
      }
      const dataStr = JSON.stringify(exportData, null, 2)
      const dataUri = "data:application/json;charset=utf-8," + encodeURIComponent(dataStr)
      const exportFileDefaultName = `tasker-export-${new Date().toISOString().split("T")[0]}.json`
      const linkElement = document.createElement("a")
      linkElement.setAttribute("href", dataUri)
      linkElement.setAttribute("download", exportFileDefaultName)
      linkElement.click()
      toast.success("Data exported successfully!")
    } catch (err: any) {
      console.error("Export failed:", err)
      toast.error("Failed to export data: " + err.message)
    } finally {
      setIsExporting(false)
    }
  }

  const handleDeleteAccount = async () => {
    const confirmText = prompt('Type "DELETE" to permanently delete your account and all data. This cannot be undone.')
    if (confirmText !== "DELETE") {
      if (confirmText !== null) toast.error("Account deletion cancelled.")
      return
    }
    
    setIsDeletingAccount(true)
    try {
      const deleteUserAccountFn = httpsCallable(functions, "deleteUserAccount")
      await deleteUserAccountFn()
      
      // Cleanup local stuff
      localStorage.clear()
      sessionStorage.clear()
      
      if (window.indexedDB) {
        if (userUid) {
          window.indexedDB.deleteDatabase(`taskeragf_${userUid}`)
        }
        if ((window.indexedDB as any).databases) {
          const dbs = await (window.indexedDB as any).databases()
          for (const d of dbs) {
            if (d.name) window.indexedDB.deleteDatabase(d.name)
          }
        }
      }
      
      if ('caches' in window) {
        const keys = await caches.keys()
        for (const key of keys) {
          await caches.delete(key)
        }
      }
      
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations()
        for (const reg of regs) {
          await reg.unregister()
        }
      }
      
      await signOut()
      toast.success("Your account has been deleted.")
      setTimeout(() => {
        window.location.href = "/"
      }, 1500)
    } catch (err: any) {
      console.error("Failed to delete account:", err)
      toast.error("Failed to delete account: " + err.message)
      setIsDeletingAccount(false)
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-2 pt-2 pb-24 md:px-0 md:pt-0 md:pb-0">
      {/* Tabs - Scrollable on mobile, full tabs on desktop */}
      <div className="hidden md:flex items-center gap-1 border-b border-border mb-6 overflow-x-auto no-scrollbar">
        <TabButton ref={tab === "view" ? activeTabRef : null} active={tab === "view"} onClick={() => setTab("view")} icon={Eye}>
          View
        </TabButton>
        <TabButton ref={tab === "calendar" ? activeTabRef : null} active={tab === "calendar"} onClick={() => setTab("calendar")} icon={Calendar}>
          Calendar
        </TabButton>
        <TabButton ref={tab === "billing" ? activeTabRef : null} active={tab === "billing"} onClick={() => setTab("billing")} icon={CreditCard}>
          Billing
        </TabButton>
        <TabButton ref={tab === "data" ? activeTabRef : null} active={tab === "data"} onClick={() => setTab("data")} icon={Trash2}>
          Data
        </TabButton>
        <TabButton ref={tab === "notifications" ? activeTabRef : null} active={tab === "notifications"} onClick={() => setTab("notifications")} icon={Bell}>
          Notifications
        </TabButton>
        <TabButton ref={tab === "troubleshoot" ? activeTabRef : null} active={tab === "troubleshoot"} onClick={() => setTab("troubleshoot")} icon={Info}>
          Sync & Debug
        </TabButton>
      </div>

      {/* Content */}
      <div className="bg-card border border-border rounded-lg overflow-hidden">
        {tab === "view" && (
          <div className="p-8">
            <h3 className="text-lg font-semibold mb-2">View Settings</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Configure how items are displayed and opened in the app.
            </p>

            <div className="space-y-6">
              <OpenNotesAsSetting />
              <OpenTasksAsSetting />
              <TodaySectionSetting />
              <DefaultFilterMatchModeSetting />
              <ReplayTutorialSetting />
            </div>
          </div>
        )}

        {tab === "calendar" && (
          <div className="p-8">
            <h3 className="text-lg font-semibold mb-2">Google Calendar Push</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Automatically push tasks with an <strong>Action Date</strong> directly to your Google Calendar as events.
            </p>

            <div className="space-y-6">
              <div className="rounded-lg border border-border bg-muted/30 p-6 flex flex-col items-center text-center">
                <div className={cn(
                  "h-12 w-12 rounded-full flex items-center justify-center mb-4",
                  isConnected ? "bg-green-500/10 text-green-500" : "bg-primary/10 text-primary"
                )}>
                  <Calendar className="h-6 w-6" />
                </div>
                
                <h4 className="font-medium mb-1">
                  {isConnected ? "Connected to Google Calendar" : "Not Connected"}
                </h4>
                <p className="text-xs text-muted-foreground mb-6 max-w-xs">
                  {isConnected 
                    ? "Your tasks will now be pushed directly to your primary calendar." 
                    : "Connect your Google account to start pushing tasks to your calendar."}
                </p>

                <div className="flex gap-3">
                  {!isPro ? (
                    <button
                      type="button"
                      onClick={() => setTab("billing")}
                      className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Upgrade to Pro to Connect
                    </button>
                  ) : isConnected ? (
                    <>
                      <button
                        type="button"
                        onClick={handleSync}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                      >
                        <RefreshCw className={cn("h-4 w-4", isSyncing && "animate-spin")} />
                        {isSyncing ? "Syncing..." : "Push All Tasks"}
                      </button>
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        className="inline-flex items-center gap-2 rounded-md bg-secondary px-4 py-2 text-sm font-medium hover:bg-secondary/80 text-destructive"
                      >
                        <LogOut className="h-4 w-4" />
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnect}
                      className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Connect Google Calendar
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-primary/20 bg-primary/5">
                <div className="flex gap-3">
                  <Info className="h-5 w-5 text-primary shrink-0" />
                  <div className="text-xs text-muted-foreground space-y-2">
                    <p className="font-semibold text-foreground">Calendar Selection</p>
                    <p>
                      Choose which calendar should receive your tasks. We recommend using your <strong>Primary</strong> calendar or a dedicated "Tasks" calendar.
                    </p>
                    
                    {isConnected && (
                      <div className="mt-4 pt-4 border-t border-primary/10">
                        <label className="block text-xs font-mono uppercase tracking-wider mb-2">Target Calendar</label>
                        <select
                          value={selectedCalendarId || 'primary'}
                          onChange={(e) => selectCalendar(e.target.value)}
                          disabled={isLoadingCalendars}
                          className="w-full h-9 rounded border border-primary/20 bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        >
                          {isLoadingCalendars ? (
                            <option>Loading calendars...</option>
                          ) : (
                            calendars.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.summary} {c.primary ? "(Primary)" : ""}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        {tab === "billing" && (
          <div className="p-8">
            <h3 className="text-lg font-semibold mb-2">Billing & Subscription</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Manage your subscription and billing details.
            </p>
            
            <div className="space-y-6">
              <div className="p-6 border border-border rounded-lg bg-card flex flex-col items-center text-center">
                <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                  <CreditCard className="h-6 w-6 text-primary" />
                </div>
                <h4 className="font-semibold text-lg mb-2">
                  {subLoading ? "Loading..." : isPro ? "Tasker Pro" : "Tasker Free"}
                </h4>
                <p className="text-sm text-muted-foreground max-w-md mb-6">
                  {isPro 
                    ? isLegacy 
                      ? "You are a legacy user! As a thank you for being an early adopter, you have lifetime Pro access for free."
                      : `You are currently on the Pro plan. Thank you for supporting Tasker AGF! Status: ${subscription.status}.`
                    : "Upgrade to Pro to unlock unlimited tasks, projects, Google Calendar sync, and collaboration."}
                </p>
                {isPro ? (
                  !isLegacy && (
                    <button
                      onClick={handleManageBilling}
                      disabled={billingLoading}
                      className="px-4 py-2 bg-secondary text-secondary-foreground text-sm font-medium rounded-md hover:bg-secondary/80 transition-colors disabled:opacity-50"
                    >
                      {billingLoading ? "Loading..." : "Manage Subscription"}
                    </button>
                  )
                ) : (
                  <button
                    onClick={handleUpgrade}
                    disabled={billingLoading}
                    className="px-4 py-2 bg-primary text-primary-foreground text-sm font-medium rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
                  >
                    {billingLoading ? "Loading..." : "Upgrade to Pro"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {tab === "data" && (
          <div className="p-8">
            <h3 className="text-lg font-semibold mb-2">Data Management</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Use these tools to clear your account data. These actions are permanent.
            </p>

            <div className="space-y-4">
              <div className="p-4 border border-border bg-muted/30 rounded-lg flex items-center justify-between">
                <div>
                  <h4 className="font-medium">Export My Data</h4>
                  <p className="text-xs text-muted-foreground mt-1">
                    Download a JSON file containing all your tasks, projects, contexts, tags, and settings.
                  </p>
                </div>
                <button
                  onClick={handleExportData}
                  disabled={isExporting}
                  className="px-4 py-2 bg-secondary text-secondary-foreground text-xs font-medium rounded-md hover:bg-secondary/80 transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {isExporting ? "Exporting..." : "Export Data"}
                </button>
              </div>

              <div className="p-4 border border-destructive/20 bg-destructive/5 rounded-lg flex items-center justify-between">
                <div>
                  <h4 className="font-medium text-destructive">Clear All Tasks</h4>
                  <p className="text-xs text-muted-foreground mt-1">
                    Permanently delete every task in your account.
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (confirm("Are you sure you want to delete ALL tasks? This cannot be undone.")) {
                      onDeleteAllTasks?.()
                    }
                  }}
                  className="px-4 py-2 bg-destructive text-destructive-foreground text-xs font-medium rounded-md hover:bg-destructive/90 transition-colors"
                >
                  Delete Tasks
                </button>
              </div>

              <div className="p-4 border border-destructive/40 bg-destructive/10 rounded-lg flex items-center justify-between">
                <div>
                  <h4 className="font-medium text-destructive">Delete Account</h4>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                    Permanently delete your account, authentication details, and completely erase all cloud data.
                  </p>
                </div>
                <button
                  onClick={handleDeleteAccount}
                  disabled={isDeletingAccount}
                  className="px-4 py-2 bg-destructive text-destructive-foreground text-xs font-medium rounded-md hover:bg-destructive/90 transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {isDeletingAccount ? "Deleting..." : "Delete Account"}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "notifications" && (
          <NotificationsPanel userUid={userUid} />
        )}

        {tab === "troubleshoot" && (
          <div className="p-8">
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2">
              <Info className="h-5 w-5 text-primary" />
              Sync & Debug
            </h3>
            <p className="text-sm text-muted-foreground mb-6">
              Tools for diagnosing synchronization issues and managing your local state.
            </p>

            <div className="space-y-6">
              {/* Sync Status Cards */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="p-4 rounded-lg border border-border bg-muted/30">
                  <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1">User ID</div>
                  <div className="text-sm font-mono truncate select-all" title={userUid}>
                    {userUid || "Not authenticated"}
                  </div>
                </div>
                <div className="p-4 rounded-lg border border-border bg-muted/30">
                  <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1">Online Status</div>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    {syncStatus?.browserOnline ? (
                      <>
                        <div className="h-2 w-2 rounded-full bg-primary" />
                        Online
                      </>
                    ) : (
                      <>
                        <div className="h-2 w-2 rounded-full bg-muted-foreground" />
                        Offline
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Replication Info */}
              <div className="p-4 rounded-lg border border-border">
                <h4 className="text-sm font-medium mb-3 flex items-center gap-2">
                  <Database className="h-4 w-4 text-muted-foreground" />
                  Cloud Replication
                </h4>
                
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Status</span>
                    <span className={cn(
                      "font-medium",
                      syncStatus?.replicationError ? "text-destructive" : "text-primary"
                    )}>
                      {syncStatus?.replicationError ? "Error" : syncStatus?.replicationActive ? "Active" : "Idle"}
                    </span>
                  </div>
                  
                  {syncStatus?.replicationError && (
                    <div className="p-3 rounded bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="break-all">{syncStatus.replicationError}</div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <span className="text-xs text-muted-foreground italic">
                      Live sync is enabled for all collections.
                    </span>
                  </div>
                </div>
              </div>

              {/* Local Storage Protection */}
              <LocalStorageHealthCard />

              {/* Reset Database Section */}
              <div className="p-4 border border-orange-200 bg-orange-50 dark:bg-orange-950/20 dark:border-orange-900/30 rounded-lg">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h4 className="font-medium text-orange-800 dark:text-orange-400">Reset Local Database</h4>
                    <p className="text-xs text-orange-700/70 dark:text-orange-500/70 mt-1 leading-relaxed">
                      If your data looks inconsistent (e.g. projects differ between devices), resetting will wipe your local 
                      IndexedDB and re-download everything from Firestore. No cloud data will be lost.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      if (confirm("This will clear your local database and reload the page. Your cloud data is safe. Continue?")) {
                        onResetDatabase?.()
                      }
                    }}
                    className="shrink-0 inline-flex items-center gap-2 px-4 py-2 bg-orange-600 text-white text-xs font-medium rounded-md hover:bg-orange-700 transition-colors"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Reset & Reload
                  </button>
                </div>
              </div>

              {/* Hard Reset PWA Cache Section */}
              <div className="p-4 border border-destructive/20 bg-destructive/5 rounded-lg">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h4 className="font-medium text-destructive">Hard Reset Cache & Data</h4>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      Wipe all local app cache, service workers, browser storage (IndexedDB & LocalStorage), and reload.
                      This forces the PWA to download the latest deployed version and resolves stuck PWA instances. 
                      You will need to sign in again. No cloud data will be lost.
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      if (confirm("This will completely clear your local storage, delete local databases, unregister the PWA, and reload the app. You will need to sign in again. Continue?")) {
                        try {
                          localStorage.clear()
                          sessionStorage.clear()
                          
                          if (window.indexedDB) {
                            if (userUid) {
                              window.indexedDB.deleteDatabase(`taskeragf_${userUid}`)
                            }
                            if ((window.indexedDB as any).databases) {
                              const dbs = await (window.indexedDB as any).databases()
                              for (const db of dbs) {
                                if (db.name) window.indexedDB.deleteDatabase(db.name)
                              }
                            }
                          }
                          
                          if ('caches' in window) {
                            const keys = await caches.keys()
                            for (const key of keys) {
                              await caches.delete(key)
                            }
                          }
                          
                          if ('serviceWorker' in navigator) {
                            const regs = await navigator.serviceWorker.getRegistrations()
                            for (const reg of regs) {
                              await reg.unregister()
                            }
                          }
                          
                          toast.success("Cache and data wiped! Reloading app...")
                          setTimeout(() => {
                            window.location.reload()
                          }, 1500)
                        } catch (err: any) {
                          console.error("Hard reset error:", err)
                          toast.error("Failed to clear completely: " + err.message)
                        }
                      }
                    }}
                    className="shrink-0 inline-flex items-center gap-2 px-4 py-2 bg-destructive text-destructive-foreground text-xs font-medium rounded-md hover:bg-destructive/90 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Cache & Reset
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const TabButton = React.forwardRef<
  HTMLButtonElement,
  {
    active: boolean
    onClick: () => void
    icon: React.ComponentType<{ className?: string }>
    children: React.ReactNode
  }
>(function TabButton({ active, onClick, icon: Icon, children }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        "relative inline-flex shrink-0 items-center gap-1 md:gap-1.5 px-3 md:px-4 py-2 md:py-2.5 text-xs md:text-sm font-medium transition-colors whitespace-nowrap",
        active ? "text-primary" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <Icon className="h-3.5 w-3.5 md:h-4 md:w-4" />
      {children}
      {active && (
        <span className="absolute inset-x-0 -bottom-px h-0.5 bg-primary rounded-t-full" />
      )}
    </button>
  )
})

// ──────────────────────────────────────────────
// Notifications Panel Component
// ──────────────────────────────────────────────

function NotificationsPanel({ userUid }: { userUid?: string }) {
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermission | "unsupported">("default")
  const [isEnabled, setIsEnabled] = useState(false)
  const [isSubscribing, setIsSubscribing] = useState(false)
  const [isTesting, setIsTesting] = useState(false)

  // Check initial state
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermissionStatus("unsupported")
      return
    }
    setPermissionStatus(Notification.permission)
    
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then(async (registration) => {
        const sub = await registration.pushManager.getSubscription()
        if (sub) {
          setIsEnabled(true)
          localStorage.setItem("notifications_enabled", "true")
        } else {
          setIsEnabled(false)
          localStorage.setItem("notifications_enabled", "false")
        }
      })
    } else {
      setIsEnabled(false)
    }
  }, [])

  const handleEnableNotifications = async () => {
    if (!userUid) {
      toast.error("You must be signed in to enable notifications.")
      return
    }

    setIsSubscribing(true)
    try {
      const permission = await Notification.requestPermission()
      setPermissionStatus(permission)

      if (permission !== "granted") {
        toast.error("Notification permission was denied.")
        setIsSubscribing(false)
        return
      }

      // Notification permission helps Chromium auto-grant persistent storage
      void requestPersistentStorage()

      // Get the service worker registration and subscribe
      const registration = await navigator.serviceWorker.ready
      const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
      if (!vapidPublicKey) {
        toast.error("Push notifications are not configured.")
        setIsSubscribing(false)
        return
      }

      // Convert VAPID key to Uint8Array
      const urlBase64ToUint8Array = (base64String: string) => {
        const padding = "=".repeat((4 - (base64String.length % 4)) % 4)
        const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/")
        const rawData = window.atob(base64)
        const outputArray = new Uint8Array(rawData.length)
        for (let i = 0; i < rawData.length; ++i) {
          outputArray[i] = rawData.charCodeAt(i)
        }
        return outputArray
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      })

      // Save subscription to Firestore
      const subJson = subscription.toJSON()
      const subId = btoa(subJson.endpoint || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 40)
      await setDoc(doc(firestoreDb, `users/${userUid}/push_subscriptions/${subId}`), {
        ...subJson,
        createdAt: new Date().toISOString(),
        userAgent: navigator.userAgent,
      })

      localStorage.setItem("notifications_enabled", "true")
      setIsEnabled(true)
      toast.success("Notifications enabled successfully!")
    } catch (err: any) {
      console.error("[Notifications] Subscribe error:", err)
      toast.error(err.message || "Failed to enable notifications.")
    } finally {
      setIsSubscribing(false)
    }
  }

  const handleDisableNotifications = async () => {
    if (!userUid) return

    setIsSubscribing(true)
    try {
      // Unsubscribe from push manager
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        await subscription.unsubscribe()
      }

      // Remove all subscriptions from Firestore for this user
      const subsRef = collection(firestoreDb, `users/${userUid}/push_subscriptions`)
      const snapshot = await getDocs(subsRef)
      for (const docSnap of snapshot.docs) {
        await deleteDoc(docSnap.ref)
      }

      localStorage.setItem("notifications_enabled", "false")
      setIsEnabled(false)
      toast.success("Notifications disabled.")
    } catch (err: any) {
      console.error("[Notifications] Unsubscribe error:", err)
      toast.error(err.message || "Failed to disable notifications.")
    } finally {
      setIsSubscribing(false)
    }
  }

  const handleTestNotification = async () => {
    if (!userUid) return

    setIsTesting(true)
    try {
      // Get subscriptions from Firestore
      const subsRef = collection(firestoreDb, `users/${userUid}/push_subscriptions`)
      const snapshot = await getDocs(subsRef)
      const subscriptions = snapshot.docs.map((d) => d.data())

      if (subscriptions.length === 0) {
        toast.error("No active subscriptions found.")
        setIsTesting(false)
        return
      }

      const res = await fetch("/api/notifications/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptions,
          title: "Test Notification 🔔",
          body: "If you see this, push notifications are working perfectly!",
        }),
      })

      if (res.ok) {
        toast.success("Test notification sent!")
      } else {
        let errMsg = "Failed to send test notification."
        const contentType = res.headers.get("content-type")
        if (contentType && contentType.includes("application/json")) {
          try {
            const err = await res.json()
            errMsg = err.error || errMsg
          } catch {
            errMsg = `Server error ${res.status}: ${res.statusText}`
          }
        } else {
          errMsg = `Server returned Status ${res.status}: ${res.statusText || "Unknown Error"}`
        }
        toast.error(errMsg)
      }
    } catch (err: any) {
      console.error("[Notifications] Test error:", err)
      toast.error(err.message || "Failed to send test notification.")
    } finally {
      setIsTesting(false)
    }
  }

  const isSupported = permissionStatus !== "unsupported"
  const isGranted = permissionStatus === "granted"
  const isDenied = permissionStatus === "denied"

  return (
    <div className="p-8">
      <h3 className="text-lg font-semibold mb-2 flex items-center gap-2">
        <Bell className="h-5 w-5 text-primary" />
        Notifications
      </h3>
      <p className="text-sm text-muted-foreground mb-6">
        Receive instant push notifications when a linked user adds a task for you.
      </p>

      <div className="space-y-6">
        {/* Status Card */}
        <div className="rounded-lg border border-border bg-muted/30 p-6 flex flex-col items-center text-center">
          <div className={cn(
            "h-12 w-12 rounded-full flex items-center justify-center mb-4",
            !isSupported ? "bg-muted text-muted-foreground" :
            isDenied ? "bg-destructive/10 text-destructive" :
            isEnabled && isGranted ? "bg-green-500/10 text-green-500" :
            "bg-primary/10 text-primary"
          )}>
            {!isSupported ? <BellOff className="h-6 w-6" /> :
             isDenied ? <XCircle className="h-6 w-6" /> :
             isEnabled && isGranted ? <BellRing className="h-6 w-6" /> :
             <Bell className="h-6 w-6" />}
          </div>

          <h4 className="font-medium mb-1">
            {!isSupported ? "Not Supported" :
             isDenied ? "Notifications Blocked" :
             isEnabled && isGranted ? "Notifications Active" :
             "Notifications Disabled"}
          </h4>

          <p className="text-xs text-muted-foreground mb-6 max-w-xs">
            {!isSupported
              ? "Your browser does not support push notifications."
              : isDenied
              ? "You have blocked notifications for this site. To re-enable, click the lock/settings icon in your browser's address bar and allow notifications."
              : isEnabled && isGranted
              ? "You will receive push notifications when a linked user adds a task for you."
              : "Enable push notifications to stay informed about new tasks from linked users."}
          </p>

          <div className="flex gap-3">
            {isSupported && !isDenied && (!isEnabled || !isGranted) && (
              <button
                type="button"
                onClick={handleEnableNotifications}
                disabled={isSubscribing}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {isSubscribing ? (
                  <><RefreshCw className="h-4 w-4 animate-spin" /> Enabling...</>
                ) : (
                  <><Bell className="h-4 w-4" /> Enable Notifications</>
                )}
              </button>
            )}

            {isEnabled && isGranted && (
              <>
                <button
                  type="button"
                  onClick={handleTestNotification}
                  disabled={isTesting}
                  className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {isTesting ? (
                    <><RefreshCw className="h-4 w-4 animate-spin" /> Sending...</>
                  ) : (
                    <><BellRing className="h-4 w-4" /> Send Test Notification</>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDisableNotifications}
                  disabled={isSubscribing}
                  className="inline-flex items-center gap-2 rounded-md bg-secondary px-4 py-2 text-sm font-medium hover:bg-secondary/80 text-destructive"
                >
                  <BellOff className="h-4 w-4" />
                  Disable
                </button>
              </>
            )}
          </div>
        </div>

        {/* Denied warning */}
        {isDenied && (
          <div className="p-4 rounded-lg border border-destructive/20 bg-destructive/5">
            <div className="flex gap-3">
              <ShieldAlert className="h-5 w-5 text-destructive shrink-0" />
              <div className="text-xs text-muted-foreground space-y-2">
                <p className="font-semibold text-destructive">Permission Blocked</p>
                <p>
                  Your browser has blocked notifications for this site. To fix this:
                </p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>Click the <strong>lock icon</strong> (or settings icon) in the address bar</li>
                  <li>Find <strong>Notifications</strong> in the permissions list</li>
                  <li>Change it from <strong>Block</strong> to <strong>Allow</strong></li>
                  <li>Reload the page and try again</li>
                </ol>
              </div>
            </div>
          </div>
        )}

        {/* Info card */}
        <div className="p-4 rounded-lg border border-primary/20 bg-primary/5">
          <div className="flex gap-3">
            <Info className="h-5 w-5 text-primary shrink-0" />
            <div className="text-xs text-muted-foreground space-y-2">
              <p className="font-semibold text-foreground">How it works</p>
              <p>
                When a linked user adds a task that is shared with you, you will receive an instant push notification — even if you don&apos;t have the app open. Notifications work on desktop, Android, and iOS (when added to Home Screen).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function OpenNotesAsSetting() {
  const [value, setValue] = useState<"popup" | "fullscreen">(() => {
    if (typeof window === "undefined") return "popup"
    return (localStorage.getItem("open_notes_as") as "popup" | "fullscreen") || "popup"
  })

  const handleChange = (next: "popup" | "fullscreen") => {
    setValue(next)
    localStorage.setItem("open_notes_as", next)
    window.dispatchEvent(new Event("open-notes-as-changed"))
  }

  return (
    <div className="rounded-lg border border-border p-5">
      <div className="mb-4">
        <h4 className="text-sm font-medium">Open Notes as</h4>
        <p className="text-xs text-muted-foreground mt-1">
          Choose how notes open when you click on them.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "popup"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="open_notes_as"
            value="popup"
            checked={value === "popup"}
            onChange={() => handleChange("popup")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Popup</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Notes open as a modal dialog. Click the expand button to go full screen.
            </p>
          </div>
        </label>

        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "fullscreen"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="open_notes_as"
            value="fullscreen"
            checked={value === "fullscreen"}
            onChange={() => handleChange("fullscreen")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Full Screen</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Notes automatically open in the full-screen editor view.
            </p>
          </div>
        </label>
      </div>
    </div>
  )
}

function OpenTasksAsSetting() {
  const [value, setValue] = useState<"popup" | "fullscreen" | "sidebar">(() => {
    if (typeof window === "undefined") return "popup"
    return (localStorage.getItem("open_tasks_as") as "popup" | "fullscreen" | "sidebar") || "popup"
  })

  const handleChange = (next: "popup" | "fullscreen" | "sidebar") => {
    setValue(next)
    localStorage.setItem("open_tasks_as", next)
    window.dispatchEvent(new Event("open-tasks-as-changed"))
  }

  return (
    <div className="rounded-lg border border-border p-5">
      <div className="mb-4">
        <h4 className="text-sm font-medium">Open Task as</h4>
        <p className="text-xs text-muted-foreground mt-1">
          Choose how tasks open when you click on them.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "popup"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="open_tasks_as"
            value="popup"
            checked={value === "popup"}
            onChange={() => handleChange("popup")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Popup</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tasks open as a modal dialog. Click the expand button to go full screen.
            </p>
          </div>
        </label>

        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "fullscreen"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="open_tasks_as"
            value="fullscreen"
            checked={value === "fullscreen"}
            onChange={() => handleChange("fullscreen")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Full Screen</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tasks automatically open in the full-screen editor view.
            </p>
          </div>
        </label>

        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "sidebar"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="open_tasks_as"
            value="sidebar"
            checked={value === "sidebar"}
            onChange={() => handleChange("sidebar")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Sidebar</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tasks open in a resizable side panel to the right of the tasks list (desktop only).
            </p>
          </div>
        </label>
      </div>
    </div>
  )
}

function TodaySectionSetting() {
  const value = useTodaySectionFilter()

  return (
    <div className="rounded-lg border border-border p-5">
      <div className="mb-4">
        <h4 className="text-sm font-medium">Today section</h4>
        <p className="text-xs text-muted-foreground mt-1">
          Choose which tasks are displayed in the Today section.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "today_only"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="today_section_filter"
            value="today_only"
            checked={value === "today_only"}
            onChange={() => setTodaySectionFilter("today_only")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Show today only</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Only show tasks scheduled for today.
            </p>
          </div>
        </label>

        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "today_and_overdue"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="today_section_filter"
            value="today_and_overdue"
            checked={value === "today_and_overdue"}
            onChange={() => setTodaySectionFilter("today_and_overdue")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Show today and overdue</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Show tasks scheduled for today and also overdue tasks.
            </p>
          </div>
        </label>
      </div>
    </div>
  )
}

function DefaultFilterMatchModeSetting() {
  const value = useDefaultFilterMatchMode()

  return (
    <div className="rounded-lg border border-border p-5">
      <div className="mb-4">
        <h4 className="text-sm font-medium">Default behavior for multiple filters</h4>
        <p className="text-xs text-muted-foreground mt-1">
          Choose whether selecting multiple filters (like contexts or tags) matches tasks that have all selected items (AND) or any selected item (OR).
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "and"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="default_filter_match_mode"
            value="and"
            checked={value === "and"}
            onChange={() => setDefaultFilterMatchMode("and")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Match all (AND)</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tasks must match every selected context or tag.
            </p>
          </div>
        </label>

        <label
          className={cn(
            "flex flex-1 cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
            value === "or"
              ? "border-primary bg-primary/5 ring-1 ring-primary/20"
              : "border-border hover:border-primary/40",
          )}
        >
          <input
            type="radio"
            name="default_filter_match_mode"
            value="or"
            checked={value === "or"}
            onChange={() => setDefaultFilterMatchMode("or")}
            className="mt-0.5 accent-primary"
          />
          <div>
            <div className="text-sm font-medium">Match any (OR)</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tasks can match any of the selected contexts or tags.
            </p>
          </div>
        </label>
      </div>
    </div>
  )
}

function ReplayTutorialSetting() {
  const { start } = useTour()

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h4 className="text-sm font-medium">Onboarding Tutorial</h4>
        <p className="text-xs text-muted-foreground mt-1">
          Take the 1-minute guided tour of Quick Capture, Inbox, Contexts, Projects, Notes, Bookmarks, Tags, and Universal Search again.
        </p>
      </div>
      <button
        type="button"
        onClick={() => start({ isReplay: true })}
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted transition-colors"
      >
        <Sparkles className="h-4 w-4 text-primary" />
        Replay tutorial
      </button>
    </div>
  )
}

function LocalStorageHealthCard() {
  const [health, setHealth] = useState<StorageHealthStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [isRequesting, setIsRequesting] = useState(false)
  const [isClearing, setIsClearing] = useState(false)

  const refreshHealth = async () => {
    setLoading(true)
    try {
      const next = await getStorageHealth()
      setHealth(next)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refreshHealth()
  }, [])

  const handleRequestPersistence = async () => {
    setIsRequesting(true)
    try {
      const res = await requestPersistentStorage()
      const updated = await getStorageHealth()
      setHealth(updated)
      if (res.persisted || updated.persisted) {
        toast.success("Persistent storage protection is active!")
      } else {
        toast.info(
          "Browser kept best-effort storage. Installing to Home Screen or enabling Notifications helps mobile browsers grant persistence."
        )
      }
    } finally {
      setIsRequesting(false)
    }
  }

  const handleClearImages = async () => {
    setIsClearing(true)
    try {
      const cleared = await clearImageCache()
      const updated = await getStorageHealth()
      setHealth(updated)
      if (cleared) {
        toast.success("Image cache cleared. Your local database and login stay untouched.")
      } else {
        toast.error("Could not clear image cache in this browser.")
      }
    } finally {
      setIsClearing(false)
    }
  }

  const hasUsageEstimate =
    health !== null &&
    health.usageBytes !== null &&
    health.quotaBytes !== null &&
    health.quotaBytes > 0
  const percentUsed = hasUsageEstimate
    ? Math.min(100, Math.round(((health.usageBytes ?? 0) / (health.quotaBytes ?? 1)) * 100))
    : 0

  return (
    <div className="p-4 rounded-lg border border-border">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-medium flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-muted-foreground" />
          Local Storage Protection
        </h4>
        <button
          type="button"
          onClick={() => void refreshHealth()}
          disabled={loading || isRequesting || isClearing}
          title="Refresh storage status"
          aria-label="Refresh storage status"
          className="inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </button>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">Persistence Status</span>
          {!health ? (
            <span className="text-muted-foreground">Checking...</span>
          ) : health.persisted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 font-medium text-green-600 dark:text-green-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Protected (Persistent)
            </span>
          ) : health.supported ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-400">
              <ShieldAlert className="h-3.5 w-3.5" />
              Best-Effort (At Risk)
            </span>
          ) : (
            <span className="text-muted-foreground font-medium">Not Supported</span>
          )}
        </div>

        {hasUsageEstimate && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Estimated Storage Usage</span>
              <span className="font-mono">
                {formatBytes(health.usageBytes ?? 0)} / {formatBytes(health.quotaBytes ?? 0)} ({percentUsed}%)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  health.isLowSpace ? "bg-amber-500" : "bg-primary"
                )}
                style={{ width: `${percentUsed}%` }}
              />
            </div>
          </div>
        )}

        {health?.isLowSpace && (
          <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Available browser storage is running low. Free up device space or clear the image cache below to reduce the risk of browser eviction.
            </span>
          </div>
        )}

        <div className="pt-2 border-t border-border flex items-center justify-between gap-3 text-xs">
          <div>
            <span className="text-muted-foreground">Image Cache: </span>
            <span className="font-mono">
              {health?.imageCacheCount ?? 0} / {MAX_IMAGE_CACHE_ENTRIES}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleClearImages()}
            disabled={isClearing}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
            {isClearing ? "Clearing..." : "Clear Image Cache"}
          </button>
        </div>

        {health?.supported && !health.persisted && (
          <div className="pt-2 border-t border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-muted-foreground leading-relaxed">
              {health.isStandalonePwa
                ? "Enabling Notifications or using the installed app regularly helps mobile browsers auto-grant persistent storage."
                : "Installing this app to your Home Screen and enabling Notifications helps mobile browsers auto-grant persistent storage."}
            </p>
            <button
              type="button"
              onClick={() => void handleRequestPersistence()}
              disabled={isRequesting}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {isRequesting ? "Requesting..." : "Request Protection"}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
