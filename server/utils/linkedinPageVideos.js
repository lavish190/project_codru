// Class clips posted to the CuTe LinkedIn company page on a schedule.
//
// How it works (owner's plan, Dec 23 2026):
// - The team puts the month's videos in one Google Drive folder ("LinkedIn_Videos"; env LINKEDIN_VIDEO_FOLDER_ID can change it),
//   that admin@curiousteamlearning.com can open (the server reads Drive as that account), with a schedule.csv:
//     date,time,file,caption[,title][,timezone]
//     2027-01-04,11:00,b12-03-pressure.mp4,"Why does a pin go in so easily? ..."
//   date = YYYY-MM-DD, time = HH:mm (24 h), timezone defaults to Asia/Kolkata.
//   An .srt with the same name as a video (clip.mp4 + clip.srt) is uploaded as its captions.
// - Every 15 minutes the server reads schedule.csv and saves each row (LinkedInVideoPost).
//   Editing the file is how a time or caption changes; a row taken out of the file is dropped.
// - Every minute the server posts what is due: it downloads the clip from Drive, uploads it
//   with LinkedIn's Videos API and creates the post as the page (Posts API).
// The page is connected once in Integrations ("LinkedIn page"), with its own LinkedIn app
// that has the Community Management API (LinkedIn wants that product alone on an app).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { google } = require('googleapis');

const SocialConnection = require('../models/SocialConnection');
const LinkedInVideoPost = require('../models/linkedinVideoPostSchema');
const sendAutoNotification = require('./notify');
const { toLittleText } = require('./publishers/linkedinPublisher');
const { SOCIAL_LIMITS } = require('./socialLimits');
const { zonedDateTime } = require('./timezone');

const LINKEDIN_VERSION = () => process.env.LINKEDIN_API_VERSION || '202611';
// Owner's "LinkedIn_Videos" Drive folder (Dec 23 2026); env can point somewhere else later
const FOLDER_ID = () => (process.env.LINKEDIN_VIDEO_FOLDER_ID || '1NZ-4-ASZP9KN7mfxak8xex399cv4E4Lv').trim();
const SCHEDULE_FILE = 'schedule.csv';
const LATE_LIMIT_MS = 6 * 60 * 60 * 1000;      // a post more than 6 h late is skipped, not sent
const STUCK_MS = 45 * 60 * 1000;               // a post still "posting" after this is marked failed
const PROCESSING_WAIT_MS = 10 * 60 * 1000;     // how long to wait for LinkedIn to process a video
const MAX_VIDEO_BYTES = 5 * 1024 * 1024 * 1024; // LinkedIn's limit for page videos

// ---------- Google Drive ----------
let driveClient = null;
const drive = () => {
  if (driveClient) return driveClient;
  if (!process.env.GOOGLE_CLIENT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY) throw new Error('Google Drive is not set up on the server.');
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    // Same scope as the other Drive code: the Workspace admin authorised this one for the service account
    scopes: ['https://www.googleapis.com/auth/drive'],
    subject: 'admin@curiousteamlearning.com',
  });
  driveClient = google.drive({ version: 'v3', auth });
  return driveClient;
};

const listFolder = async (folderId) => {
  const files = [];
  let pageToken;
  do {
    const { data } = await drive().files.list({
      q: `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, size, mimeType)',
      pageSize: 200,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    files.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
};

const downloadText = async (fileId) => {
  const { data } = await drive().files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'text' });
  return String(data || '');
};

const downloadToTemp = async (fileId, ext = '.mp4') => {
  const tmp = path.join(os.tmpdir(), `li-video-${crypto.randomBytes(6).toString('hex')}${ext}`);
  const res = await drive().files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
  await pipeline(res.data, fs.createWriteStream(tmp));
  return tmp;
};

// ---------- schedule.csv ----------
// Small CSV reader: quoted fields may hold commas, line breaks and "" for a quote.
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
};

// Turns schedule.csv into rows, with a reason for each row that can't be used
const readSchedule = (text) => {
  const [header, ...lines] = parseCsv(text);
  if (!header) return { rows: [], problems: ['schedule.csv is empty'] };
  const col = Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), i]));
  const missing = ['date', 'time', 'file', 'caption'].filter((c) => col[c] === undefined);
  if (missing.length) return { rows: [], problems: [`schedule.csv needs the column(s): ${missing.join(', ')}`] };
  const rows = [];
  const problems = [];
  const seen = new Set();
  lines.forEach((cells, i) => {
    const get = (name) => (col[name] === undefined ? '' : String(cells[col[name]] || '').trim());
    const line = i + 2;
    const fileName = get('file');
    const caption = get('caption');
    const when = zonedDateTime(get('date'), get('time').padStart(5, '0'), get('timezone') || 'Asia/Kolkata');
    if (!fileName) return problems.push(`line ${line}: no file name`);
    if (seen.has(fileName)) return problems.push(`line ${line}: ${fileName} is listed twice`);
    if (!when) return problems.push(`line ${line}: date/time not understood (use 2027-01-04 and 11:00)`);
    if (caption.length > SOCIAL_LIMITS.linkedin.maxChars) return problems.push(`line ${line}: caption is longer than ${SOCIAL_LIMITS.linkedin.maxChars} characters`);
    seen.add(fileName);
    rows.push({ fileName, caption, title: get('title').slice(0, 200), scheduledAt: when.toDate() });
  });
  return { rows, problems };
};

// Reads schedule.csv from the Drive folder and brings the saved schedule in line with it
const syncLinkedInVideoSchedule = async () => {
  const folderId = FOLDER_ID();
  if (!folderId) return { skipped: 'LINKEDIN_VIDEO_FOLDER_ID is not set' };
  const files = await listFolder(folderId);
  const csv = files.find((f) => f.name.toLowerCase() === SCHEDULE_FILE);
  if (!csv) return { folderId, problems: [`${SCHEDULE_FILE} was not found in the folder`] };

  const { rows, problems } = readSchedule(await downloadText(csv.id));
  const byName = new Map(files.map((f) => [f.name, f]));
  let saved = 0;
  for (const row of rows) {
    const file = byName.get(row.fileName);
    if (!file) problems.push(`${row.fileName} is in ${SCHEDULE_FILE} but not in the folder`);
    const existing = await LinkedInVideoPost.findOne({ folderId, fileName: row.fileName });
    if (existing && (existing.status === 'posted' || existing.status === 'posting')) continue;
    // Captions: an .srt with the same name next to the video (clip.mp4 -> clip.srt)
    const srt = byName.get(row.fileName.replace(/\.[^.]+$/, '') + '.srt');
    const update = { caption: row.caption, title: row.title, scheduledAt: row.scheduledAt, driveFileId: file ? file.id : null, captionsFileId: srt ? srt.id : null };
    // A failed or dropped row comes back when the file gives it a new time (or lists it again)
    const reopen = !existing || existing.status === 'removed' ||
      (existing.status === 'failed' && existing.scheduledAt.getTime() !== row.scheduledAt.getTime());
    if (reopen) Object.assign(update, { status: 'scheduled', attempts: 0, error: null });
    await LinkedInVideoPost.updateOne({ folderId, fileName: row.fileName }, { $set: update }, { upsert: true });
    saved++;
  }
  // Rows taken out of the file are not posted
  const removed = await LinkedInVideoPost.updateMany(
    { folderId, status: 'scheduled', fileName: { $nin: rows.map((r) => r.fileName) } },
    { $set: { status: 'removed' } }
  );
  if (problems.length) console.warn('[LinkedIn page videos] schedule.csv:', problems.join(' | '));
  return { folderId, saved, removed: removed.modifiedCount || 0, problems };
};

// ---------- LinkedIn ----------
const reconnectError = (message) => Object.assign(new Error(message), { needsReconnect: true });

const liFetch = async (url, token, options = {}) => {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LINKEDIN_VERSION(),
      'X-Restli-Protocol-Version': '2.0.0',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) throw reconnectError('LinkedIn refused the page login. Reconnect the LinkedIn page in Integrations.');
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(`LinkedIn ${res.status}: ${data.message || res.statusText}`);
  }
  return res;
};

// Community Management apps may get refresh tokens; use them before the access token runs out
const refreshPageToken = async (conn) => {
  const res = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: conn.refreshToken,
      client_id: process.env.LINKEDIN_PAGE_CLIENT_ID,
      client_secret: process.env.LINKEDIN_PAGE_CLIENT_SECRET,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw reconnectError('The LinkedIn page connection could not be renewed. Reconnect it in Integrations.');
  conn.accessToken = data.access_token;
  conn.tokenExpiresAt = new Date(Date.now() + data.expires_in * 1000);
  conn.tokenIssuedAt = new Date();
  conn.expiryWarningsSent = [];
  if (data.refresh_token) conn.refreshToken = data.refresh_token;
  await conn.save();
  return conn;
};

const pageConnection = async () => {
  const conn = await SocialConnection.findOne({ provider: 'linkedin_page', accessToken: { $exists: true, $ne: '' } }).sort({ updatedAt: -1 });
  if (!conn) throw reconnectError('No LinkedIn page is connected. Connect it in Integrations.');
  const left = conn.tokenExpiresAt ? new Date(conn.tokenExpiresAt).getTime() - Date.now() : Infinity;
  if (left < 7 * 24 * 60 * 60 * 1000 && conn.refreshToken) return refreshPageToken(conn);
  if (left <= 0) throw reconnectError('The LinkedIn page connection has expired. Reconnect it in Integrations.');
  return conn;
};

// Uploads one video file for the page; returns the video URN once LinkedIn has processed it
const uploadVideo = async (filePath, orgUrn, token, captionsPath = null) => {
  const size = (await fs.promises.stat(filePath)).size;
  if (size > MAX_VIDEO_BYTES) throw new Error('The video is larger than LinkedIn allows (5 GB).');
  const init = await (await liFetch('https://api.linkedin.com/rest/videos?action=initializeUpload', token, {
    method: 'POST',
    body: JSON.stringify({ initializeUploadRequest: { owner: orgUrn, fileSizeBytes: size, uploadCaptions: !!captionsPath, uploadThumbnail: false } }),
  })).json();
  const { video, uploadToken = '', uploadInstructions = [], captionsUploadUrl } = init.value || {};
  if (!video || !uploadInstructions.length) throw new Error('LinkedIn did not start the video upload.');

  // Captions (SRT) matter on LinkedIn, where videos autoplay muted. Best effort: a failed
  // caption upload is logged and the video still goes out.
  if (captionsPath && captionsUploadUrl) {
    try {
      const res = await fetch(captionsUploadUrl, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: await fs.promises.readFile(captionsPath),
      });
      if (!res.ok) console.warn(`[LinkedIn page videos] captions upload failed (${res.status})`);
    } catch (err) {
      console.warn('[LinkedIn page videos] captions upload failed:', err.message);
    }
  }

  const handle = await fs.promises.open(filePath, 'r');
  const partIds = [];
  try {
    for (const part of uploadInstructions) {
      const length = part.lastByte - part.firstByte + 1;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, part.firstByte);
      const res = await fetch(part.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buffer });
      if (!res.ok) throw new Error(`LinkedIn video part upload failed (${res.status})`);
      partIds.push(res.headers.get('etag'));
    }
  } finally {
    await handle.close();
  }

  await liFetch('https://api.linkedin.com/rest/videos?action=finalizeUpload', token, {
    method: 'POST',
    body: JSON.stringify({ finalizeUploadRequest: { video, uploadToken, uploadedPartIds: partIds } }),
  });

  const deadline = Date.now() + PROCESSING_WAIT_MS;
  while (Date.now() < deadline) {
    const info = await (await liFetch(`https://api.linkedin.com/rest/videos/${encodeURIComponent(video)}`, token)).json();
    if (info.status === 'AVAILABLE') return video;
    if (info.status === 'PROCESSING_FAILED') throw new Error(`LinkedIn could not process the video${info.processingFailureReason ? `: ${info.processingFailureReason}` : ''}.`);
    await new Promise((r) => setTimeout(r, 10000));
  }
  throw new Error('LinkedIn was still processing the video after 10 minutes.');
};

const createPagePost = async ({ orgUrn, token, videoUrn, caption, title }) => {
  const res = await liFetch('https://api.linkedin.com/rest/posts', token, {
    method: 'POST',
    body: JSON.stringify({
      author: orgUrn,
      commentary: toLittleText(caption || ''),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      content: { media: { id: videoUrn, ...(title ? { title } : {}) } },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  });
  return res.headers.get('x-restli-id') || null;
};

const notifyFailure = async (app, conn, item, err) => {
  const userId = conn?.userId;
  if (!app || !userId) return;
  const message = err.needsReconnect
    ? `🔗 A LinkedIn page video (${item.fileName}) could not be posted: reconnect the LinkedIn page in Integrations.`
    : `⚠️ A LinkedIn page video (${item.fileName}) could not be posted: ${String(err.message).slice(0, 200)}`;
  await sendAutoNotification(app, userId, message, 'integrations', 'System').catch((e) => console.error('LinkedIn page notice failed:', e.message));
};

const postOne = async (app, item) => {
  let conn = null;
  let tmp = null;
  let tmpSrt = null;
  try {
    conn = await pageConnection();
    if (!item.driveFileId) throw new Error(`${item.fileName} was not found in the Drive folder.`);
    tmp = await downloadToTemp(item.driveFileId);
    if (item.captionsFileId) tmpSrt = await downloadToTemp(item.captionsFileId, '.srt').catch(() => null);
    const videoUrn = await uploadVideo(tmp, conn.providerAccountId, conn.accessToken, tmpSrt);
    await LinkedInVideoPost.updateOne({ _id: item._id }, { $set: { videoUrn } });
    const postUrn = await createPagePost({ orgUrn: conn.providerAccountId, token: conn.accessToken, videoUrn, caption: item.caption, title: item.title });
    await LinkedInVideoPost.updateOne({ _id: item._id }, { $set: { status: 'posted', postUrn, postedAt: new Date(), error: null } });
    console.log(`[LinkedIn page videos] posted ${item.fileName} -> ${postUrn}`);
  } catch (err) {
    console.error(`[LinkedIn page videos] ${item.fileName}:`, err.message);
    await LinkedInVideoPost.updateOne({ _id: item._id }, { $set: { status: 'failed', error: String(err.message).slice(0, 500) } });
    if (!conn) conn = await SocialConnection.findOne({ provider: 'linkedin_page' }).sort({ updatedAt: -1 }).catch(() => null);
    await notifyFailure(app, conn, item, err);
  } finally {
    if (tmp) fs.promises.unlink(tmp).catch(() => {});
    if (tmpSrt) fs.promises.unlink(tmpSrt).catch(() => {});
  }
};

let running = false;
// Posts every clip whose time has come (one at a time; a run that is still busy is skipped)
const postDueLinkedInVideos = async (app) => {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    await LinkedInVideoPost.updateMany(
      { status: 'posting', postingStartedAt: { $lt: new Date(now - STUCK_MS) } },
      { $set: { status: 'failed', error: 'Posting stopped part way (server restart?). Check the page, then give it a new time in schedule.csv if it is missing.' } }
    );
    const late = await LinkedInVideoPost.find({ status: 'scheduled', scheduledAt: { $lt: new Date(now - LATE_LIMIT_MS) } });
    for (const item of late) {
      await LinkedInVideoPost.updateOne({ _id: item._id, status: 'scheduled' }, { $set: { status: 'failed', error: 'Its time passed more than 6 hours ago, so it was not posted. Give it a new time in schedule.csv.' } });
    }
    for (;;) {
      const item = await LinkedInVideoPost.findOneAndUpdate(
        { status: 'scheduled', scheduledAt: { $lte: new Date() } },
        { $set: { status: 'posting', postingStartedAt: new Date() }, $inc: { attempts: 1 } },
        { sort: { scheduledAt: 1 }, returnDocument: 'after' }
      );
      if (!item) break;
      await postOne(app, item);
    }
  } catch (err) {
    console.error('[LinkedIn page videos] run failed:', err.message);
  } finally {
    running = false;
  }
};

module.exports = { syncLinkedInVideoSchedule, postDueLinkedInVideos, readSchedule, parseCsv };
