"use client";

import { useEffect, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import { LABEL_COLORS, memberName, SUGGESTED_LABELS, type Label, type ViewFilters } from "@/lib/data";
import { notifySlack } from "@/lib/slack-client";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Avatar, buttonClass, ghostButtonClass, inputClass, LABEL_DOT, LabelChip, PageHeader, Panel, Pill } from "@/components/ui";

export default function SettingsPage() {
  const { session, workspace, launchDate, setLaunchDate, resetTemplate, signOut } = useStore();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetState, setResetState] = useState<"idle" | "busy" | "done">("idle");

  async function doReset() {
    setResetState("busy");
    await resetTemplate();
    setConfirmReset(false);
    setResetState("done");
  }

  return (
    <>
      <PageHeader title="Settings" subtitle={workspace.name} />
      <ProfilePanel />
      <TeamPanel />
      <LabelsPanel />
      <StarterViewsPanel />
      <SlackPanel />
      <KakaoPanel />
      <Panel title="Launch date">
        <div className="grid max-w-sm gap-2">
          <input id="launch-date" type="date" className={inputClass} value={launchDate} onChange={(e) => setLaunchDate(e.target.value)} />
          <p className="text-xs text-muted">
            The countdown uses this date. It follows the launch task: when tasks before launch slip, this date moves with them.
          </p>
        </div>
      </Panel>
      <Panel title="Fluoride-free launch template">
        <div className="grid gap-3">
          <p className="max-w-prose text-sm text-muted">
            Replaces all tasks with the generic 37-task starter plan. Your Salicare plan, its links and labels on tasks would be lost. You should not need this.
          </p>
          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              Replace all tasks?
              <button className={buttonClass} onClick={doReset} disabled={resetState === "busy"}>
                {resetState === "busy" ? "Replacing…" : "Replace tasks"}
              </button>
              <button className={ghostButtonClass} onClick={() => setConfirmReset(false)}>Cancel</button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <button className={ghostButtonClass} onClick={() => { setConfirmReset(true); setResetState("idle"); }}>Reset to template</button>
              {resetState === "done" && <span className="text-sm text-ok">Template restored.</span>}
            </div>
          )}
        </div>
      </Panel>
      <Panel title="Account">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">Signed in as <span className="text-fg">{session.user.email}</span>.</p>
          <button className={ghostButtonClass} onClick={signOut}>Sign out</button>
        </div>
      </Panel>
    </>
  );
}

function ProfilePanel() {
  const { session, members, setDisplayName } = useStore();
  const me = members.find((m) => m.userId === session.user.id);
  const [name, setName] = useState<string | null>(null);
  const value = name ?? me?.displayName ?? "";
  const [saved, setSaved] = useState(false);
  return (
    <Panel title="Your name">
      <form
        className="flex max-w-md flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setDisplayName(value);
          setSaved(true);
        }}
      >
        <input id="display-name" maxLength={80} className={cn(inputClass, "w-56")} placeholder="e.g. 김욱" value={value} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
        <button type="submit" className={ghostButtonClass}>Save</button>
        {saved && <span className="text-sm text-ok">Saved.</span>}
      </form>
      <p className="mt-2 text-xs text-muted">Shown on tasks assigned to you, instead of your email.</p>
    </Panel>
  );
}

function TeamPanel() {
  const { session, members, invites, isOwner, inviteMember, cancelInvite, removeMember } = useStore();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (await inviteMember(email)) {
      setSent(email.trim().toLowerCase());
      setEmail("");
    }
  }

  return (
    <Panel title="Team" aside={`${members.length} member${members.length === 1 ? "" : "s"}`}>
      <ul className="divide-y divide-line">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2 text-sm">
            <Avatar member={m} size="md" />
            <div className="min-w-0 flex-1">
              <div className="truncate">{memberName(m)} {m.userId === session.user.id && <span className="text-muted">(you)</span>}</div>
              <div className="truncate text-xs text-muted">{m.email}</div>
            </div>
            <Pill tone={m.role === "owner" ? "accent" : "muted"}>{m.role === "owner" ? "Owner" : "Member"}</Pill>
            {isOwner && m.role !== "owner" &&
              (removing === m.userId ? (
                <span className="flex items-center gap-2 text-xs">
                  Remove?
                  <button className="font-semibold text-bad" onClick={() => { removeMember(m.userId); setRemoving(null); }}>Remove</button>
                  <button className="text-muted" onClick={() => setRemoving(null)}>Keep</button>
                </span>
              ) : (
                <button className="text-muted hover:text-bad" aria-label={`Remove ${memberName(m)}`} onClick={() => setRemoving(m.userId)}>
                  <Trash2 className="size-4" />
                </button>
              ))}
          </li>
        ))}
        {invites.map((inv) => (
          <li key={inv} className="flex items-center gap-3 py-2 text-sm">
            <span className="inline-flex size-7 items-center justify-center rounded-full border border-dashed border-line text-[11px] text-muted">?</span>
            <div className="min-w-0 flex-1 truncate">{inv}</div>
            <Pill tone="warn">Invited</Pill>
            {isOwner && (
              <button className="text-muted hover:text-bad" aria-label={`Cancel invite for ${inv}`} onClick={() => cancelInvite(inv)}>
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {isOwner ? (
        <form onSubmit={invite} className="mt-3 grid gap-2">
          <div className="flex flex-wrap gap-2">
            <input id="invite-email" type="email" required className={cn(inputClass, "w-64")} placeholder="teammate@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setSent(null); }} />
            <button type="submit" className={buttonClass}>Invite</button>
          </div>
          {sent ? (
            <p className="text-sm text-ok">
              Invited {sent}. Send them the link <span className="font-mono select-all">{typeof window !== "undefined" ? window.location.origin : ""}</span>: when they create an account with this email and confirm it, they join automatically.
            </p>
          ) : (
            <p className="text-xs text-muted">The app doesn&apos;t send an email. Share the app&apos;s link with them yourself, for example on KakaoTalk.</p>
          )}
        </form>
      ) : (
        <p className="mt-3 text-xs text-muted">Only the owner can invite or remove people.</p>
      )}
    </Panel>
  );
}

function LabelsPanel() {
  const { labels, taskLabels, createLabel, updateLabel, deleteLabel } = useStore();
  const [name, setName] = useState("");
  const [color, setColor] = useState<Label["color"]>("teal");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const missing = SUGGESTED_LABELS.filter((s) => !labels.some((l) => l.name === s.name));

  async function addSuggested() {
    setAdding(true);
    for (const s of missing) await createLabel(s.name, s.color);
    setAdding(false);
  }

  return (
    <Panel title="Labels" aside={`${labels.length}`}>
      {labels.length === 0 && (
        <p className="mb-3 text-sm text-muted">Labels tag tasks by partner or topic, so you can filter the List and save views like &ldquo;Waiting on 동일제약&rdquo;.</p>
      )}
      <ul className="grid gap-2">
        {labels.map((l) => {
          const used = taskLabels.filter((x) => x.labelId === l.id).length;
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-3 text-sm">
              <LabelChip label={l} />
              <div className="flex gap-1" role="radiogroup" aria-label={`Colour of ${l.name}`}>
                {LABEL_COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={l.color === c} aria-label={c} onClick={() => updateLabel(l.id, { color: c })}
                    className={`flex size-4 items-center justify-center rounded-full ${LABEL_DOT[c]}`}>
                    {l.color === c && <Check className="size-3 text-white" />}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted">{used} task{used === 1 ? "" : "s"}</span>
              {deleting === l.id ? (
                <span className="flex items-center gap-2 text-xs">
                  Delete? It comes off {used} task{used === 1 ? "" : "s"}.
                  <button className="font-semibold text-bad" onClick={() => { deleteLabel(l.id); setDeleting(null); }}>Delete</button>
                  <button className="text-muted" onClick={() => setDeleting(null)}>Keep</button>
                </span>
              ) : (
                <button className="text-muted hover:text-bad" aria-label={`Delete ${l.name}`} onClick={() => setDeleting(l.id)}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          if (await createLabel(name, color)) setName("");
        }}
      >
        <input id="label-name" maxLength={40} className={cn(inputClass, "w-48")} placeholder="New label" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="flex gap-1" role="radiogroup" aria-label="New label colour">
          {LABEL_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)}
              className={`flex size-4 items-center justify-center rounded-full ${LABEL_DOT[c]}`}>
              {color === c && <Check className="size-3 text-white" />}
            </button>
          ))}
        </div>
        <button type="submit" className={ghostButtonClass}>Add label</button>
      </form>
      {missing.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-3 text-sm">
          <span className="text-muted">Suggested:</span>
          {missing.map((s) => (
            <LabelChip key={s.name} label={{ id: s.name, ...s }} />
          ))}
          <button className={ghostButtonClass} onClick={addSuggested} disabled={adding}>{adding ? "Adding…" : `Add ${missing.length === SUGGESTED_LABELS.length ? "all" : "the rest"}`}</button>
        </div>
      )}
    </Panel>
  );
}

function StarterViewsPanel() {
  const { views, labels, saveView } = useStore();
  const [busy, setBusy] = useState(false);
  const dongil = labels.find((l) => l.name === "동일제약");
  const starters: { name: string; filters: ViewFilters }[] = [
    { name: "Urgent this week", filters: { status: "open", due: "week" } },
    { name: "Overdue", filters: { status: "open", due: "overdue" } },
    { name: "Waiting on vendors", filters: { status: "waiting" } },
    ...(dongil ? [{ name: "동일제약", filters: { status: "open", labelId: dongil.id } as ViewFilters }] : []),
    { name: "Packaging (P4)", filters: { status: "open", phaseId: "p4" } },
  ];
  const missing = starters.filter((s) => !views.some((v) => v.name === s.name));

  async function add() {
    setBusy(true);
    for (const s of missing) await saveView(s.name, s.filters);
    setBusy(false);
  }

  return (
    <Panel title="Saved views" aside={`${views.length}`}>
      <p className="text-sm text-muted">
        Saved views appear in the sidebar. Make one from the List page: set the filters, then click &ldquo;Save these filters as a view&rdquo;.
      </p>
      {missing.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Starter views:</span>
          {missing.map((s) => (
            <Pill key={s.name}>{s.name}</Pill>
          ))}
          <button className={ghostButtonClass} onClick={add} disabled={busy}>{busy ? "Adding…" : "Add these"}</button>
        </div>
      )}
      {!dongil && missing.length > 0 && <p className="mt-2 text-xs text-muted">Add the suggested labels first to also get a 동일제약 view.</p>}
    </Panel>
  );
}

type SlackStatus = { channel: boolean; command: boolean; digest: boolean; databaseKey: boolean };

function SlackPanel() {
  const [status, setStatus] = useState<SlackStatus | null>(null);
  const [test, setTest] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/slack/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  async function sendTest() {
    setTest("sending");
    const res = await notifySlack({ type: "test" });
    setTest(res.sent ? "sent" : "failed");
    setTestError(res.sent ? null : res.error ?? "Slack didn't accept the message");
  }

  const row = (on: boolean | undefined, label: string, missing: string) => (
    <li className="flex items-start gap-2 text-sm">
      <span className={on ? "text-ok" : "text-muted"}>{on ? "●" : "○"}</span>
      <span>
        {label}
        {!on && status && <span className="block text-xs text-muted">Needs {missing} in Vercel.</span>}
      </span>
    </li>
  );

  return (
    <Panel title="Slack" aside={status ? (status.channel ? "Connected" : "Not set up") : ""}>
      {!status ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : (
        <ul className="grid gap-1.5">
          {row(status.channel, "Task updates in your channel", "SLACK_WEBHOOK_URL and SUPABASE_SERVICE_ROLE_KEY")}
          {row(status.digest, "Daily digest at 8 AM (Korea time)", "CRON_SECRET")}
          {row(status.command, "/task command", "SLACK_SIGNING_SECRET")}
        </ul>
      )}
      {status?.channel && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <button className={ghostButtonClass} onClick={sendTest} disabled={test === "sending"}>
            {test === "sending" ? "Sending…" : "Send a test message"}
          </button>
          {test === "sent" && <span className="text-ok">Sent. Check your Slack channel.</span>}
          {test === "failed" && <span className="text-bad">Didn&apos;t send: {testError}.</span>}
        </div>
      )}
    </Panel>
  );
}

type KakaoStatus = { configured: boolean; connected: boolean; lastSentAt?: string | null; lastError?: string | null };

const KAKAO_RESULT: Record<string, { tone: "ok" | "bad"; text: string }> = {
  connected: { tone: "ok", text: "Connected. Check KakaoTalk: a welcome message is in your 나와의 채팅." },
  denied: { tone: "bad", text: "You didn't allow KakaoTalk messages. Connect again and tick 카카오톡 메시지 전송." },
  expired: { tone: "bad", text: "The connection took too long. Click Connect KakaoTalk again." },
  error: { tone: "bad", text: "Kakao refused the connection. Check the Kakao app settings (Redirect URI and consent item), then try again." },
};

async function kakaoFetch(path: string, method = "GET") {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(path, { method, headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  return res.json().catch(() => ({}));
}

function KakaoPanel() {
  const [status, setStatus] = useState<KakaoStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  useEffect(() => {
    // Coming back from the Kakao login: show the result once, then tidy the address bar.
    const params = new URLSearchParams(window.location.search);
    const result = params.get("kakao");
    if (result && KAKAO_RESULT[result]) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the login result
      setMessage(KAKAO_RESULT[result]);
      window.history.replaceState(null, "", "/settings#kakao");
    }
    kakaoFetch("/api/kakao/status").then(setStatus);
  }, []);

  async function connect() {
    setBusy("connect");
    const res = await kakaoFetch("/api/kakao/connect", "POST");
    if (res.url) window.location.href = res.url;
    else {
      setBusy(null);
      setMessage({ tone: "bad", text: res.error ?? "Couldn't start the Kakao login." });
    }
  }

  async function test() {
    setBusy("test");
    const res = await kakaoFetch("/api/kakao/test", "POST");
    setBusy(null);
    setMessage(res.sent ? { tone: "ok", text: "Sent. Check 나와의 채팅 in KakaoTalk." } : { tone: "bad", text: `Didn't send: ${res.error ?? "unknown error"}.` });
    kakaoFetch("/api/kakao/status").then(setStatus);
  }

  async function disconnect() {
    setBusy("disconnect");
    await kakaoFetch("/api/kakao/disconnect", "POST");
    setBusy(null);
    setMessage({ tone: "ok", text: "Disconnected. No more KakaoTalk reminders." });
    kakaoFetch("/api/kakao/status").then(setStatus);
  }

  return (
    <div id="kakao" className="scroll-mt-6">
      <Panel title="KakaoTalk morning reminder" aside={status ? (status.connected ? "Connected" : status.configured ? "Not connected" : "Not set up") : ""}>
        <p className="text-sm text-muted">
          Every day at 8 AM (Korea time), a short message to your own KakaoTalk (나와의 채팅): D-day, overdue tasks, today&apos;s tasks and the next 7 days.
        </p>
        {!status ? (
          <p className="mt-3 text-sm text-muted">Checking…</p>
        ) : !status.configured ? (
          <p className="mt-3 text-sm text-muted">Needs KAKAO_REST_API_KEY in Vercel first.</p>
        ) : status.connected ? (
          <div className="mt-3 grid gap-2 text-sm">
            {status.lastSentAt && <p className="text-muted">Last sent {new Date(status.lastSentAt).toLocaleString()}.</p>}
            {status.lastError && <p className="text-bad">Last attempt failed: {status.lastError}. If it keeps failing, disconnect and connect again.</p>}
            <div className="flex flex-wrap gap-2">
              <button className={ghostButtonClass} onClick={test} disabled={!!busy}>{busy === "test" ? "Sending…" : "Send today's reminder now"}</button>
              <button className={ghostButtonClass} onClick={disconnect} disabled={!!busy}>Disconnect</button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <button className={buttonClass} onClick={connect} disabled={!!busy}>{busy === "connect" ? "Opening Kakao…" : "Connect KakaoTalk"}</button>
          </div>
        )}
        {message && <p className={`mt-3 text-sm ${message.tone === "ok" ? "text-ok" : "text-bad"}`}>{message.text}</p>}
      </Panel>
    </div>
  );
}
