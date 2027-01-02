import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { createAdminSupabaseClient } from '../db/supabase.js';

const createMessageSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  body: z.string().trim().min(1, 'Message is required').max(1000),
});

const upsertReleaseSchema = z.object({
  platform: z.enum(['android', 'ios']).optional().default('android'),
  latest_version: z.string().trim().min(1).max(32),
  latest_version_code: z.coerce.number().int().min(1).max(100000),
  download_url: z.string().trim().url('Download URL must be a valid https:// URL').max(2048),
  release_notes: z.string().trim().max(1000).optional().default(''),
  force_update: z.boolean().optional().default(false),
});

function timingSafeMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyAdmin(config: AppConfig, request: FastifyRequest, reply: FastifyReply): boolean {
  if (!config.ADMIN_SECRET || config.ADMIN_SECRET.length < 6) {
    void reply.code(503).send({
      error: 'AdminNotConfigured',
      message: 'Set ADMIN_SECRET (min 6 chars) in server environment variables to enable /admin.',
    });
    return false;
  }
  const provided = String(request.headers['x-admin-secret'] ?? '');
  if (!provided || !timingSafeMatch(config.ADMIN_SECRET, provided)) {
    void reply.code(401).send({
      error: 'Unauthorized',
      message: 'Invalid admin password.',
    });
    return false;
  }
  return true;
}

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Win | Care Message Admin</title>
  <style>
    :root { --bg:#FAF9F7; --surface:#FFFFFF; --border:#E9E3DC; --text:#181516; --muted:#645C60; --rose:#C84B59; --rose-soft:#FBECEF; --ok:#1D7A5F; --ok-soft:#E6F5F0; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:var(--bg); color:var(--text); padding:20px; }
    .wrap { max-width: 560px; margin: 0 auto; }
    .header { display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; }
    .badge { font-size:11px; font-weight:700; letter-spacing:0.08em; color:var(--rose); background:var(--rose-soft); padding:4px 10px; border-radius:999px; }
    h1 { font-size:22px; margin:4px 0 0; }
    .card { background:var(--surface); border:1px solid var(--border); border-radius:16px; padding:20px; margin-bottom:16px; }
    label { display:block; font-size:12px; font-weight:600; color:var(--muted); margin-bottom:6px; }
    input, textarea { width:100%; border:1px solid var(--border); border-radius:10px; padding:11px 12px; font-size:14px; font-family:inherit; background:#F8F5F1; color:var(--text); margin-bottom:12px; }
    textarea { min-height:96px; resize:vertical; }
    button { border:none; border-radius:999px; padding:11px 20px; font-size:14px; font-weight:600; cursor:pointer; }
    .btn-primary { background:var(--rose); color:#fff; width:100%; }
    .btn-secondary { background:#181516; color:#fff; }
    .btn-del { background:transparent; color:#B93838; font-size:12px; padding:4px 8px; }
    .status { font-size:13px; padding:10px 12px; border-radius:10px; margin-bottom:12px; display:none; }
    .status.ok { display:block; background:var(--ok-soft); color:var(--ok); }
    .status.err { display:block; background:#FCEAEA; color:#B93838; }
    .msg-item { border-top:1px solid var(--border); padding:12px 0; }
    .msg-item:first-child { border-top:none; padding-top:0; }
    .msg-top { display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .msg-title { font-weight:700; font-size:14px; }
    .msg-body { font-size:13.5px; color:var(--muted); margin:6px 0; white-space:pre-wrap; line-height:1.5; }
    .msg-meta { font-size:11.5px; color:#968D91; display:flex; gap:10px; align-items:center; }
    .pill-read { background:var(--ok-soft); color:var(--ok); padding:2px 8px; border-radius:999px; font-weight:600; }
    .pill-unread { background:var(--rose-soft); color:var(--rose); padding:2px 8px; border-radius:999px; font-weight:600; }
    .hidden { display:none; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <span class="badge">FOR WIN</span>
        <h1>Notification Admin</h1>
      </div>
      <button id="logoutBtn" class="btn-del hidden" onclick="logout()">Lock</button>
    </div>

    <div id="loginCard" class="card">
      <label for="secretInput">Admin Password (ADMIN_SECRET)</label>
      <input id="secretInput" type="password" placeholder="Enter your admin password" />
      <div id="loginErr" class="status"></div>
      <button class="btn-secondary" style="width:100%" onclick="login()">Unlock Admin Panel</button>
    </div>

    <div id="appArea" class="hidden">
      <div class="card">
        <div id="sendStatus" class="status"></div>
        <label for="titleInput">Notification Title (ခေါင်းစဉ်)</label>
        <input id="titleInput" type="text" maxlength="120" placeholder="e.g. Win အတွက် မှာစကားလေး" />
        <label for="bodyInput">Notification Message (ပို့ချင်တဲ့ စာသား)</label>
        <textarea id="bodyInput" maxlength="1000" placeholder="ရေများများသောက်ပြီး ဂရုစိုက်ပါနော်..."></textarea>
        <button class="btn-primary" onclick="sendMessage()">Send Notification to Win</button>
      </div>

      <div class="card">
        <div class="msg-top" style="margin-bottom:12px">
          <strong style="font-size:14px">Comfort &amp; Coupon Requests from Win</strong>
          <button class="btn-del" style="color:var(--muted)" onclick="loadComfort()">Refresh</button>
        </div>
        <div id="comfortList" style="font-size:13px;color:var(--muted)">Loading...</div>
      </div>

      <div class="card">
        <div class="msg-top" style="margin-bottom:12px">
          <strong style="font-size:14px">App Update / Release (In-App Pop-Up)</strong>
        </div>
        <div id="relStatus" class="status"></div>
        <label for="relVer">Latest Version Name (e.g. 1.0.2)</label>
        <input id="relVer" type="text" placeholder="1.0.2" />
        <label for="relCode">Version Code (must be higher than installed app, e.g. 4)</label>
        <input id="relCode" type="number" min="1" placeholder="4" />
        <label for="relUrl">APK Download URL (EAS / GitHub Releases)</label>
        <input id="relUrl" type="url" placeholder="https://expo.dev/artifacts/eas/..." />
        <label for="relNotes">What's New (Release Notes)</label>
        <textarea id="relNotes" style="min-height:70px" placeholder="UI အသစ်နဲ့ Notification ပြင်ဆင်ပြီးပါပြီ..."></textarea>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;cursor:pointer">
          <input id="relForce" type="checkbox" style="width:auto;margin:0" />
          <span>Force Update (hide "Later" button)</span>
        </label>
        <button class="btn-secondary" style="width:100%" onclick="saveRelease()">Publish App Update</button>
      </div>

      <div class="card">
        <div class="msg-top" style="margin-bottom:12px">
          <strong style="font-size:14px">Sent Messages</strong>
          <button class="btn-del" style="color:var(--muted)" onclick="loadMessages()">Refresh</button>
        </div>
        <div id="messagesList" style="font-size:13px;color:var(--muted)">Loading...</div>
      </div>
    </div>
  </div>

  <script>
    const KEY = 'win_admin_secret';
    let secret = sessionStorage.getItem(KEY) || '';

    function showStatus(elId, type, text) {
      const el = document.getElementById(elId);
      el.className = 'status ' + type;
      el.textContent = text;
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: { 'Content-Type': 'application/json', 'x-admin-secret': secret, ...(opts.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Request failed (' + res.status + ')');
      return data;
    }

    async function login() {
      secret = document.getElementById('secretInput').value.trim();
      if (!secret) return showStatus('loginErr', 'err', 'Please enter your admin password.');
      try {
        await api('/admin/api/messages');
        sessionStorage.setItem(KEY, secret);
        document.getElementById('loginCard').classList.add('hidden');
        document.getElementById('appArea').classList.remove('hidden');
        document.getElementById('logoutBtn').classList.remove('hidden');
        loadMessages();
        loadRelease();
        loadComfort();
      } catch (e) {
        showStatus('loginErr', 'err', e.message);
      }
    }

    function logout() {
      sessionStorage.removeItem(KEY);
      secret = '';
      location.reload();
    }

    async function sendMessage() {
      const title = document.getElementById('titleInput').value.trim();
      const body = document.getElementById('bodyInput').value.trim();
      if (!title || !body) return showStatus('sendStatus', 'err', 'Title and message are required.');
      try {
        const res = await api('/admin/api/messages', { method: 'POST', body: JSON.stringify({ title, body }) });
        document.getElementById('titleInput').value = '';
        document.getElementById('bodyInput').value = '';
        const sent = res.push && res.push.sent ? res.push.sent : 0;
        const statusMsg = sent > 0
          ? 'Sent push notification to Win (' + sent + ' device)!'
          : 'Saved! (Win has not enabled Reminders in Profile yet, so it will notify when she opens the app.)';
        showStatus('sendStatus', 'ok', statusMsg);
        loadMessages();
      } catch (e) {
        showStatus('sendStatus', 'err', e.message);
      }
    }

    async function delMsg(id) {
      try {
        await api('/admin/api/messages/' + id, { method: 'DELETE' });
        loadMessages();
      } catch (e) {
        alert(e.message);
      }
    }

    function esc(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
    }

    async function loadMessages() {
      const list = document.getElementById('messagesList');
      try {
        const { messages } = await api('/admin/api/messages');
        if (!messages.length) { list.textContent = 'No messages sent yet.'; return; }
        list.innerHTML = messages.map((m) => \`
          <div class="msg-item">
            <div class="msg-top">
              <span class="msg-title">\${esc(m.title)}</span>
              <button class="btn-del" onclick="delMsg('\${m.id}')">Delete</button>
            </div>
            <div class="msg-body">\${esc(m.body)}</div>
            <div class="msg-meta">
              <span class="\${m.is_read ? 'pill-read' : 'pill-unread'}">\${m.is_read ? 'Read by Win' : 'Pending pop-up'}</span>
              <span>\${new Date(m.created_at).toLocaleString()}</span>
            </div>
          </div>
        \`).join('');
      } catch (e) {
        list.textContent = e.message;
      }
    }

    async function loadComfort() {
      const el = document.getElementById('comfortList');
      try {
        const { requests } = await api('/admin/api/comfort');
        if (!requests.length) { el.textContent = 'No comfort requests yet.'; return; }
        el.innerHTML = requests.map((r) => \`
          <div class="msg-item">
            <div class="msg-top">
              <span class="msg-title">\${esc(r.label)}</span>
              \${r.is_done ? '' : '<button class="btn-del" style="color:var(--ok)" onclick="doneComfort(\\'' + r.id + '\\')">Mark Done</button>'}
            </div>
            <div class="msg-meta">
              <span class="\${r.is_done ? 'pill-read' : 'pill-unread'}">\${r.is_done ? 'Handled' : 'Needs Kaung'}</span>
              <span>\${new Date(r.created_at).toLocaleString()}</span>
            </div>
          </div>
        \`).join('');
      } catch (e) { el.textContent = e.message; }
    }

    async function doneComfort(id) {
      try { await api('/admin/api/comfort/' + id + '/done', { method: 'POST' }); loadComfort(); } catch (e) { alert(e.message); }
    }

    async function loadRelease() {
      try {
        const { release } = await api('/admin/api/release');
        if (!release) return;
        document.getElementById('relVer').value = release.latest_version || '';
        document.getElementById('relCode').value = release.latest_version_code || '';
        document.getElementById('relUrl').value = release.download_url || '';
        document.getElementById('relNotes').value = release.release_notes || '';
        document.getElementById('relForce').checked = Boolean(release.force_update);
      } catch {}
    }

    async function saveRelease() {
      const latest_version = document.getElementById('relVer').value.trim();
      const latest_version_code = Number(document.getElementById('relCode').value);
      const download_url = document.getElementById('relUrl').value.trim();
      const release_notes = document.getElementById('relNotes').value.trim();
      const force_update = document.getElementById('relForce').checked;
      if (!latest_version || !latest_version_code || !download_url) {
        return showStatus('relStatus', 'err', 'Version, version code, and download URL are required.');
      }
      try {
        await api('/admin/api/release', {
          method: 'PUT',
          body: JSON.stringify({ platform: 'android', latest_version, latest_version_code, download_url, release_notes, force_update }),
        });
        showStatus('relStatus', 'ok', 'Published! Win will see the Update pop-up next time she opens the app.');
      } catch (e) {
        showStatus('relStatus', 'err', e.message);
      }
    }

    if (secret) {
      document.getElementById('secretInput').value = secret;
      login();
    }
  </script>
</body>
</html>`;

export async function registerAdminRoutes(app: FastifyInstance, config: AppConfig): Promise<void> {
  // Web Admin Panel UI
  app.get('/admin', async (_request, reply) => {
    return reply.code(200).header('Content-Type', 'text/html; charset=utf-8').send(ADMIN_HTML);
  });

  // List sent messages
  app.get('/admin/api/messages', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const adminClient = createAdminSupabaseClient(config);
    const { data, error } = await adminClient
      .from('gift_messages')
      .select('id, title, body, is_read, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }
    return reply.code(200).send({ messages: data ?? [] });
  });

  // Send a new notification message to Win (DB + real Expo Push Notification to notification bar)
  app.post('/admin/api/messages', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const body = createMessageSchema.parse(request.body);
    const adminClient = createAdminSupabaseClient(config);

    const { data, error } = await adminClient
      .from('gift_messages')
      .insert({
        recipient_user_id: null,
        title: body.title,
        body: body.body,
      })
      .select('id, title, body, is_read, created_at')
      .single();

    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }

    // Deliver real remote push notifications to all registered ExponentPushToken devices
    let sent = 0;
    let failed = 0;
    const { data: tokenRows } = await adminClient
      .from('push_tokens')
      .select('token')
      .eq('enabled', true);

    const expoTokens = (tokenRows ?? [])
      .map((r) => String(r.token ?? ''))
      .filter((tok) => tok.startsWith('ExponentPushToken[') || tok.startsWith('ExpoPushToken['));

    if (expoTokens.length > 0) {
      const messages = expoTokens.map((to) => ({
        to,
        title: body.title,
        body: body.body,
        sound: 'default',
        priority: 'high',
        channelId: 'reminders',
      }));

      try {
        const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(messages),
        });
        if (pushRes.ok) {
          sent = expoTokens.length;
        } else {
          failed = expoTokens.length;
        }
      } catch {
        failed = expoTokens.length;
      }
    }

    return reply.code(201).send({
      message: data,
      push: { targets: expoTokens.length, sent, failed },
    });
  });

  // Delete a sent message
  app.delete('/admin/api/messages/:id', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const adminClient = createAdminSupabaseClient(config);

    const { error } = await adminClient.from('gift_messages').delete().eq('id', params.id);
    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }
    return reply.code(200).send({ deleted: true });
  });

  // List comfort & coupon requests from Win
  app.get('/admin/api/comfort', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const adminClient = createAdminSupabaseClient(config);
    const { data, error } = await adminClient
      .from('comfort_requests')
      .select('id, request_type, label, is_done, created_at')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    return reply.code(200).send({ requests: data ?? [] });
  });

  app.post('/admin/api/comfort/:id/done', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const adminClient = createAdminSupabaseClient(config);
    const { error } = await adminClient
      .from('comfort_requests')
      .update({ is_done: true })
      .eq('id', params.id);
    if (error) return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    return reply.code(200).send({ done: true });
  });

  // Get current published release metadata
  app.get('/admin/api/release', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const adminClient = createAdminSupabaseClient(config);
    const { data, error } = await adminClient
      .from('app_releases')
      .select('platform, latest_version, latest_version_code, download_url, release_notes, force_update, updated_at')
      .eq('platform', 'android')
      .maybeSingle();

    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }
    return reply.code(200).send({ release: data ?? null });
  });

  // Publish or update latest app release for in-app update prompts
  app.put('/admin/api/release', async (request, reply) => {
    if (!verifyAdmin(config, request, reply)) return;
    const body = upsertReleaseSchema.parse(request.body);
    const adminClient = createAdminSupabaseClient(config);

    const { data, error } = await adminClient
      .from('app_releases')
      .upsert(
        {
          platform: body.platform,
          latest_version: body.latest_version,
          latest_version_code: body.latest_version_code,
          download_url: body.download_url,
          release_notes: body.release_notes,
          force_update: body.force_update,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'platform' },
      )
      .select('platform, latest_version, latest_version_code, download_url, release_notes, force_update, updated_at')
      .single();

    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }
    return reply.code(200).send({ release: data });
  });
}
