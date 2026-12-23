const express = require('express');
const { GRAPH_VERSION, GRAPH_BASE } = require("../utils/metaGraph");
const router = express.Router();
const User = require('../models/userSchema'); // Adjust path to your User model if needed
const SocialConnection = require('../models/SocialConnection');
const authenticate = require("../middleware/authenticate");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const PendingSocialConnect = require("../models/pendingSocialConnectSchema");

const PROVIDERS = ["linkedin", "linkedin_page", "facebook"];
const { isStaff } = require("../middleware/requireRole");

// The company page uses its own LinkedIn app (Community Management API must be the only
// product on it), so it has its own client id, secret and redirect URI.
// LinkedIn grants these with the Community Management API (rw_organization_admin includes reading
// which pages the person runs). LINKEDIN_PAGE_SCOPES can override them, space separated.
const LINKEDIN_PAGE_SCOPES_DEFAULT = "w_organization_social rw_organization_admin";
const liPageEnv = () => ({
  clientId: process.env.LINKEDIN_PAGE_CLIENT_ID,
  clientSecret: process.env.LINKEDIN_PAGE_CLIENT_SECRET,
  redirectUri: process.env.LINKEDIN_PAGE_REDIRECT_URI,
});

// Pages (organizations) the person is an administrator of, with their names
const fetchAdminOrganizations = async (accessToken) => {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "LinkedIn-Version": process.env.LINKEDIN_API_VERSION || "202611",
    "X-Restli-Protocol-Version": "2.0.0",
  };
  const aclRes = await fetch("https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED", { headers });
  const acl = await aclRes.json().catch(() => ({}));
  if (!aclRes.ok) throw new Error(acl.message || `LinkedIn page list failed (${aclRes.status})`);
  const urns = [...new Set((acl.elements || []).map((e) => e.organization).filter(Boolean))];
  return Promise.all(urns.map(async (urn) => {
    const id = urn.split(":").pop();
    const orgRes = await fetch(`https://api.linkedin.com/rest/organizations/${encodeURIComponent(id)}`, { headers });
    const org = orgRes.ok ? await orgRes.json().catch(() => ({})) : {};
    return { pageId: urn, name: org.localizedName || `LinkedIn page ${id}` };
  }));
};

// OAuth "state": signed, short-lived, tied to the user and provider
const makeState = (userId, provider) =>
  jwt.sign({ uid: String(userId), p: provider, n: crypto.randomBytes(8).toString("hex") }, process.env.TOKEN_SECRET, { expiresIn: "15m" });

const readState = (state, provider) => {
  try {
    const data = jwt.verify(String(state || ""), process.env.TOKEN_SECRET);
    return data.p === provider && data.uid ? data.uid : null;
  } catch {
    return null;
  }
};

// LinkedIn tokens last about 60 days and can't be refreshed: the user reconnects
const linkedinStatus = (conn) => {
  if (!conn) return { connected: false };
  const expiresAt = conn.tokenExpiresAt || null;
  const expired = expiresAt ? new Date(expiresAt).getTime() <= Date.now() : false;
  return { connected: !expired, expired, expiresAt, connectedAt: conn.tokenIssuedAt || conn.updatedAt || null };
};

// LinkedIn and Facebook photo links expire after a while, so refresh the saved one about once a week
const PICTURE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const fetchJson = async (url, headers = {}) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
  return res.ok ? res.json() : null;
};
const freshProfilePicture = async (conn, provider) => {
  if (!conn) return "";
  if (provider === "facebook" && !conn.facebookUserId) return ""; // connected before photos were saved: reconnect once
  const age = conn.profilePictureAt ? Date.now() - new Date(conn.profilePictureAt).getTime() : Infinity;
  if (age < PICTURE_MAX_AGE_MS) return conn.profilePicture || "";
  let picture = conn.profilePicture || "";
  try {
    if (provider === "linkedin") {
      const info = await fetchJson("https://api.linkedin.com/v2/userinfo", { Authorization: `Bearer ${conn.accessToken}` });
      if (!info) return picture; // LinkedIn didn't answer: keep the old photo and try again next time
      picture = typeof info.picture === "string" ? info.picture : "";
    } else {
      // Only Page tokens are saved, so ask with the app's own token (app id|app secret; stays on the server)
      const appToken = `${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`;
      const data = await fetchJson(`${GRAPH_BASE}/${encodeURIComponent(conn.facebookUserId)}/picture?redirect=false&type=large&access_token=${encodeURIComponent(appToken)}`);
      if (!data?.data) return picture;
      picture = data.data.is_silhouette ? "" : (data.data.url || "");
    }
    await SocialConnection.updateOne({ _id: conn._id }, { $set: { profilePicture: picture, profilePictureAt: new Date() } });
  } catch (err) {
    console.warn(`Could not refresh the ${provider} photo:`, err.message);
  }
  return picture;
};

// Public link to a Facebook Page's photo (Facebook redirects it to the current image, so it never goes stale)
const pagePictureUrl = (pageId) => `${GRAPH_BASE}/${encodeURIComponent(pageId)}/picture?type=square`;

// ==========================================
// 0. CHECK CONNECTION STATUS & GET PAGES
// ==========================================
router.get('/auth/connections', authenticate, async (req, res) => {
  try {
    const userId = req.user ? req.user._id : req.userId; 
    const connections = await SocialConnection.find({ userId });
    
    const fbConnection = connections.find(c => c.provider === 'facebook' && c.accessToken);
    const liPageRaw = connections.find(c => c.provider === 'linkedin_page' && c.accessToken);
    const liPage = linkedinStatus(liPageRaw);
    // With a refresh token the server renews the page login by itself
    const liPageOk = liPageRaw && (liPage.connected || !!liPageRaw.refreshToken);
    const liRaw = connections.find(c => c.provider === 'linkedin' && c.accessToken);
    const li = linkedinStatus(liRaw);
    const liConnection = li.connected ? liRaw : null;

    let defaultFacebookPageName = null;
    if (fbConnection && fbConnection.pages && fbConnection.defaultPageId) {
      const page = fbConnection.pages.find(p => p.pageId === fbConnection.defaultPageId);
      if (page) defaultFacebookPageName = page.name;
    }
    
    const [linkedinPhoto, facebookUserPhoto] = await Promise.all([
      freshProfilePicture(liConnection, "linkedin"),
      freshProfilePicture(fbConnection, "facebook"),
    ]);
    const fbPageId = fbConnection ? (fbConnection.defaultPageId || fbConnection.pages?.[0]?.pageId || null) : null;

    res.json({
      linkedin: !!liConnection,
      linkedinProfileName: liRaw ? liRaw.profileName : null,
      linkedinPhoto: linkedinPhoto || null,
      linkedinExpired: !!li.expired,
      linkedinExpiresAt: li.expiresAt || null,
      linkedinConnectedAt: li.connectedAt || null,
      
      facebook: !!fbConnection,
      facebookProfileName: fbConnection ? fbConnection.profileName : null, // 🚨 FIXED: Now sending the name
      facebookPhoto: facebookUserPhoto || null, // the person's own photo (Page photos come with facebookPages)
      facebookPagePhoto: fbPageId ? pagePictureUrl(fbPageId) : null,
      facebookPages: fbConnection && fbConnection.pages ? fbConnection.pages.map(p => ({ id: p.pageId, name: p.name, picture: pagePictureUrl(p.pageId) })) : [],
      defaultFacebookPageId: fbConnection ? fbConnection.defaultPageId : null,
      defaultFacebookPageName: defaultFacebookPageName,

      linkedinPage: !!liPageOk,
      linkedinPageName: liPageRaw ? liPageRaw.profileName : null,
      linkedinPageExpired: !!(liPageRaw && !liPageOk),
      linkedinPageExpiresAt: liPageRaw && !liPageRaw.refreshToken ? (liPage.expiresAt || null) : null,
      linkedinPageConnectedAt: liPageRaw ? (liPage.connectedAt || null) : null,
    });
  } catch (err) {
    console.error("Error fetching connections:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ==========================================
// 1. REDIRECT TO PROVIDER LOGIN (WITH BACKEND ROLE SECURITY)
// ==========================================
router.get('/auth/:provider/connect', authenticate, async (req, res) => {
  try {
    const { provider } = req.params;
    const userId = req.user ? req.user._id : req.userId;
    
    // 🚨 BACKEND SECURITY FIREWALL: Fetch user and verify role
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: "User not found" });

    const isStudent = user.Role?.toLowerCase() === 'student' || user.role?.toLowerCase() === 'student';
    const hasAdminOverride = user.socialOverride === true;

    if (isStudent && !hasAdminOverride) {
      return res.status(403).json({ 
        error: "Access Denied: Students are not permitted to connect social media accounts without Admin override." 
      });
    }

    // If they pass the security check, generate the Auth URL
    if (provider === 'linkedin_page') {
      // Posting as the company page is for the CuTe team only
      if (!isStaff(user)) return res.status(403).json({ error: "Only the CuTe team can connect the company LinkedIn page." });
      const env = liPageEnv();
      if (!env.clientId || !env.redirectUri) return res.status(503).json({ error: "The LinkedIn page app is not set up on the server yet." });
      const url = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${encodeURIComponent(env.clientId)}&redirect_uri=${encodeURIComponent(env.redirectUri)}&scope=${encodeURIComponent((process.env.LINKEDIN_PAGE_SCOPES || LINKEDIN_PAGE_SCOPES_DEFAULT).trim())}&state=${encodeURIComponent(makeState(userId, 'linkedin_page'))}`;
      return res.json({ url });
    }

    if (provider === 'linkedin') {
      const linkedInAuthUrl = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${process.env.LINKEDIN_CLIENT_ID}&redirect_uri=${process.env.LINKEDIN_REDIRECT_URI}&scope=w_member_social%20profile%20openid&state=${encodeURIComponent(makeState(userId, 'linkedin'))}`; 
      return res.json({ url: linkedInAuthUrl });
    }

    if (provider === 'facebook') {
      const redirectUri = process.env.FACEBOOK_REDIRECT_URI;
      const appId = process.env.FACEBOOK_APP_ID;
      const scopes = 'pages_show_list,pages_read_engagement,pages_manage_posts,public_profile';

      const fbAuthUrl =
        `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth` +
        `?client_id=${process.env.FACEBOOK_APP_ID}` +
        `&redirect_uri=${encodeURIComponent(process.env.FACEBOOK_REDIRECT_URI)}` +
        `&config_id=${process.env.FACEBOOK_CONFIG_ID}` +
        `&response_type=code` +
        `&override_default_response_type=true` +
        `&state=${encodeURIComponent(makeState(userId, 'facebook'))}`;

      return res.json({ url: fbAuthUrl });
    }

    return res.status(400).json({ error: "Unsupported provider" });

  } catch (error) {
    console.error("Auth connect error:", error);
    res.status(500).json({ error: "Server error during connection initialization" });
  }
});

// ==========================================
// 2. THE CALLBACK & TOKEN EXCHANGE
// ==========================================
router.get('/auth/:provider/callback', async (req, res, next) => {
  const { provider } = req.params;
  // Google sign-in has its own /auth/google/callback in app.js: let it through
  if (!PROVIDERS.includes(provider)) return next();
  const { code, state, error } = req.query;

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

  if (error) {
    console.error(`OAuth Error (${provider}):`, error);
    return res.redirect(`${frontendUrl}/?error=${provider}AuthFailed`);
  }

  const userId = readState(state, provider);
  if (!userId) {
    return res.redirect(`${frontendUrl}/?error=${provider}AuthExpired`);
  }

  // Hold the account until the logged-in user confirms it in the app
  const holdForConfirmation = async (data) => {
    const key = crypto.randomBytes(24).toString("hex");
    await PendingSocialConnect.create({ key, userId, provider, data });
    return res.redirect(`${frontendUrl}/dashboard?social_connect=${key}&provider=${provider}`);
  };

  // --- LINKEDIN CALLBACK ---
  if (provider === 'linkedin') {
    try {
      const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: code,
          client_id: process.env.LINKEDIN_CLIENT_ID,
          client_secret: process.env.LINKEDIN_CLIENT_SECRET,
          redirect_uri: process.env.LINKEDIN_REDIRECT_URI, 
        }),
      });

      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok) throw new Error(tokenData.error_description);

      const accessToken = tokenData.access_token;
      const expiresIn = tokenData.expires_in;

      const profileResponse = await fetch('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      
      const profileData = await profileResponse.json();
      if (!profileResponse.ok) throw new Error("Failed to fetch LinkedIn profile");

      const providerAccountId = `urn:li:person:${profileData.sub}`;
      const profileName = profileData.name;
      const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);

      return holdForConfirmation({
        providerAccountId, profileName, accessToken, tokenExpiresAt, tokenIssuedAt: new Date(), expiryWarningsSent: [],
        profilePicture: typeof profileData.picture === "string" ? profileData.picture : "", profilePictureAt: new Date()
      });
    } catch (err) {
      console.error("LinkedIn OAuth Error:", err);
      return res.redirect(`${frontendUrl}/?error=LinkedInTokenExchangeFailed`);
    }
  }

  // --- LINKEDIN COMPANY PAGE CALLBACK ---
  if (provider === 'linkedin_page') {
    try {
      const env = liPageEnv();
      const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: String(code || ''),
          client_id: env.clientId,
          client_secret: env.clientSecret,
          redirect_uri: env.redirectUri,
        }),
      });
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok) throw new Error(tokenData.error_description || 'token exchange failed');

      const pages = await fetchAdminOrganizations(tokenData.access_token);
      if (pages.length === 0) return res.redirect(`${frontendUrl}/dashboard?view=integrations&error=no_linkedin_pages_found`);
      // LINKEDIN_ORGANIZATION_ID picks the page when the person runs several
      const wanted = (process.env.LINKEDIN_ORGANIZATION_ID || '').trim();
      const page = pages.find((p) => wanted && p.pageId.endsWith(`:${wanted}`)) || pages[0];

      return holdForConfirmation({
        providerAccountId: page.pageId,
        profileName: page.name,
        accessToken: tokenData.access_token,
        tokenExpiresAt: new Date(Date.now() + tokenData.expires_in * 1000),
        tokenIssuedAt: new Date(),
        refreshToken: tokenData.refresh_token || undefined,
        expiryWarningsSent: [],
        defaultPageId: page.pageId,
        pages,
      });
    } catch (err) {
      console.error("LinkedIn page OAuth Error:", err);
      return res.redirect(`${frontendUrl}/?error=LinkedInPageConnectFailed`);
    }
  }

  // --- FACEBOOK CALLBACK ---
  if (provider === 'facebook') {
    try {
      const redirectUri = process.env.FACEBOOK_REDIRECT_URI;
      const appId = process.env.FACEBOOK_APP_ID;
      const appSecret = process.env.FACEBOOK_APP_SECRET;

      const tokenParams = new URLSearchParams({
        client_id: appId,
        redirect_uri: redirectUri,
        client_secret: appSecret,
        code: String(code),
      });

      const tokenRes = await fetch(`${GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`);
      const tokenData = await tokenRes.json();
      if (tokenData.error) throw new Error(tokenData.error.message);
      
      const shortLivedToken = tokenData.access_token;

      const longLivedParams = new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: shortLivedToken,
      });

      const longLivedRes = await fetch(`${GRAPH_BASE}/oauth/access_token?${longLivedParams.toString()}`);
      const longLivedData = await longLivedRes.json();
      if (longLivedData.error) throw new Error(longLivedData.error.message);
      
      const longLivedToken = longLivedData.access_token;

      // Fetch the user's actual personal name from Facebook
      const meRes = await fetch(`${GRAPH_BASE}/me?fields=id,name,picture.type(large)&access_token=${encodeURIComponent(longLivedToken)}`);
      const meData = await meRes.json();
      const fbUserName = meData.name || "Facebook User";
      const fbUserPicture = meData.picture?.data && !meData.picture.data.is_silhouette ? (meData.picture.data.url || "") : "";

      // Fetch the User's Pages
      const pagesRes = await fetch(`${GRAPH_BASE}/me/accounts?access_token=${encodeURIComponent(longLivedToken)}`);
      const pagesData = await pagesRes.json();

      if (!pagesData.data || pagesData.data.length === 0) {
        return res.redirect(`${frontendUrl}/?error=no_facebook_pages_found`);
      }

      const allPages = pagesData.data.map(page => ({
        pageId: page.id,
        name: page.name,
        accessToken: page.access_token
      }));

      const defaultPage = allPages[0];

      return holdForConfirmation({
        providerAccountId: defaultPage.pageId,
        accessToken: defaultPage.accessToken,
        profileName: fbUserName,
        facebookUserId: meData.id || null,
        profilePicture: fbUserPicture,
        profilePictureAt: new Date(),
        defaultPageId: defaultPage.pageId,
        pages: allPages
      });
    } catch (err) {
      console.error("Facebook OAuth processing error:", err);
      return res.redirect(`${frontendUrl}/?error=FacebookTokenExchangeFailed`);
    }
  }

  return res.status(400).json({ error: "Unsupported provider" });
});

// ==========================================
// 3. CONFIRM THE CONNECTION (must be the same logged-in user who started it)
// ==========================================
router.post('/auth/:provider/finalize', authenticate, async (req, res) => {
  try {
    const { provider } = req.params;
    const key = typeof req.body?.key === "string" ? req.body.key : "";
    if (!PROVIDERS.includes(provider) || !/^[a-f0-9]{48}$/.test(key)) {
      return res.status(400).json({ error: "Invalid connection link" });
    }
    const pending = await PendingSocialConnect.findOneAndDelete({ key, provider });
    if (!pending) return res.status(404).json({ error: "This connection link has expired. Please connect again." });
    if (pending.userId.toString() !== String(req.userId)) {
      return res.status(403).json({ error: "This connection was started from a different account. Please connect again from your own settings." });
    }
    await SocialConnection.findOneAndUpdate(
      { userId: pending.userId, provider },
      { ...pending.data, updatedAt: new Date() },
      { upsert: true, returnDocument: "after" }
    );
    res.json({ success: true, provider });
  } catch (err) {
    console.error("Social finalize error:", err);
    res.status(500).json({ error: "Could not save the connection" });
  }
});

// ==========================================
// 4. DISCONNECT
// ==========================================
router.delete('/auth/:provider/disconnect', authenticate, async (req, res) => {
  try {
    const { provider } = req.params;
    if (!PROVIDERS.includes(provider)) return res.status(400).json({ error: "Unsupported provider" });
    await SocialConnection.deleteOne({ userId: req.userId, provider });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Could not disconnect" });
  }
});

module.exports = router;