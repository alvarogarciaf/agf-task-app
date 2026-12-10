"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase/config";
import { SignIn } from "@/components/sign-in";
import { CheckCircle2, ShieldCheck, Loader2, AlertCircle, LogOut } from "lucide-react";

interface ClientValidation {
  valid: boolean;
  client_id?: string;
  client_name?: string;
  redirect_uri?: string;
  redirect_host?: string;
  error?: string;
}

function OAuthAuthorizeContent() {
  const searchParams = useSearchParams();
  const responseType = searchParams.get("response_type") || "";
  const clientId = searchParams.get("client_id") || "";
  const redirectUri = searchParams.get("redirect_uri") || "";
  const state = searchParams.get("state") || "";
  const codeChallenge = searchParams.get("code_challenge") || "";
  const codeChallengeMethod = searchParams.get("code_challenge_method") || "";
  const scope = searchParams.get("scope") || "mcp:read mcp:write";
  const resource = searchParams.get("resource") || "";

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [clientInfo, setClientInfo] = useState<ClientValidation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    async function checkClient() {
      if (responseType && responseType !== "code") {
        setClientInfo({
          valid: false,
          error: `Unsupported response_type "${responseType}". Expected "code".`,
        });
        return;
      }
      if (!clientId || !redirectUri) {
        setClientInfo({
          valid: false,
          error: "Missing required OAuth parameters (client_id and redirect_uri).",
        });
        return;
      }
      try {
        const qs = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
        });
        const res = await fetch(`/api/oauth/client?${qs.toString()}`);
        const data = (await res.json()) as ClientValidation;
        if (active) setClientInfo(data);
      } catch {
        if (active) {
          setClientInfo({
            valid: false,
            error: "Could not verify the requesting application.",
          });
        }
      }
    }
    void checkClient();
    return () => {
      active = false;
    };
  }, [responseType, clientId, redirectUri]);

  async function handleApprove() {
    if (!firebaseUser || !clientInfo?.valid) return;
    setError(null);
    setSubmitting(true);
    try {
      const idToken = await firebaseUser.getIdToken(true);
      const res = await fetch("/api/oauth/approve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          code_challenge: codeChallenge || null,
          code_challenge_method: codeChallengeMethod || null,
          scope,
          resource: resource || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.redirect_to) {
        throw new Error(data?.error || "Failed to approve connection");
      }
      window.location.href = data.redirect_to;
    } catch (err: any) {
      setError(err?.message || "Could not complete authorization.");
      setSubmitting(false);
    }
  }

  function handleDeny() {
    if (clientInfo?.valid && clientInfo.redirect_uri) {
      const target = new URL(clientInfo.redirect_uri);
      target.searchParams.set("error", "access_denied");
      target.searchParams.set("error_description", "User denied the authorization request");
      if (state) target.searchParams.set("state", state);
      window.location.href = target.toString();
    } else {
      window.close();
    }
  }

  async function handleSwitchAccount() {
    await signOut(auth);
  }

  if (!authReady || clientInfo === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b0f1a] text-slate-200 p-6">
        <div className="flex items-center gap-3 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          Preparing authorization request...
        </div>
      </div>
    );
  }

  if (!clientInfo.valid) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b0f1a] text-slate-100 p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-slate-900/90 p-6 shadow-2xl space-y-4">
          <div className="flex items-center gap-3 text-red-400">
            <AlertCircle className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-semibold">Invalid Authorization Request</h1>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            {clientInfo.error || "The OAuth parameters provided are invalid."}
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[#0b0f1a]">
        <div className="border-b border-slate-800/80 bg-slate-900/80 px-4 py-3 text-center text-sm text-slate-300">
          Sign in to connect{" "}
          <span className="font-semibold text-white">{clientInfo.client_name}</span> to your
          Tasker AGF workspace
        </div>
        <SignIn />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0b0f1a] text-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30">
            <ShieldCheck className="h-6 w-6 text-indigo-400" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Connect {clientInfo.client_name}
          </h1>
          <p className="text-sm text-slate-400">
            <span className="text-slate-200 font-medium">{clientInfo.client_name}</span> wants
            to access your <span className="text-slate-200 font-medium">Tasker AGF</span>{" "}
            workspace via MCP.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wider text-slate-500">Signed in as</div>
              <div className="truncate text-sm font-medium text-slate-200">
                {firebaseUser.email || firebaseUser.uid}
              </div>
            </div>
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Switch
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            This will allow {clientInfo.client_name} to:
          </div>
          <ul className="space-y-2 text-sm text-slate-300">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
              <span>Read your tasks, notes, lists, projects, contexts, tags, people, and urgencies</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
              <span>Create, update, complete, and delete tasks, notes, list items, and projects</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
              <span>Sync changes live to your Tasker AGF app across all devices</span>
            </li>
          </ul>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={handleDeny}
            disabled={submitting}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApprove}
            disabled={submitting}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Approve &amp; Connect
          </button>
        </div>

        <p className="text-center text-[11px] text-slate-500">
          Redirecting to <span className="font-mono text-slate-400">{clientInfo.redirect_host}</span>
        </p>
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#0b0f1a] text-slate-400 text-sm">
          Loading...
        </div>
      }
    >
      <OAuthAuthorizeContent />
    </Suspense>
  );
}
