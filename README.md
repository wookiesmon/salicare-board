# Salicare Launch Board

Project management for the Salicare toothpaste launch: a 9-phase launch template, dashboard, kanban board, list and "My Tasks" views.

## Run it locally

```bash
npm install
npm run dev
```

Then open http://localhost:3000. Press `C` anywhere to add a task.

## Status

- [x] Steps 1–2: app shell, fluoride-free launch template (37 tasks, 9 phases), Home, My Tasks, Board (drag and drop), List, Settings
- [x] Steps 3–4: Supabase email login, workspaces and tasks in Postgres with row-level security (`supabase/migrations/`)
- [x] Step 5: records — Suppliers (with quotes) and Regulatory pages
- [x] Step 6: task dependencies ("blocked by") with automatic rescheduling down to the launch date, and a Timeline (Gantt) view
- [x] Step 7: team invites, assignees, labels and saved views (List filters, sidebar)
- [x] Step 8: Slack: channel updates, 8 AM digest (Vercel Cron) and the /task command (`src/app/api/slack`)
- [x] Step 9: KakaoTalk morning reminder (나에게 보내기) sent with the 8 AM digest (`src/app/api/kakao`)
- [ ] Next: calendar, Cmd-K
- [ ] Steps 8–9: Google Docs and KakaoTalk integrations, daily reminder
- [ ] Step 10: security pass, tests, deploy checklist

Stack: Next.js, TypeScript, Tailwind CSS, Supabase, dnd-kit, lucide icons. Deploys on Vercel.

The Supabase URL and publishable key default to the project's values in `src/lib/supabase.ts`; override them with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Never put the service-role key in this app.

## Slack setup

Set these in Vercel → Settings → Environment Variables, then redeploy:

| Variable | Where it comes from |
|---|---|
| `SLACK_WEBHOOK_URL` | Slack app → Incoming Webhooks → the channel's webhook URL |
| `SLACK_SIGNING_SECRET` | Slack app → Basic Information → App Credentials → Signing Secret |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → secret (service_role) key. Server-only; never expose it in the browser. |
| `CRON_SECRET` | Any long random string. Vercel sends it to the daily digest route. |

The `/task` slash command's Request URL is `https://salicare-board.vercel.app/api/slack/command`.

## KakaoTalk reminder setup

In Kakao Developers (developers.kakao.com), create an app, then:

- Platform → Web: site domain `https://salicare-board.vercel.app`
- Kakao Login: turn on, Redirect URI `https://salicare-board.vercel.app/api/kakao/callback`
- Consent items: 카카오톡 메시지 전송 (`talk_message`), optional consent

Set `KAKAO_REST_API_KEY` in Vercel (and `KAKAO_CLIENT_SECRET` if Client Secret is turned on), redeploy, then use Settings → KakaoTalk → Connect. Tokens are kept in `kakao_tokens`, which only the server can read.
