// ==UserScript==
// @name         COS Apps
// @namespace    https://github.com/hdan00/cos-local-download
// @version      1.0.11
// @description  The four COS apps in one script: Offer Sorter 1.20.3, Rewards Tracker 1.15.2, Redemption List 0.13.3, Gift Card Wallet 1.8.4.
// @author       hdan00
// @icon         https://www.google.com/s2/favicons?sz=64&domain=capitaloneshopping.com
// @match        https://capitaloneshopping.com/*
// @match        https://www.capitaloneshopping.com/*
// @match        http://localhost/setup*
// @match        http://127.0.0.1/setup*
// @grant        none
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/hdan00/cos-local-download/main/cos-apps.meta.js
// @downloadURL  https://raw.githubusercontent.com/hdan00/cos-local-download/main/cos-apps.user.js
// ==/UserScript==

// Built by tools/build-apps.mjs of COS Local from the four apps. A change here is lost with the next build.
(function () {
  'use strict';
  const VERSION = '1.0.11';

  // The setup page of COS Local, known by its tag: only say that this script runs.
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    const tell = () => { if (document.querySelector('meta[name="cos-local"]')) document.documentElement.setAttribute('data-cos-apps', VERSION); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tell); else tell();
    return;
  }

  window.__cosApps = VERSION; // the separate apps see this, and leave the work to this script
  const waiting = [], mine = {};
  // An old separate copy that starts after this script replaces the app's marker with its own.
  window.__cosAppsTwice = () => Object.keys(mine).filter((key) => window[mine[key].marker] !== mine[key].app);
  function start(key, name, marker, early, app) {
    const run = () => {
      if (window[marker]) return; // a separate copy of this app runs already
      try { app(); } catch (e) { console.error('[COS Apps] ' + name + ' stopped:', e); }
      if (window[marker]) mine[key] = { marker, app: window[marker] };
    };
    if (!early) waiting.push(run);
    else if (location.hostname === 'capitaloneshopping.com') run();
  }

  start("sorter", "Offer Sorter", "__cossorter", true, () => {
(function (GM_info, COS_APPS_BUNDLE) {
/* >>> cos-sorter.user.js 1.20.3 */
(function() {
  'use strict';
  if (window.__cosApps && typeof COS_APPS_BUNDLE === 'undefined') return; // COS Apps already runs this app

  // =============================================
  // PHASE 1: Inject data layer into page context
  // via <script> tag (must happen before page JS)
  // =============================================
  const _injScript = document.createElement('script');
  _injScript.textContent = `
// This script runs in the page context (not content script sandbox)
// It can access window.__remixContext and intercept fetch calls

(function() {
  'use strict';

  const ALL_ITEMS = [];
  const SEEN_KEYS = new Set();
  let nextPageToken = null;

  // =============================================
  // PARSING
  // =============================================
  function parseCashback(cashbackStr) {
    if (!cashbackStr) return { value: 0, type: 'unknown', raw: '' };
    const raw = cashbackStr.trim();
    const upTo = raw.match(/up\\s+to\\s+([\\d.]+)%/i);
    if (upTo) return { value: parseFloat(upTo[1]), type: 'percentage', raw };
    const pct = raw.match(/([\\d.]+)%/);
    if (pct) return { value: parseFloat(pct[1]), type: 'percentage', raw };
    const dollar = raw.match(/\\$([\\d,.]+)/);
    if (dollar) return { value: parseFloat(dollar[1].replace(/,/g, '')), type: 'dollar', raw };
    return { value: 0, type: 'unknown', raw };
  }

  // Extract cashback from free-form text (bonus offers, promos, etc.)
  // Handles: "Get $50 back", "Earn $100 when you spend $200", "$25 bonus",
  //          "Get $50 when you spend $50", "20% back", "earn 5% back"
  function parseCashbackFromText(text) {
    if (!text) return null;

    // Reject sale/discount language: "50% off", "save $20", "discount", "sale"
    // are MERCHANT promotions, not C1S cashback. Only allow them through if
    // the text also contains an explicit cashback anchor.
    const isDiscount = /\\b(?:off|sale|discount|save)\\b/i.test(text);
    const hasCashbackAnchor = /(?:cash\\s*back|cashback|back\\b|reward|rebate)/i.test(text);
    if (isDiscount && !hasCashbackAnchor) return null;

    // "$X back" or "$X cash back" / "$X cashback"
    const backDollar = text.match(/\\$([\\d,.]+)\\s*(?:cash\\s*back|cashback|back|reward|rebate)/i);
    if (backDollar) return '$' + backDollar[1];

    // "X% back" or "X% cash back" / "X% cashback"
    const backPct = text.match(/([\\d.]+)%\\s*(?:cash\\s*back|cashback|back|reward|rebate)/i);
    if (backPct) return backPct[1] + '%';

    // "Get/Earn/Receive $X" — these verbs explicitly imply cashback in C1S copy
    const earnDollar = text.match(/(?:get|earn|receive)\\s+\\$([\\d,.]+)/i);
    if (earnDollar) return '$' + earnDollar[1];

    // "$X bonus" or "$X reward" or "$X credit" (NOT "$X off" — that's a discount)
    const bonusDollar = text.match(/\\$([\\d,.]+)\\s*(?:bonus|reward|credit)/i);
    if (bonusDollar) return '$' + bonusDollar[1];

    // No safe fallback. Bare percentages and lone dollar amounts in marketing copy
    // are almost always merchant discounts, NOT cashback. Refuse to guess —
    // downstream code will show "Soon" / empty rather than a misleading rate.
    return null;
  }

  function extractDomain(item) {
    // Priority order: explicit domain field > mirage trackProps.tld > legacy destDomain query param
    if (item.domain) return item.domain;
    // C1S migrated to /api/v3/r?d=... hrefs which no longer expose destDomain.
    // The domain is reliably available in __mirage.trackProps.tld for all feed items.
    const tld = item.__mirage?.trackProps?.tld;
    if (tld) return tld;
    // Legacy fallback — for old /api/v1/redirectV2?destDomain=... URLs
    const href = item.href || item.cta?.href || '';
    const m = href.match(/destDomain=([^&]+)/);
    return m ? m[1] : '';
  }

  // ── Canonical brand identity — KEEP IDENTICAL across all COS scripts ──
  // A brand's key is its domain when known, else a slug of its name — the same
  // identity the dashboard's brandKey and the collector use to join a
  // brand across accounts. Domain wins, so a feed RENAME never changes the key.
  // If you edit this, update the copy in every cos-*.user.js + collector.user.js.
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const brandKey = (domain, name) => (domain ? String(domain).toLowerCase().trim() : slug(name));

  // =============================================
  // NORMALIZATION
  // =============================================
  // Detects items where stats.cashback was mirrored from a sale/discount title.
  // E.g., primaryText "Up to 50% Off Epic Memorial Day Sale" + stats.cashback "50%" —
  // the 50% is the merchant's discount, not C1S's cashback rate. These items are
  // typically event_placement / solo_event surfacing a sale, not a cashback offer.
  function isMirroredSaleCashback(item) {
    const text = (item.primaryText || '') + ' ' + (item.title || '') + ' ' + (item.secondaryText || '');
    const cb = item.stats?.cashback;
    if (!cb) return false;
    // Match "X% off", "Up to X% off", "X% discount", "Save X%", etc.
    const saleMatch = text.match(/(?:up\\s*to\\s*)?(\\d+(?:\\.\\d+)?)%\\s*(?:off|discount|sale)/i)
                   || text.match(/save\\s+(\\d+(?:\\.\\d+)?)%/i);
    if (!saleMatch) return false;
    const cbMatch = cb.match(/(\\d+(?:\\.\\d+)?)%/);
    if (!cbMatch) return false;
    // Same number AND no rewardMaxPayout → almost certainly a sale being mirrored.
    // Legitimate cashback offers virtually always have a max payout cap.
    return saleMatch[1] === cbMatch[1] && !item.stats?.rewardMaxPayout;
  }

  // The feed shows some deals a day or more ahead. Until the start they pay nothing,
  // so they are marked when they are read and kept apart from live offers everywhere
  // (getItems / getUpcoming). Without a date the words decide: an "upcoming",
  // "tomorrow" or "future" tile has not started.
  function startsLater(startDate, words) {
    const t = startDate ? Date.parse(startDate) : NaN;
    return isNaN(t) ? /upcoming|tomorrow|future/i.test(words) : t > Date.now();
  }

  // Has an offer ended? Its link has an end of its own, and that counts too. A date
  // without a time means that whole day in California.
  function hasEnded(it) {
    const link = decodeRewardFromHref(it.href)?.e;
    if (typeof link === 'number' && link <= Date.now()) return true;
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(it.end)) return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) > it.end;
    return Date.parse(it.end) <= Date.now();
  }

  // "Spend $100, get $45 back": the amount to spend (cents) can be in the link only. It
  // goes where the feed's own spend deals have it, so nobody takes it for a flat $45.
  function withSpend(stats, jwt) {
    const spendCents = jwt && jwt.t === 'threshold' && Array.isArray(jwt.l) ? jwt.l[0]?.s : 0;
    if (!(typeof spendCents === 'number' && spendCents > 0 && jwt.a > 0) || stats?.rewardTiers?.length) return stats || {};
    return { ...stats, rewardTiers: [{ spendCents: spendCents, reward: { type: 'fixed', value: jwt.a } }] };
  }

  function normalizeItem(item) {
    // Strip cashback when the rate is actually a mirrored sale discount
    const mirrored = isMirroredSaleCashback(item);
    const cashbackStr = mirrored ? '' : (item.stats?.cashback || '');
    const cb = parseCashback(cashbackStr);
    // Exact fallback: stats.rewardAmount is C1S's own rate in basis points
    // (rewardType 'percentage' | 'cut'). Authoritative rewards-engine field, so it's
    // safe even on mirrored-sale items — covers offers whose rate never appears in
    // the display string.
    let cashbackRaw = cashbackStr, cashbackValue = cb.value, cashbackType = cb.type;
    // Category offers (isCutType) whose display string is missing: headline = the
    // biggest category, whose own cashback string decides %/$ (C1S orders them
    // desc, but scan anyway).
    if (!cashbackValue && Array.isArray(item.stats?.cashbackCategories)) {
      let best = null;
      for (const cat of item.stats.cashbackCategories) {
        const cc = parseCashback((cat && cat.cashback) || '');
        if (cc.value && (!best || cc.value > best.value)) best = cc;
      }
      if (best) { cashbackValue = best.value; cashbackType = best.type; cashbackRaw = 'up to ' + best.raw; }
    }
    // Exact fallback: stats.rewardAmount is C1S's own rewards-engine figure —
    // basis points for %-type offers but CENTS for fixed-type. isCutType alone
    // does NOT mean percentage: fixed-$ category offers carry isCutType with
    // rewardType 'fixed' (the old blanket %-cast turned those cents into a bogus %).
    const ra = item.stats?.rewardAmount;
    const rt = item.stats?.rewardType;
    if (!cashbackValue && typeof ra === 'number' && ra > 0) {
      if (rt === 'fixed' || rt === 'threshold') {
        cashbackValue = ra / 100;
        cashbackType = 'dollar';
        cashbackRaw = '$' + cashbackValue;
      } else if (rt === 'percentage' || rt === 'cut' || item.stats?.isCutType) {
        cashbackValue = ra / 100;
        cashbackType = 'percentage';
        cashbackRaw = cashbackValue + '%';
      }
    }
    return {
      merchantName: item.merchantName || item.pill?.text || item.type || 'Unknown',
      primaryText: item.primaryText || '',
      secondaryText: item.secondaryText || '',
      type: item.type || '',
      filterLabel: item.filterLabel || '',
      cashbackRaw,
      cashbackValue,
      cashbackType,
      rewardMaxPayout: item.stats?.rewardMaxPayout || '',
      href: item.href || '',
      domain: extractDomain(item),
      pill: item.pill || {},
      primaryImage: item.primaryImage || null,
      end: item.end || null,
      stats: withSpend(item.stats, decodeRewardFromHref(item.href)),
      // New fields surfaced from C1S
      cashbackCategories: item.stats?.cashbackCategories || null,
      exclusionsText: item.stats?.exclusionsText || '',
      priceDropInfo: (item.stats?.previous || item.stats?.oldPrice) ? {
        previous: item.stats.previous || item.stats.oldPrice || '',
        current: item.stats.current || item.stats.newPrice || '',
        discount: item.stats.discount || '',
        priceAfterRewards: item.stats.priceAfterRewards || '',
        cashbackAmount: item.stats.cashbackAmount || ''
      } : null,
      eventTier: item.eventData?.tier || '',
      // Ranking/timing signals surfaced mid-2026
      epcRank: item.stats?.epcRank ?? null,
      attributionWindowDays: item.attributionWindowDays ?? null,
      startDate: item.startDate || item.startDateTime || null,
      _isUpcoming: startsLater(item.startDate || item.startDateTime, item.type || ''),
      _isMirroredSale: mirrored,
      _original: item
    };
  }

  // Decode the JWT token embedded in C1S redirect URLs to extract reward info
  // Structure: { t: 'percentage'|'fixed'|'threshold'|'cut', a: amount_bp, p: max_payout_bp, d: domain }
  // Mid-2026 the param moved from ?token= to ?t= (with ?d= now a separate opaque string)
  // and the payload gained e (token expiry ms), i (offer instance), u (user), k, and
  // optional c (category array), o, z — we only consume t/a/p, extras pass through.
  function decodeRewardFromHref(href) {
    if (typeof href !== 'string') return null;
    const m = href.match(/[?&](?:token|t)=([^&]+)/);
    if (!m) return null;
    try {
      const parts = m[1].split('.');
      if (parts.length < 2) return null;
      let payload = parts[1];
      payload += '='.repeat((4 - payload.length % 4) % 4);
      payload = payload.replace(/-/g, '+').replace(/_/g, '/');
      const data = JSON.parse(atob(payload));
      return data; // { t, a, p, d, ... }
    } catch (e) {
      return null;
    }
  }

  // Normalizer for today's/tomorrow's/future offers and event_headline_offer items
  // These have displayName, domain, logo, merchantOffer (text), reward in JWT
  function normalizeHeadlineOffer(item, label) {
    const merchantName = item.displayName || item.merchantName || item.pill?.text || 'Featured';
    const text = item.merchantOffer || item.primaryText || item.title || '';
    const domain = item.domain || extractDomain(item);
    let cashbackRaw = '', cashbackValue = 0, cashbackType = 'unknown';

    // First try: decode JWT from href
    const jwt = decodeRewardFromHref(item.href || '');
    if (jwt) {
      // 'cut' = tiered/multi-category offer. Headline = the tier with the biggest
      // amount, and THAT tier's own type decides %/$ — telecoms (Mint, Cox,
      // Spectrum) use fixed-$ tiers (a in CENTS), others use % tiers (a in basis
      // points). Top-level jwt.a is NOT safe to read as %: for $-tier offers it's
      // a cents figure (Mint: a=15000 once rendered as a bogus "150%"). Mirrors
      // mapOffer() in the email collector, which had this right all along.
      let cutTop = null;
      if (jwt.t === 'cut' && Array.isArray(jwt.c)) {
        for (const c of jwt.c) { if (c && typeof c.a === 'number' && (!cutTop || c.a > cutTop.a)) cutTop = c; }
      }
      if (cutTop) {
        cashbackValue = cutTop.a / 100;
        if (cutTop.t === 'percentage') {
          cashbackType = 'percentage';
          cashbackRaw = 'up to ' + cashbackValue + '%';
        } else { // fixed / threshold tiers — cents to dollars
          cashbackType = 'dollar';
          cashbackRaw = 'up to $' + cashbackValue;
        }
      } else if (jwt.t === 'percentage' || jwt.t === 'cut') {
        cashbackValue = (jwt.a || 0) / 100; // basis points to percent (legacy tierless 'cut')
        cashbackType = 'percentage';
        cashbackRaw = cashbackValue + '%';
      } else if (jwt.t === 'fixed' || jwt.t === 'threshold') {
        cashbackValue = (jwt.a || 0) / 100; // cents to dollars
        cashbackType = 'dollar';
        cashbackRaw = '$' + cashbackValue;
      }
    }

    // Fallback: try stats.cashback
    if (!cashbackValue && item.stats?.cashback) {
      const cb = parseCashback(item.stats.cashback);
      cashbackValue = cb.value; cashbackType = cb.type; cashbackRaw = cb.raw;
    }

    // Fallback: parse from text
    if (!cashbackValue && text) {
      const fromText = parseCashbackFromText(text);
      if (fromText) {
        const cb = parseCashback(fromText);
        cashbackValue = cb.value; cashbackType = cb.type; cashbackRaw = cb.raw;
      }
    }

    const rewardMaxPayout = jwt && jwt.p ? '$' + (jwt.p / 100).toLocaleString() : '';

    const startDate = item.startDate || item.startDateTime || null;

    return {
      _isUpcoming: startsLater(startDate, (label || '') + ' ' + (item.type || '')),
      startDate,
      merchantName,
      primaryText: text,
      type: item.type || 'event_headline_offer',
      filterLabel: label || 'Featured Offer',
      cashbackRaw,
      cashbackValue,
      cashbackType,
      rewardMaxPayout,
      href: item.href || '',
      domain,
      pill: item.pill || { text: label || 'Featured' },
      primaryImage: item.logo || item.primaryImage || null,
      end: item.endDate || item.end || null,
      stats: withSpend(item.stats, jwt),
      _original: item,
      _isHeadline: true,
      _headlineLabel: label || 'Featured'
    };
  }

  function normalizeBonusItem(item) {
    const name = item.merchantName || item.pill?.text || item.filterLabel || item.title || 'Bonus Offer';

    // Extract cashback from rewardTiers (primary structure for bonus_offer)
    let cashbackRaw = '', cashbackValue = 0, cashbackType = 'unknown';
    let displayText = item.primaryText || '';
    const tiers = item.stats?.rewardTiers;

    if (tiers && tiers.length > 0) {
      // Use the best (highest) tier
      let bestTier = tiers[0];
      for (const t of tiers) {
        if (t.reward?.value > bestTier.reward?.value) bestTier = t;
      }
      const rewardDisplay = bestTier.reward?.displayValue || '';  // "$120"
      const spendDisplay = bestTier.displaySpendValue || '';      // "$150"
      cashbackRaw = rewardDisplay;
      const cb = parseCashback(rewardDisplay);
      cashbackValue = cb.value;
      cashbackType = cb.type;
      // Construct display text like "Get $120 back when you spend $150"
      if (rewardDisplay && spendDisplay) {
        displayText = displayText || \`Get \${rewardDisplay} back when you spend \${spendDisplay}\`;
      } else if (rewardDisplay) {
        displayText = displayText || \`Get \${rewardDisplay} back\`;
      }
    }

    // Fallback: try stats.cashback or parse from text fields
    if (!cashbackValue) {
      const textFields = [item.primaryText, item.title, item.description, item.subtitle, item.secondaryText].filter(Boolean);
      let cashStr = item.stats?.cashback || '';
      if (!cashStr) {
        for (const t of textFields) {
          cashStr = parseCashbackFromText(t) || '';
          if (cashStr) { displayText = displayText || t; break; }
        }
      }
      if (cashStr) {
        const cb = parseCashback(cashStr);
        cashbackRaw = cb.raw || cashStr;
        cashbackValue = cb.value;
        cashbackType = cb.type;
      }
      if (!displayText) displayText = textFields[0] || '';
    }

    if (cashbackType === 'unknown' && cashbackValue > 0) cashbackType = 'dollar';

    return {
      merchantName: name,
      primaryText: displayText,
      type: item.type || 'bonus_offer',
      filterLabel: 'Bonus Offer',
      cashbackRaw,
      cashbackValue,
      cashbackType,
      rewardMaxPayout: item.stats?.rewardMaxPayout || '',
      exclusionsText: item.stats?.exclusionsText || item.exclusionsText || '', // terms → use-limit tags
      href: item.href || item.cta?.href || '',
      domain: extractDomain(item),
      pill: item.pill || {},
      primaryImage: item.primaryImage || null,
      end: item.end || null,
      stats: item.stats || {},
      startDate: item.startDate || item.startDateTime || null,
      _isUpcoming: startsLater(item.startDate || item.startDateTime, item.type || ''),
      _original: item,
      _isBonus: true,
      _isHomePageBonus: !!(item.pill?.text && item.pill.text.toLowerCase().includes('bonus'))
    };
  }

  // =============================================
  // ITEM COLLECTION
  // =============================================
  function addItems(items, isBonus) {
    if (!items || !Array.isArray(items)) return;
    for (const item of items) {
      if (readEarly.has(item)) continue;
      // Enrich: if no stats.cashback, try rewardTiers first, then text fields
      if (!item.stats?.cashback) {
        const tiers = item.stats?.rewardTiers;
        if (tiers && tiers.length > 0 && tiers[0].reward?.displayValue) {
          item.stats = item.stats || {};
          item.stats.cashback = tiers[0].reward.displayValue;
        } else {
          const texts = [item.primaryText, item.title, item.description, item.subtitle, item.secondaryText].filter(Boolean);
          for (const t of texts) {
            const extracted = parseCashbackFromText(t);
            if (extracted) { item.stats = item.stats || {}; item.stats.cashback = extracted; break; }
          }
        }
      }
      // Skip items without any cashback (unless bonus or game). stats.rewardAmount
      // counts — some offers carry their rate only in the rewards-engine fields.
      // Game offers: 'mobile_games' (Aug 2026), 'direct_mobile_games' (Oct 2026).
      if (!isBonus && !item.stats?.cashback && !(item.stats?.rewardAmount > 0) && !String(item.type || '').includes('mobile_games')) continue;
      // "Home Page (Re)Activation Bonus" items ride the regular items array but
      // are spend-X-get-$Y threshold promos (rewardTiers, rewardType
      // 'threshold') — route them through the bonus normalizer so their "$50"
      // can't masquerade as unconditional cashback. 'activation' matches BOTH
      // pill variants live in Aug 2026: "Home Page Reactivation Bonus" and
      // "Home Page Activation Bonus".
      const pillTxt = String(item.pill?.text || '').toLowerCase();
      const promoPill = pillTxt.includes('activation');
      const reactivation = pillTxt.includes('reactivation');
      const normalized = (isBonus || promoPill) ? normalizeBonusItem(item) : normalizeItem(item);
      if (promoPill) {
        // Reactivation gets its own pinned accordion; plain activation bonuses
        // join Home Page Bonuses (normalizeBonusItem already set
        // _isHomePageBonus from the pill text containing 'bonus').
        if (reactivation) { normalized._isReactivation = true; normalized._isHomePageBonus = false; normalized.filterLabel = 'Reactivation Bonus'; }
        // Lead with the spend condition — the "$50" chip alone reads as flat cashback.
        const t0 = item.stats?.rewardTiers && item.stats.rewardTiers[0];
        const spend = t0 && (t0.displaySpendValue || t0.displaySpendCents);
        const rew = t0 && t0.reward && t0.reward.displayValue;
        if (spend && rew) normalized.primaryText = 'Spend ' + spend + ', get ' + rew + ' back' + (normalized.primaryText ? ' — ' + normalized.primaryText : '');
      }
      // Skip if zero value and not explicitly bonus or game
      if (normalized.cashbackValue === 0 && !isBonus && !promoPill && !normalized.type.includes('mobile_games')) continue;
      if (normalized._isUpcoming) readEarly.add(item);
      // Dedup
      const key = \`\${normalized.merchantName}|\${normalized.primaryText}|\${normalized.cashbackRaw}\` + laterKey(normalized);
      if (SEEN_KEYS.has(key)) continue;
      SEEN_KEYS.add(key);
      ALL_ITEMS.push(normalized);
    }
    dispatch();
  }
  // A deal seen before its start counts as another one once it runs. That takes a new
  // answer from the site: the same record, read again later, stays what it was.
  const readEarly = new WeakSet();
  const laterKey = (n) => (n._isUpcoming ? '|later ' + n.startDate : '');

  function addHeadlineItems(items, label) {
    if (!items) return;
    const arr = Array.isArray(items) ? items : [items];
    for (const item of arr) {
      if (!item || readEarly.has(item)) continue;
      const normalized = normalizeHeadlineOffer(item, label);
      if (!normalized.cashbackValue && !normalized.primaryText) continue;
      if (normalized._isUpcoming) readEarly.add(item);
      const key = \`HEADLINE|\${normalized.merchantName}|\${normalized.domain}|\${normalized.primaryText}|\${normalized.cashbackRaw}|\${normalized.startDate || ''}\` + laterKey(normalized);
      if (SEEN_KEYS.has(key)) continue;
      SEEN_KEYS.add(key);
      ALL_ITEMS.push(normalized);
    }
    dispatch();
  }

  function dispatch() {
    window.dispatchEvent(new CustomEvent('cos-items-updated', {
      detail: { count: ALL_ITEMS.length, items: ALL_ITEMS }
    }));
  }

  // Parse the headlineOffers wrapper — can be an array (old) or object (new: {headlineOffers:[], todaysOffer:{}, tomorrowsOffer:{}, futureOffers:[]})
  // C1S has changed this structure several times. Handle all known shapes:
  //   1. array of items (original)
  //   2. { headlineOffers[], todaysOffer{}, tomorrowsOffer{}, futureOffers[] } (mid-2025)
  //   3. { live[], upcoming[] } (current as of 2026)
  //      - live[] uses old schema: merchantName, stats.cashback, primaryText, type
  //      - upcoming[] uses new schema: displayName, merchantOffer, domain, JWT reward in href
  function ingestHeadlineOffers(ho) {
    if (!ho) return;
    if (Array.isArray(ho)) {
      addItems(ho, true);
      return;
    }
    // Shape 3: live[] + upcoming[] — current
    if (Array.isArray(ho.live)) addItems(ho.live, true);
    if (Array.isArray(ho.upcoming)) addHeadlineItems(ho.upcoming, 'Upcoming Offer');
    // Shape 2: old wrapper with nested keys — kept for backward compat
    if (ho.headlineOffers) addItems(Array.isArray(ho.headlineOffers) ? ho.headlineOffers : [], true);
    if (ho.todaysOffer) addHeadlineItems(ho.todaysOffer, 'Today\\'s Top Offer');
    if (ho.tomorrowsOffer) addHeadlineItems(ho.tomorrowsOffer, 'Tomorrow\\'s Top Offer');
    if (ho.futureOffers) addHeadlineItems(ho.futureOffers, 'Upcoming Offer');
  }

  // =============================================
  // INITIAL DATA
  // =============================================
  // Ingest one feed-shaped object — works for both the SSR loader payload that
  // seeds the page AND a /api/v1/feed pagination response (same field shapes).
  // Shared so the initial read and the fetch interceptor can't drift apart.
  // fromInitial: the SSR loader payload, which is re-read on every router
  // update. Once a real next page has loaded, its cursor must not be rewound
  // to the first page's by that re-read.
  let sawFeedPage = false;
  function ingestFeedObject(feed, fromInitial) {
    if (!feed || typeof feed !== 'object') return;
    if (!fromInitial) sawFeedPage = true;
    if (feed.pagination?.nextPageToken && !(fromInitial && sawFeedPage)) nextPageToken = feed.pagination.nextPageToken;
    if (Array.isArray(feed.items)) addItems(feed.items);
    if (feed.bonusOffers) addItems(Array.isArray(feed.bonusOffers) ? feed.bonusOffers : feed.bonusOffers?.items || [], true);
    if (feed.headlineOffers) ingestHeadlineOffers(feed.headlineOffers);
    if (feed.promoOffers) addItems(Array.isArray(feed.promoOffers) ? feed.promoOffers : feed.promoOffers?.items || [], true);
    if (feed.spendAndGetOffers) addItems(Array.isArray(feed.spendAndGetOffers) ? feed.spendAndGetOffers : feed.spendAndGetOffers?.items || [], true);
    if (feed.webCarouselEvents) addItems(Array.isArray(feed.webCarouselEvents) ? feed.webCarouselEvents : []);
    if (feed.luxuryItems) addItems(Array.isArray(feed.luxuryItems) ? feed.luxuryItems : []);
    if (feed.events) addItems((Array.isArray(feed.events) ? feed.events : []).filter(e => e.stats?.cashback || e.merchantName));
  }

  // A feed-shaped object carries at least one known item array or a pagination cursor.
  // Used to fish feed payloads out of Remix ?_data loader responses, whose wrapping
  // route keys change between deploys — so scan by shape, not by key.
  const FEED_ARRAY_KEYS = ['items', 'events', 'bonusOffers', 'headlineOffers', 'promoOffers', 'spendAndGetOffers', 'webCarouselEvents', 'luxuryItems'];
  function looksLikeFeed(obj) {
    return !!obj && typeof obj === 'object' && !Array.isArray(obj)
      && FEED_ARRAY_KEYS.some(k => obj[k]);
  }
  function scanForFeedObjects(node, depth) {
    if (!node || typeof node !== 'object' || depth > 4) return;
    if (looksLikeFeed(node)) { ingestFeedObject(node); return; }
    for (const v of Object.values(node)) scanForFeedObjects(v, depth + 1);
  }

  // Reads the SSR loader payload that seeds the home feed (the offers already
  // rendered on first paint live here, not in a fetch). CRITICAL: the initial
  // payload is the ONLY carrier of headlineOffers (Deal of the Day) and
  // bonusOffers — paged /api/v1/feed responses carry bare items, so missing
  // this read silently drops the DOTD + first ~25 offers from every scan.
  // Aug 2026: the site migrated Remix → React Router 7 — loader data moved from
  // window.__remixContext.state.loaderData to
  // window.__reactRouterDataRouter.state.loaderData (route key today:
  // 'routes/__app/index' → HomePage.initialFeedData). Route keys have changed
  // before, so scan EVERY route's loader data for the feed fields rather than
  // hardcoding one. Idempotent — addItems dedups, so it's safe to call
  // repeatedly (we poll, since loaderData can populate after we inject).
  function readInitialData() {
    try {
      const loaderData = window.__reactRouterDataRouter?.state?.loaderData
        || window.__remixContext?.state?.loaderData; // pre-Aug-2026 Remix builds
      if (!loaderData) return;
      for (const routeData of Object.values(loaderData)) {
        if (!routeData || typeof routeData !== 'object') continue;
        const feed = routeData.HomePage?.initialFeedData || routeData.initialFeedData;
        if (feed) ingestFeedObject(feed, true);
        noteEvents(routeData.liveEvents);
        noteEvents(routeData.contentApiData?.liveEvents);
      }
      console.log('[COS Sorter] Initial data scan:', ALL_ITEMS.length, 'total offers');
    } catch (e) {
      console.error('[COS Sorter] Error reading initial data:', e);
    }
  }

  // =============================================
  // FETCH INTERCEPTOR
  // =============================================
  // In-flight feed-relevant requests + when the last one settled. This is the
  // NETWORK-TRUTH busy signal: while a feed/loader fetch is pending (or just
  // settled, grace below) the feed is NOT done loading, no matter how long the
  // item count has sat flat. Fixes the premature "All Loaded" a slow backend
  // used to cause (count flat 5s while a page fetch was still in the air).
  let pendingFeedFetches = 0;
  let lastFeedActivity = 0;
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
    // POST /api/v1/feed is the live pagination endpoint again under the Aug-2026
    // React Router 7 build (bare {count, pagination, items} pages — no headline/
    // bonus arrays, those only ride the initial SSR payload). ?_data= was the
    // Remix-era route-loader mechanism — kept for old builds; those responses can
    // carry feed-shaped objects anywhere in their tree, so scan by shape.
    const isFeed = !!(url && (url.includes('/api/v1/feed') || url.includes('_data=')));
    if (isFeed) { pendingFeedFetches++; lastFeedActivity = Date.now(); }
    if (isFeed && url.includes('/api/v1/feed')) captureFeedTemplate(url, args[0], args[1]);
    let response;
    try {
      response = await originalFetch.apply(this, args);
      if (isFeed) {
        try {
          const before = ALL_ITEMS.length;
          const body = await response.clone().json();
          if (url.includes('_data=')) scanForFeedObjects(body, 0);
          else ingestFeedObject(body);
          if (ALL_ITEMS.length > before) console.log('[COS Sorter] Feed data captured from', url.includes('_data=') ? 'route loader' : 'feed API', '— total:', ALL_ITEMS.length);
        } catch (e) {
          console.error('[COS Sorter] Fetch intercept error:', e);
        }
      }
    } finally {
      // Decrement AFTER ingest so "no longer pending" implies "items already added".
      if (isFeed) { pendingFeedFetches = Math.max(0, pendingFeedFetches - 1); lastFeedActivity = Date.now(); }
    }
    return response;
  };

  // =============================================
  // BACKGROUND PAGING (Load All without scrolling)
  // =============================================
  // The site's own next-page request (POST /api/v1/feed) is kept as a template
  // the first time it fires; background paging replays it with each next
  // cursor. Same body, same headers, same page size (25) as the site sends —
  // only the cursor changes. Paced like a person scrolling: one page at a time,
  // never in parallel, a short random pause between pages and a longer break
  // now and then. No faster than the old scroll loop, and it skips rendering
  // 1000+ tiles, whose impression-tracking burst overloaded the tab.
  let feedTemplate = null;
  function captureFeedTemplate(url, input, init) {
    const keep = (bodyText, headersInit, method, credentials) => {
      try {
        const body = JSON.parse(bodyText);
        if (!body || !body.contentProps || !body.contentProps.pagination) return;
        const headers = {};
        new Headers(headersInit || {}).forEach((v, k) => { headers[k] = v; });
        feedTemplate = { url: url, method: method || 'POST', headers: headers, credentials: credentials, body: body };
      } catch (_) {}
    };
    try {
      if (init && typeof init.body === 'string') keep(init.body, init.headers, init.method, init.credentials);
      else if (input instanceof Request && !(init && init.body)) {
        const r = input.clone();
        r.text().then(t => keep(t, r.headers, r.method, r.credentials)).catch(() => {});
      }
    } catch (_) {}
  }

  let bgRunning = false, bgStopRequested = false, bgWake = null, bgAbort = null;
  // Background progress, kept apart from nextPageToken (which the site's own
  // fetches and router re-reads also write): the next cursor to fetch, and
  // whether this page load already reached the end.
  let bgCursor = null, bgFinished = false;
  // Server-requested cooldown (429/503 Retry-After). Shared across runs, so a
  // re-kick from the collector can't knock again before the site said to.
  let bgCooldownUntil = 0;
  const BG_FETCH_TIMEOUT_MS = 30000;
  const BG_MAX_PAGES = 300;          // ~7500 offers; the feed is ~50 pages today
  const BG_MAX_FLAT_PAGES = 6;       // pages in a row that add no new offers
  // One timer per pause (no polling chain, so hidden-tab timer throttling stays
  // mild); Stop resolves it at once through bgWake.
  const bgSleep = (ms) => new Promise(r => {
    if (bgStopRequested) { r(); return; }
    const t = setTimeout(() => { bgWake = null; r(); }, ms);
    bgWake = () => { clearTimeout(t); bgWake = null; r(); };
  });
  // 0.6-1.5s between pages (about the old scroll loop's pace: it jumped to the
  // bottom once a second and the site fetched the next page right away);
  // every 20th page a 2-4s break.
  const bgPause = (n) => bgSleep(n > 0 && n % 20 === 0 ? 2000 + Math.random() * 2000 : 600 + Math.random() * 900);

  function retryAfterMs(res) {
    const h = res.headers.get('Retry-After');
    if (!h) return 120000;
    const secs = Number(h);
    if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
    const at = Date.parse(h);
    return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 120000;
  }

  // One page. Abortable (Stop, or a 30s deadline) so a hung request can't pin
  // the run forever. Only a real feed page counts: {items: [...]} — an HTTP 200
  // error body without a cursor must never read as "reached the end".
  async function fetchFeedPage(tmpl, token) {
    const body = JSON.parse(JSON.stringify(tmpl.body));
    body.contentProps.pagination.nextPageToken = token;
    const ctrl = new AbortController();
    bgAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), BG_FETCH_TIMEOUT_MS);
    pendingFeedFetches++; lastFeedActivity = Date.now();
    try {
      const res = await originalFetch(tmpl.url, {
        method: tmpl.method, headers: tmpl.headers, signal: ctrl.signal,
        credentials: tmpl.credentials || 'same-origin', body: JSON.stringify(body)
      });
      if (res.status === 429 || res.status === 503) {
        bgCooldownUntil = Date.now() + retryAfterMs(res);
        return { ok: false, fatal: true, reason: 'site asked us to slow down (HTTP ' + res.status + ')' };
      }
      if (!res.ok) return { ok: false, reason: 'HTTP ' + res.status };
      const data = await res.json();
      if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return { ok: false, reason: 'not a feed page' };
      ingestFeedObject(data);
      return { ok: true, next: (data.pagination && data.pagination.nextPageToken) || null };
    } catch (e) {
      return { ok: false, reason: ctrl.signal.aborted ? (bgStopRequested ? 'stopped' : 'request timed out') : String((e && e.message) || e) };
    } finally {
      clearTimeout(timer);
      if (bgAbort === ctrl) bgAbort = null;
      pendingFeedFetches = Math.max(0, pendingFeedFetches - 1); lastFeedActivity = Date.now();
    }
  }

  // Walks the feed from the current cursor to the end. The end is a real feed
  // page with no nextPageToken. One failed page is retried once after a long
  // wait; a second failure, a rate-limit reply, a cursor seen before, or
  // several pages with nothing new stop the run (partial) rather than pushing.
  // The template is copied at the start, so a different feed request the site
  // makes mid-run can't change what this run sends.
  async function pageInBackground(onPage) {
    if (bgRunning) return { ok: false, reason: 'already running', pages: 0 };
    // Checked BEFORE claiming bgRunning: an early return after that would leave
    // the loader marked busy for the rest of the page load.
    if (bgFinished) return { ok: true, pages: 0 }; // already walked to the end this page load
    if (!feedTemplate) return { ok: false, reason: 'no template', pages: 0 };
    if (Date.now() < bgCooldownUntil) return { ok: false, reason: 'cooling down (site asked us to slow down)', pages: 0 };
    bgRunning = true; bgStopRequested = false;
    const tmpl = JSON.parse(JSON.stringify(feedTemplate));
    // Resume where the last (stopped) run got to; else from the page's cursor.
    let token = bgCursor || nextPageToken, pages = 0, retried = false, flat = 0;
    const seen = new Set();
    try {
      while (token) {
        if (seen.has(token)) return { ok: false, reason: 'cursor loop', pages: pages };
        if (pages >= BG_MAX_PAGES) return { ok: false, reason: 'page cap', pages: pages };
        await bgPause(pages);
        if (bgStopRequested) return { ok: false, reason: 'stopped', pages: pages };
        const before = ALL_ITEMS.length;
        const r = await fetchFeedPage(tmpl, token);
        if (bgStopRequested) return { ok: false, reason: 'stopped', pages: pages };
        if (!r.ok) {
          if (retried || r.fatal) return { ok: false, reason: r.reason, pages: pages };
          retried = true;
          await bgSleep(10000 + Math.random() * 5000);
          if (bgStopRequested) return { ok: false, reason: 'stopped', pages: pages };
          continue;
        }
        retried = false; pages++;
        seen.add(token);
        flat = ALL_ITEMS.length > before ? 0 : flat + 1;
        if (onPage) { try { onPage(pages, ALL_ITEMS.length); } catch (_) {} }
        if (r.next && flat >= BG_MAX_FLAT_PAGES) return { ok: false, reason: 'no new offers in ' + flat + ' pages', pages: pages };
        token = r.next;
        if (token) bgCursor = token;
      }
      nextPageToken = null; bgCursor = null; bgFinished = true;
      return { ok: true, pages: pages };
    } finally {
      bgRunning = false;
    }
  }

  // =============================================
  // EVENT PAGES
  // =============================================
  // Stores on the event pages ("Holiday Gift Guide") mostly aren't in the feed.
  // Each page is one request: the same one the site's own router makes when you
  // open the event, answered as a flat list of values (decodeStream).
  const EVENT_ROUTE = 'routes/__app/event.$eventSlug';
  const EVENT_MAX = 8;
  const EVENTS = new Map();       // slug -> { name, end }, as the home page lists them
  const eventsRead = new Set();   // slugs asked for in this page load, also the failed ones
  function noteEvents(list) {
    if (!Array.isArray(list)) return;
    for (const e of list) {
      if (!e || typeof e.slug !== 'string' || !/^[a-z0-9-]{1,120}$/.test(e.slug) || EVENTS.has(e.slug)) continue;
      EVENTS.set(e.slug, { name: String(e.banner_heading || e.name || 'Event').trim(), end: typeof e.end === 'string' ? e.end : null });
    }
  }

  // React Router's data format: line 1 is a JSON list. Objects and lists in it hold
  // positions in that list ({"_12": 13} = key at 12, value at 13). -5 = null, other
  // negatives = undefined. A list that starts with a text is a tagged type (a date,
  // a promise, …). We need none of those, so they read as null.
  function decodeStream(text) {
    const flat = JSON.parse(String(text).split('\\n')[0]);
    if (!Array.isArray(flat)) throw new Error('not a data stream');
    const done = new Map();
    const at = (i) => {
      if (i < 0) return i === -5 ? null : undefined;
      if (done.has(i)) return done.get(i);
      const v = flat[i];
      const tagged = Array.isArray(v) && typeof v[0] === 'string';
      const out = tagged ? null : Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : v;
      done.set(i, out); // before the children: they may point back
      if (tagged || !v || typeof v !== 'object') return out;
      if (Array.isArray(v)) { for (const k of v) out.push(at(k)); return out; }
      for (const k of Object.keys(v)) { const name = at(Number(k.slice(1))); if (typeof name === 'string' && name !== '__proto__') out[name] = at(v[k]); }
      return out;
    };
    return at(0);
  }

  function normalizeEventStore(store, event) {
    const domain = store.__mirage?.trackProps?.tld || '';
    const action = (Array.isArray(store.actions) ? store.actions : []).find(a => a?.props?.href);
    let href = '';
    try { if (action) href = new URL(String(action.props.href), location.origin).href; } catch (_) {}
    // The link's token decides the rate and the maximum, as for Deals of the Day.
    const n = normalizeHeadlineOffer({
      type: 'event_store', displayName: store.cta?.value || domain, domain: domain, href: href,
      endDate: event.end, stats: { cashback: String(store.rates?.current || '') }
    }, 'Event');
    const deal = n.stats.rewardTiers && n.stats.rewardTiers[0], usd = (cents) => '$' + (cents / 100).toLocaleString('en-US');
    n.primaryText = (deal ? 'Spend ' + usd(deal.spendCents) + ', get ' + usd(deal.reward.value) + ' back. ' : '') + 'From the event page "' + event.name + '"';
    n._via = 'event';
    n._isHeadline = false;
    return n;
  }

  // One offer per store and kind: %, $ or "spend $X, get $Y".
  const offerId = (n) => brandKey(n.domain, n.merchantName) + '|' + (n.stats?.rewardTiers?.length ? 'spend' : n.cashbackType);

  // Adds the stores of one decoded event page. A store joins only when there is no
  // live offer of the same store and kind yet: the feed's own tile wins.
  function addEventStores(root, event, have) {
    const stores = root?.[EVENT_ROUTE]?.data?.Events?.event?.items?.stores;
    if (!Array.isArray(stores)) throw new Error('no stores in the answer');
    let added = 0;
    for (const store of stores) {
      if (!store || store.shouldHide) continue;
      const n = normalizeEventStore(store, event);
      const id = offerId(n);
      if (!(n.cashbackValue > 0) || n.cashbackType === 'unknown' || !brandKey(n.domain, n.merchantName) || hasEnded(n)) continue;
      if (have.has(id) && !hasEnded(have.get(id))) continue;
      if (decodeRewardFromHref(n.href)?.t === 'threshold' && !n.stats.rewardTiers) continue; // how much to spend isn't known
      have.set(id, n);
      ALL_ITEMS.push(n);
      added++;
    }
    if (added) dispatch();
    return added;
  }

  // Reads every running event page once per page load: one request at a time, with
  // the same pauses as the feed. A page that fails is skipped. "Slow down" (429/503)
  // ends it and starts the shared cooldown.
  async function loadEvents() {
    const result = { pages: 0, added: 0, failed: 0 };
    if (bgRunning || Date.now() < bgCooldownUntil) return result;
    const todo = [...EVENTS].filter(([slug, e]) => !eventsRead.has(slug) && !hasEnded(e)).slice(0, Math.max(0, EVENT_MAX - eventsRead.size));
    if (!todo.length) return result;
    bgRunning = true; bgStopRequested = false;
    try {
      const have = new Map(ALL_ITEMS.filter(i => !i._isUpcoming && !i._isHomePageBonus && !i._isReactivation && !hasEnded(i)).map(i => [offerId(i), i]));
      for (const [slug, event] of todo) {
        await bgPause(0);
        if (bgStopRequested) break;
        const ctrl = new AbortController();
        bgAbort = ctrl;
        const timer = setTimeout(() => ctrl.abort(), BG_FETCH_TIMEOUT_MS);
        pendingFeedFetches++; lastFeedActivity = Date.now();
        try {
          const res = await originalFetch('/event/' + slug + '.data?_routes=' + encodeURIComponent(EVENT_ROUTE), { credentials: 'same-origin', signal: ctrl.signal });
          if (res.status === 429 || res.status === 503) { bgCooldownUntil = Date.now() + retryAfterMs(res); result.failed++; break; }
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const root = decodeStream(await res.text());
          if (bgStopRequested) break; // not marked as read: the next run asks again
          result.added += addEventStores(root, event, have);
          result.pages++;
        } catch (e) {
          if (bgStopRequested) break;
          result.failed++;
          console.warn('[COS Sorter] Event page not read:', slug, ctrl.signal.aborted ? 'timed out' : String((e && e.message) || e));
        } finally {
          clearTimeout(timer);
          if (bgAbort === ctrl) bgAbort = null;
          pendingFeedFetches = Math.max(0, pendingFeedFetches - 1); lastFeedActivity = Date.now();
        }
        eventsRead.add(slug);
      }
    } finally {
      bgRunning = false;
    }
    return result;
  }

  // =============================================
  // EXPOSE & BOOT
  // =============================================
  window.__cossorter = {
    loadEvents: () => loadEvents(),
    decodeStream: (text) => decodeStream(text),
    // Live offers only: whoever reads this takes all of it for offers you can use now.
    getItems: () => ALL_ITEMS.filter(i => !i._isUpcoming),
    getUpcoming: () => ALL_ITEMS.filter(i => i._isUpcoming), // deals that start later
    getCount: () => ALL_ITEMS.length,
    getNextPageToken: () => nextPageToken,
    hasFeedTemplate: () => !!feedTemplate,
    pageInBackground: (onPage) => pageInBackground(onPage),
    stopBackground: () => { bgStopRequested = true; if (bgWake) bgWake(); if (bgAbort) bgAbort.abort(); },
    isBackgroundRunning: () => bgRunning,
    // Busy = a feed fetch is in flight, or one settled within the grace window
    // (the page needs a beat to render new rows and kick off the next page).
    getPendingFetches: () => pendingFeedFetches,
    getLastFeedActivity: () => lastFeedActivity,
    isBusy: (graceMs) => pendingFeedFetches > 0 || (lastFeedActivity > 0 && Date.now() - lastFeedActivity < (graceMs || 1500))
  };

  // Capture the initial feed ASAP. We inject at document-start (before the router
  // context exists), so poll for it: the moment loaderData appears we ingest it.
  // Reading early matters because scrolling makes the page consume/replace
  // initialFeedData — after that the already-rendered offers are unrecoverable here,
  // which is why a quick scroll used to drop them. Poll fast until we capture, then
  // a few extra rounds; addItems dedups so repeat scans are harmless.
  let _initReads = 0, _initCapturedAt = 0;
  (function pollInitialData() {
    readInitialData();
    if (ALL_ITEMS.length > 0 && !_initCapturedAt) _initCapturedAt = _initReads;
    _initReads++;
    const done = (_initCapturedAt && _initReads - _initCapturedAt >= 5) || _initReads >= 60;
    if (!done) setTimeout(pollInitialData, 200);
  })();
  // RR7 SPA navigations refresh loaderData without a page load (e.g. user clicks
  // back to the home feed) — re-read on router state changes so a re-seeded
  // initial feed isn't missed. Dedup makes repeats free; older builds lack the
  // global and skip this.
  (function watchRouter(tries) {
    const dr = window.__reactRouterDataRouter;
    if (dr && typeof dr.subscribe === 'function') {
      try { dr.subscribe(() => { try { readInitialData(); } catch (_) {} }); } catch (_) {}
    } else if (tries > 0) setTimeout(() => watchRouter(tries - 1), 500);
  })(20);

  console.log('[COS Sorter] Injected script loaded');
})();

`;
  (document.head || document.documentElement).appendChild(_injScript);
  _injScript.remove();

  // =============================================
  // PHASE 2: CSS + UI (deferred until DOM ready)
  // =============================================
  function bootUI() {
    // Inject CSS
    const cosStyle = document.createElement('style');
    cosStyle.id = 'cos-sorter-styles';
    cosStyle.textContent = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
/* ============================================
   Shared COS design system (Sorter = TEAL accent)
   Same Plus Jakarta Sans + warm neutrals as the Tracker (amber) and
   Redemption List (indigo); only the accent color differs between apps.
   ============================================ */

/* Toggle Button */
#cos-sorter-toggle {
  position: fixed !important;
  bottom: 24px !important;
  /* left position is computed dynamically by positionMyFab() — see roster logic in init */
  z-index: 2147483647 !important;
  width: 52px !important;
  height: 52px !important;
  border-radius: 16px;
  background: linear-gradient(135deg, #14b8a6, #1a1917) !important;
  color: white !important;
  display: flex !important;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 4px 20px rgba(20, 184, 166, 0.4), 0 0 0 1px rgba(255,255,255,0.1) inset;
  transition: transform 0.2s ease, box-shadow 0.2s ease, left 0.32s cubic-bezier(0.16, 1, 0.3, 1);
  user-select: none;
  visibility: visible !important;
  opacity: 1 !important;
  pointer-events: auto !important;
}

#cos-sorter-toggle:hover {
  transform: translateY(-2px) scale(1.04);
  box-shadow: 0 8px 28px rgba(20, 184, 166, 0.5), 0 0 0 1px rgba(255,255,255,0.15) inset;
}

#cos-sorter-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 22px;
  height: 22px;
  border-radius: 11px;
  background: #ef4444;
  color: white;
  font-size: 10px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  border: 2px solid white;
  box-shadow: 0 2px 6px rgba(239, 68, 68, 0.4);
}

/* Load All in progress: pulsing ring on the floating button */
#cos-sorter-toggle.cos-loading::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 20px;
  border: 2px solid #5eead4;
  pointer-events: none;
  animation: cos-load-ring 1.4s ease-out infinite;
}
@keyframes cos-load-ring {
  0% { opacity: 0.9; transform: scale(1); }
  100% { opacity: 0; transform: scale(1.35); }
}

/* ============================================
   Main Panel — slide-out from right edge

   Display toggling: JS sets display:flex BEFORE adding .cos-open so the slide-in
   transition works, then sets display:none AFTER the slide-out completes. This
   keeps the panel as display:none when closed, which is what sibling scripts
   (cos-rewards-tracker, cos-rewards-redemption-list) check via getComputedStyle.
   ============================================ */
#cos-sorter-panel {
  position: fixed;
  top: 0;
  right: 0;
  z-index: 2147483646 !important;
  width: min(880px, 100vw);
  height: 100vh;
  background: #1a1917;
  border-left: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: -24px 0 64px rgba(0, 0, 0, 0.4);
  display: none;
  flex-direction: column;
  font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  overflow: hidden;
  color: #f1ece4;
  -webkit-font-smoothing: antialiased;
  transform: translateX(100%);
  transition: transform 320ms cubic-bezier(0.16, 1, 0.3, 1), width 320ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, width;
}

#cos-sorter-panel.cos-open {
  transform: translateX(0);
}

/* Single-column mode narrows the panel to roughly half-width. The width transition
   above gives a slide-from-wide-to-narrow effect when toggling layout. */
#cos-sorter-panel.cos-single-col {
  width: min(440px, 100vw);
}

/* ============================================
   Header
   ============================================ */
#cos-sorter-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 14px 14px 18px;
  background: linear-gradient(135deg, #14b8a6, #0f766e);
  color: white;
  user-select: none;
  flex-shrink: 0;
}

.cos-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
  font-size: 13px;
  letter-spacing: 0.2px;
}

.cos-header-right {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.cos-header-right button {
  all: unset;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.15) !important;
  color: white !important;
  cursor: pointer !important;
  display: flex !important;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, transform 0.1s;
  padding: 0;
  flex-shrink: 0;
  box-sizing: border-box;
}

.cos-header-right button:hover {
  background: rgba(255, 255, 255, 0.28) !important;
  transform: scale(1.05);
}

#cos-close-btn:hover {
  background: rgba(239, 68, 68, 0.7) !important;
}

.cos-header-right button svg,
.cos-header-right button * {
  pointer-events: none;
}

/* ============================================
   Data Menu
   ============================================ */
.cos-data-menu {
  position: absolute;
  z-index: 60;
  background: #211f1b;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cos-data-menu button {
  all: unset;
  padding: 8px 16px !important;
  min-width: 0 !important;
  font-size: 11px;
  font-weight: 500;
  color: #f1ece4;
  cursor: pointer;
  border-radius: 6px;
  transition: background 0.1s;
  white-space: nowrap;
  display: block !important;
}

.cos-data-menu button:hover {
  background: rgba(20, 184, 166, 0.15);
  color: #5eead4;
}

.cos-data-menu-light {
  background: #ffffff;
  border-color: #e2dbcb;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.1);
}

.cos-data-menu-light button {
  color: #1a1917;
}

.cos-data-menu-light button:hover {
  background: rgba(20, 184, 166, 0.06);
  color: #14b8a6;
}

/* ============================================
   Import Preview Modal (merge vs replace)
   ============================================ */
.cos-import-modal {
  position: absolute;
  top: 60px;
  left: 16px;
  right: 16px;
  z-index: 65;
  background: #211f1b;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
  padding: 16px;
  color: #f1ece4;
}
.cos-import-head { font-size: 13px; font-weight: 600; margin-bottom: 12px; }
.cos-import-when { font-size: 10px; font-weight: 400; color: #9e978b; margin-left: 6px; }
.cos-import-rows { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.cos-import-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  padding: 7px 10px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
}
.cos-import-row > span:first-child { color: #d2ccc0; }
.cos-import-num { color: #5eead4; font-weight: 600; font-size: 10px; white-space: nowrap; }
.cos-import-dim { color: #847e72; font-weight: 400; }
.cos-import-note { font-size: 10px; color: #9e978b; line-height: 1.5; margin-bottom: 14px; }
.cos-import-note b { color: #d2ccc0; font-weight: 600; }
.cos-import-btns { display: flex; gap: 8px; }
.cos-import-btns button {
  flex: 1;
  padding: 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: #f1ece4;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.cos-import-btns button:hover { background: rgba(20, 184, 166, 0.18); }
.cos-import-primary {
  background: rgba(20, 184, 166, 0.25) !important;
  border-color: rgba(20, 184, 166, 0.5) !important;
  color: #5eead4 !important;
}
.cos-import-primary:hover { background: rgba(20, 184, 166, 0.35) !important; }
#cos-import-cancel:hover { background: rgba(239, 68, 68, 0.15); border-color: rgba(239, 68, 68, 0.3); color: #fca5a5; }

.cos-import-modal-light {
  background: #ffffff;
  border-color: #e2dbcb;
  color: #1a1917;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.15);
}
.cos-import-modal-light .cos-import-row { background: #f6f1e8; }
.cos-import-modal-light .cos-import-row > span:first-child { color: #555049; }
.cos-import-modal-light .cos-import-num { color: #14b8a6; }
.cos-import-modal-light .cos-import-dim { color: #9e978b; }
.cos-import-modal-light .cos-import-when,
.cos-import-modal-light .cos-import-note { color: #847e72; }
.cos-import-modal-light .cos-import-note b { color: #555049; }
.cos-import-modal-light .cos-import-btns button { background: #ebe5d9; border-color: #e2dbcb; color: #1a1917; }
.cos-import-modal-light .cos-import-primary {
  background: rgba(20, 184, 166, 0.12) !important;
  border-color: rgba(20, 184, 166, 0.35) !important;
  color: #14b8a6 !important;
}

/* ============================================
   Body
   ============================================ */
#cos-sorter-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex: 1;
}

/* ============================================
   Status Bar
   ============================================ */
#cos-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 18px;
  background: rgba(255, 255, 255, 0.03);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  font-size: 11px;
  color: #9e978b;
  flex-shrink: 0;
}

/* Status bar: offer count + account status chip */
.cos-status-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
#cos-acct-flag {
  padding: 1px 7px; border-radius: 999px;
  font-size: 10px; font-weight: 700; white-space: nowrap; cursor: help;
}
#cos-acct-flag.cos-acct-ok { color: #5eead4; background: rgba(20, 184, 166, 0.12); }
#cos-acct-flag.cos-acct-warn { color: #fbbf24; background: rgba(245, 158, 11, 0.14); }
#cos-acct-flag.cos-acct-bad { color: #fff; background: #dc2626; }
#cos-acct-flag.cos-acct-unknown { color: #a8a29e; background: rgba(168, 162, 158, 0.12); }

/* Use-limit tags under an offer ("1 per customer", "New customers", …) */
.cos-rule-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.cos-rule-tag {
  padding: 0 6px; border-radius: 999px;
  border: 1px solid rgba(251, 191, 36, 0.4);
  color: #fbbf24; font-size: 9.5px; font-weight: 700; line-height: 15px;
  white-space: nowrap; cursor: help;
}

/* Load All progress strip (under the status bar while loading) */
#cos-load-progress {
  padding: 10px 18px 11px;
  background: rgba(20, 184, 166, 0.1);
  border-bottom: 1px solid rgba(20, 184, 166, 0.25);
  flex-shrink: 0;
}
.cos-lp-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
#cos-lp-text { font-size: 12px; font-weight: 700; color: #5eead4; }
#cos-lp-count {
  display: inline-block;
  font-size: 15px; font-weight: 800; color: #f0ebe1;
  font-variant-numeric: tabular-nums;
  transition: transform 0.15s ease, color 0.15s ease;
}
#cos-lp-count.cos-lp-bump { transform: scale(1.12); color: #5eead4; }
.cos-lp-track {
  position: relative; height: 4px; margin: 8px 0 6px;
  border-radius: 2px; overflow: hidden;
  background: rgba(255, 255, 255, 0.08);
}
.cos-lp-bar {
  position: absolute; top: 0; bottom: 0; width: 35%;
  border-radius: 2px;
  background: linear-gradient(90deg, transparent, #14b8a6, #5eead4);
  animation: cos-lp-slide 1.3s ease-in-out infinite;
}
#cos-load-progress.cos-lp-done .cos-lp-bar { animation: none; left: 0; width: 100%; background: #14b8a6; }
#cos-load-progress.cos-lp-error { background: rgba(245, 158, 11, 0.1); border-bottom-color: rgba(245, 158, 11, 0.3); }
#cos-load-progress.cos-lp-error #cos-lp-text { color: #fbbf24; }
#cos-load-progress.cos-lp-error .cos-lp-bar { animation: none; left: 0; width: 100%; background: #f59e0b; }
@keyframes cos-lp-slide {
  0% { left: -35%; }
  100% { left: 100%; }
}
#cos-lp-sub { font-size: 10.5px; color: #9e978b; }

/* Cashback categories list (shown in expanded group children for multi-tier offers) */
.cos-cashback-cats {
  margin-top: 6px;
  padding: 6px 8px;
  background: rgba(20, 184, 166, 0.06);
  border-left: 2px solid rgba(20, 184, 166, 0.4);
  border-radius: 4px;
  font-size: 10px;
}

.cos-cashback-cat {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 2px 0;
}

.cos-cashback-cat:not(:last-child) {
  border-bottom: 1px dashed rgba(255, 255, 255, 0.06);
}

.cos-cat-name {
  color: #d2ccc0;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-right: 8px;
}

.cos-cat-rate {
  color: #5eead4;
  font-weight: 700;
  flex-shrink: 0;
}

#cos-sorter-panel.cos-light .cos-cashback-cats {
  background: rgba(20, 184, 166, 0.04);
}

#cos-sorter-panel.cos-light .cos-cashback-cat:not(:last-child) {
  border-bottom-color: #e2dbcb;
}

#cos-sorter-panel.cos-light .cos-cat-name { color: #555049; }
#cos-sorter-panel.cos-light .cos-cat-rate { color: #14b8a6; }

/* Price drop row (for price_drop items) */
.cos-price-drop {
  margin-top: 4px;
  font-size: 10px;
  color: #9e978b;
}

.cos-price-old {
  text-decoration: line-through;
  opacity: 0.7;
}

.cos-price-new {
  color: #facc15;
  font-weight: 600;
}

.cos-price-after {
  margin-left: 6px;
  color: #34d399;
}

.cos-price-after b {
  color: #34d399;
  font-weight: 700;
}

#cos-sorter-panel.cos-light .cos-price-new { color: #ca8a04; }
#cos-sorter-panel.cos-light .cos-price-after,
#cos-sorter-panel.cos-light .cos-price-after b { color: #059669; }

#cos-autoscroll-btn {
  all: unset;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 14px;
  border: 1px solid rgba(20, 184, 166, 0.5);
  background: rgba(20, 184, 166, 0.1);
  color: #5eead4;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
  box-sizing: border-box;
}

#cos-autoscroll-btn:hover {
  background: rgba(20, 184, 166, 0.25);
  border-color: rgba(20, 184, 166, 0.7);
  color: #5eead4;
}

#cos-autoscroll-btn.cos-autoscroll-active {
  background: rgba(239, 68, 68, 0.2);
  border-color: rgba(239, 68, 68, 0.6);
  color: #fca5a5;
  animation: cos-pulse 1.5s ease-in-out infinite;
}

#cos-autoscroll-btn.cos-autoscroll-done {
  background: rgba(16, 185, 129, 0.15);
  border-color: rgba(16, 185, 129, 0.3);
  color: #6ee7b7;
  opacity: 0.6;
  cursor: not-allowed;
}

#cos-autoscroll-btn.cos-autoscroll-done:hover::after {
  content: 'Refresh page to reload';
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  background: #2f2c27;
  color: #f1ece4;
  font-size: 10px;
  font-weight: 500;
  padding: 5px 10px;
  border-radius: 6px;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(0,0,0,0.3);
  pointer-events: none;
  z-index: 10;
}

#cos-autoscroll-btn {
  position: relative;
}

@keyframes cos-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

/* ============================================
   Controls
   ============================================ */
#cos-controls {
  padding: 14px 18px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.02);
  flex-shrink: 0;
}

.cos-control-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  min-width: 120px;
}

.cos-control-group label {
  font-size: 9px;
  font-weight: 600;
  color: #847e72;
  text-transform: uppercase;
  letter-spacing: 0.8px;
}

.cos-control-group select,
.cos-control-group input {
  padding: 8px 12px;
  height: 38px;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.05);
  color: #f1ece4;
  outline: none;
  transition: border-color 0.2s, background 0.2s;
  font-family: inherit;
  -webkit-appearance: none;
}

.cos-control-group select {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='%2394a3b8' viewBox='0 0 16 16'%3E%3Cpath d='M8 11L3 6h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  padding-right: 30px;
}

.cos-control-group select:focus {
  border-color: rgba(20, 184, 166, 0.5);
  background-color: rgba(20, 184, 166, 0.08);
}

.cos-control-group input:focus {
  border-color: rgba(20, 184, 166, 0.5);
  background: rgba(20, 184, 166, 0.08);
}

.cos-control-group input::placeholder {
  color: #555049;
}

.cos-search-group {
  flex: 100%;
  flex-direction: row !important;
  display: flex !important;
  align-items: center;
  gap: 10px;
}

.cos-search-wrap {
  position: relative;
  flex: 0 1 calc(50% - 5px);
  min-width: 0;
  display: flex;
}

.cos-search-group input {
  width: 100%;
  box-sizing: border-box;
  padding-right: 32px;
}

.cos-search-clear {
  /* !important on the box props: this panel is LIGHT DOM, so the C1S page's own
     button width rules bleed in and would stretch this across the whole field. */
  position: absolute !important;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: none;
  box-sizing: border-box !important;
  flex: 0 0 auto !important;
  align-items: center;
  justify-content: center;
  width: 24px !important;
  min-width: 0 !important;
  max-width: 24px !important;
  height: 24px !important;
  margin: 0 !important;
  padding: 0 !important;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #94a3b8;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  transition: background 0.2s, color 0.2s;
}

/* Reveal only when the field has text (placeholder no longer shown) */
.cos-search-wrap input:not(:placeholder-shown) ~ .cos-search-clear { display: flex !important; }
.cos-search-clear:hover { background: rgba(255, 255, 255, 0.08); color: #f1ece4; }
#cos-sorter-panel.cos-light .cos-search-clear { color: #64748b; }
#cos-sorter-panel.cos-light .cos-search-clear:hover { background: rgba(0, 0, 0, 0.06); color: #1a1714; }

.cos-persist-group {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  white-space: nowrap;
}

.cos-persist-text {
  font-size: 9px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: #847e72;
}

.cos-toggle {
  width: 32px;
  height: 18px;
  border-radius: 9px;
  background: rgba(100, 116, 139, 0.3);
  cursor: pointer;
  position: relative;
  transition: background 0.2s ease;
  flex-shrink: 0;
}

.cos-toggle-knob {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #9e978b;
  position: absolute;
  top: 2px;
  left: 2px;
  transition: left 0.2s ease, background 0.2s ease;
}

.cos-toggle-on {
  background: rgba(20, 184, 166, 0.4);
}

.cos-toggle-on .cos-toggle-knob {
  left: 16px;
  background: #5eead4;
}

/* ============================================
   Results
   ============================================ */
#cos-results-container {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  overflow: hidden;
}

.cos-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border-right: 1px solid rgba(255, 255, 255, 0.05);
}

.cos-col:last-child {
  border-right: none;
}

.cos-col-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.02);
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: #9e978b;
  flex-shrink: 0;
}

.cos-col-header .cos-col-count {
  font-size: 9px;
  color: #847e72;
  letter-spacing: 0.3px;
  text-transform: none;
  font-weight: 500;
}

.cos-col-list {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
  padding: 6px 8px 10px;
}

.cos-col-empty {
  padding: 30px 14px;
  text-align: center;
  color: #847e72;
  font-size: 11px;
}

#cos-sorter-panel.cos-light .cos-col {
  border-right-color: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-col-header {
  background: #ffffff;
  border-bottom-color: #e2dbcb;
  color: #847e72;
}

#cos-sorter-panel.cos-light .cos-col-header .cos-col-count {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-col-empty {
  color: #9e978b;
}

/* Column-specific accent — subtle color tint on the header text */
.cos-col[data-type="percentage"] .cos-col-header { color: #5eead4; }
.cos-col[data-type="dollar"] .cos-col-header { color: #93c5fd; }
#cos-sorter-panel.cos-light .cos-col[data-type="percentage"] .cos-col-header { color: #0d9488; }
#cos-sorter-panel.cos-light .cos-col[data-type="dollar"] .cos-col-header { color: #2563eb; }

/* Single-column mode — the two sections stack vertically as equal halves, each
   with its own independent scroll. This keeps BOTH % and $ visible at once no
   matter how many offers each has (a long top section can't bury the bottom one).
   In merged mode the $ section is display:none, so the single visible section
   takes the whole height. Flexbox (not the two-column grid); the order property
   still swaps section order for the $-on-top option. */
#cos-sorter-panel.cos-single-col #cos-results-container {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

#cos-sorter-panel.cos-single-col .cos-col {
  flex: 1 1 0;
  min-height: 0;
  border-right: none;
}

#cos-sorter-panel.cos-single-col .cos-col-list {
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

/* Section-order swap (single-column only): move the $ section above the % section.
   Grid honors the order property on its items, so this reorders the stacked sections
   without touching the DOM. Scoped to single-col so two-column always stays % then $. */
#cos-sorter-panel.cos-single-col.cos-dollar-first .cos-col[data-type="dollar"] { order: -1; }

/* Header buttons that only apply in single-column mode. Hidden otherwise.
   Needs !important to beat the base .cos-header-right button display:flex rule.
   - Merge toggle: shown in single-col (merge % and $ into one list vs keep split).
   - Swap (section order): shown in single-col SPLIT only — pointless when merged. */
.cos-header-right #cos-swap-btn,
.cos-header-right #cos-merge-btn { display: none !important; }
#cos-sorter-panel.cos-single-col .cos-header-right #cos-merge-btn { display: flex !important; }
#cos-sorter-panel.cos-single-col:not(.cos-merged) .cos-header-right #cos-swap-btn { display: flex !important; }

/* Merged single-column view: one combined list. Hide the now-empty $ section. */
#cos-sorter-panel.cos-merged .cos-col[data-type="dollar"] { display: none; }

/* ============================================
   Item Cards
   ============================================ */
.cos-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.03);
  margin-bottom: 4px;
  transition: background 0.15s, transform 0.1s;
  border: 1px solid rgba(255, 255, 255, 0.04);
}

.cos-item:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.08);
  transform: translateX(2px);
}

/* Rank badges */
.cos-item-rank {
  min-width: 30px;
  height: 30px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  color: #847e72;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.cos-item-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.cos-item-top-row {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.cos-item-merchant {
  font-weight: 600;
  font-size: 12px;
  color: #ebe5d9;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 1;
  min-width: 0;
}

.cos-item-pill {
  font-size: 8px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
  white-space: nowrap;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.cos-item-desc {
  font-size: 11px;
  color: #847e72;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cos-item-expiry {
  font-size: 9px;
  color: #f87171;
  font-weight: 500;
}

/* Attribution window — muted informational line, quieter than expiry */
.cos-item-attribution {
  font-size: 9px;
  color: #9e978b;
  font-weight: 400;
}

#cos-sorter-panel.cos-light .cos-item-attribution {
  color: #847e72;
}

/* Reward pending — for upcoming offers where C1S hasn't published the rate yet
   (e.g., event_headline_future_offer items with encrypted reward tokens) */
.cos-reward-pending {
  color: #9e978b !important;
  opacity: 0.85;
}

.cos-reward-pending .cos-reward-value,
.cos-reward-pending .cos-child-reward-value {
  font-size: 12px !important;
  font-weight: 600;
  letter-spacing: 0.3px;
  font-style: italic;
}

#cos-sorter-panel.cos-light .cos-reward-pending {
  color: #847e72 !important;
}

/* Expiry urgency tiers — row-level + text-level emphasis */
.cos-row-urgent { border-left: 3px solid #ef4444; }
.cos-row-soon   { border-left: 3px solid #fbbf24; }
.cos-row-near   { border-left: 3px solid rgba(251, 191, 36, 0.4); }

.cos-expiry-urgent {
  color: #f87171;
  font-weight: 700;
  animation: cos-expiry-pulse 1.6s ease-in-out infinite;
}

.cos-expiry-soon {
  color: #fbbf24;
  font-weight: 600;
}

.cos-expiry-near {
  color: #facc15;
  font-weight: 500;
}

.cos-expiry-normal {
  color: #9e978b;
  font-weight: 400;
}

@keyframes cos-expiry-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}

/* Light theme variants for urgency text */
#cos-sorter-panel.cos-light .cos-expiry-urgent { color: #dc2626; }
#cos-sorter-panel.cos-light .cos-expiry-soon   { color: #b45309; }
#cos-sorter-panel.cos-light .cos-expiry-near   { color: #a16207; }
#cos-sorter-panel.cos-light .cos-expiry-normal { color: #847e72; }

/* Tooltip */
.cos-tooltip {
  display: none;
  position: absolute;
  z-index: 100;
  padding: 8px 12px;
  background: #2f2c27;
  color: #f1ece4;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.45;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  pointer-events: none;
  word-wrap: break-word;
  white-space: normal;
}

.cos-tooltip-light {
  background: #ffffff;
  color: #1a1917;
  border-color: #e2dbcb;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
}

/* Reward display */
.cos-item-reward {
  text-align: right;
  flex-shrink: 0;
  min-width: 70px;
}

.cos-reward-value {
  font-size: 16px;
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.3px;
}

.cos-reward-label {
  font-size: 8px;
  color: #9e978b;
  text-transform: uppercase;
  letter-spacing: 0.6px;
  font-weight: 600;
}

.cos-reward-max {
  font-size: 8px;
  color: #9e978b;
}

/* Get deal arrow button */
.cos-item-link {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, #14b8a6, #0f766e);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  font-size: 15px;
  font-weight: 700;
  flex-shrink: 0;
  transition: transform 0.15s, box-shadow 0.15s;
  box-shadow: 0 2px 8px rgba(20, 184, 166, 0.3);
}

.cos-item-link:hover {
  transform: scale(1.1);
  box-shadow: 0 4px 14px rgba(20, 184, 166, 0.45);
}

/* ============================================
   Empty State
   ============================================ */
.cos-empty-state {
  padding: 40px 20px;
  text-align: center;
  color: #847e72;
}

.cos-empty-state p {
  margin: 4px 0;
  font-size: 13px;
}

.cos-hint {
  font-size: 11px !important;
  opacity: 0.6;
}

/* ============================================
   Scrollbar
   ============================================ */
.cos-col-list::-webkit-scrollbar {
  width: 5px;
}

.cos-col-list::-webkit-scrollbar-track {
  background: transparent;
}

.cos-col-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 4px;
}

.cos-col-list::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}

/* ============================================
   Grouped Items / Accordion
   ============================================ */
.cos-group {
  margin-bottom: 4px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.04);
  transition: border-color 0.15s;
}

.cos-group:hover {
  border-color: rgba(255, 255, 255, 0.08);
}

.cos-group-expanded {
  border-color: rgba(20, 184, 166, 0.2);
}

.cos-group .cos-group-header {
  margin-bottom: 0;
  border: none;
  border-radius: 12px;
  cursor: pointer;
  user-select: none;
}

.cos-group .cos-group-header .cos-item-link {
  display: none;
}

/* Single-offer cards reuse the group-header shell to expand a history sparkline,
   but unlike real group headers they keep their "go to offer" arrow. The extra
   class out-specifies the hide rule above (4 classes vs 3). */
.cos-group .cos-group-header.cos-single-header .cos-item-link {
  display: flex;
}

.cos-bonus-header {
  border-left: 3px solid #fbbf24 !important;
}

.cos-bonus-header .cos-item-rank {
  color: #fbbf24 !important;
  font-size: 13px;
}

.cos-group-expanded .cos-bonus-header {
  background: rgba(245, 158, 11, 0.06);
}

.cos-group-expanded .cos-group-header {
  border-radius: 12px 12px 0 0;
  background: rgba(20, 184, 166, 0.06);
}

.cos-group-count {
  font-size: 9px;
  font-weight: 600;
  color: #5eead4;
  background: rgba(20, 184, 166, 0.15);
  padding: 1px 8px;
  border-radius: 10px;
  white-space: nowrap;
}

.cos-group-chevron {
  color: #847e72;
  font-size: 13px;
  flex-shrink: 0;
  width: 20px;
  text-align: center;
  transition: color 0.15s;
}

.cos-group-header:hover .cos-group-chevron {
  color: #5eead4;
}

.cos-group-children {
  background: rgba(255, 255, 255, 0.015);
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}

.cos-group-child {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 10px 40px;
  transition: background 0.1s;
  border-bottom: 1px solid rgba(255, 255, 255, 0.03);
}

.cos-group-child:last-child {
  border-bottom: none;
}

.cos-group-child:hover {
  background: rgba(255, 255, 255, 0.03);
}

.cos-child-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cos-child-info .cos-item-desc {
  font-size: 11px;
  color: #9e978b;
}

.cos-child-link {
  width: 28px !important;
  height: 28px !important;
  font-size: 12px !important;
  border-radius: 8px !important;
}

.cos-child-reward {
  flex-shrink: 0;
  text-align: right;
  min-width: 55px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}

.cos-child-reward-value {
  font-size: 12px;
  font-weight: 700;
}

.cos-child-reward-max {
  font-size: 8px;
  color: #9e978b;
}

/* ============================================
   Select option dropdown (for dark bg)
   ============================================ */
.cos-control-group select option {
  background: #262420;
  color: #f1ece4;
}

/* ============================================
   LIGHT THEME
   ============================================ */

/* Toggle button */
#cos-sorter-toggle.cos-light {
  background: linear-gradient(135deg, #14b8a6, #5eead4);
  box-shadow: 0 4px 20px rgba(20, 184, 166, 0.3), 0 0 0 1px rgba(20,184,166,0.2);
}

#cos-sorter-toggle.cos-light #cos-sorter-badge {
  border-color: #f6f1e8;
}

/* Panel */
#cos-sorter-panel.cos-light {
  background: #f1ece4;
  box-shadow: 0 24px 64px rgba(26, 25, 23, 0.12), 0 0 0 1px rgba(26, 25, 23, 0.06);
  color: #1a1917;
}

/* Header - Ocean Depths teal gradient */

/* Status bar */
#cos-sorter-panel.cos-light #cos-status-bar {
  background: #ffffff;
  border-bottom-color: #e2dbcb;
  color: #6f695e;
}
#cos-sorter-panel.cos-light #cos-load-progress { background: rgba(20, 184, 166, 0.08); border-bottom-color: rgba(20, 184, 166, 0.3); }
#cos-sorter-panel.cos-light #cos-lp-text { color: #0f766e; }
#cos-sorter-panel.cos-light #cos-lp-count { color: #1a1917; }
#cos-sorter-panel.cos-light #cos-lp-count.cos-lp-bump { color: #0f766e; }
#cos-sorter-panel.cos-light .cos-lp-track { background: rgba(0, 0, 0, 0.08); }
#cos-sorter-panel.cos-light #cos-lp-sub { color: #6f695e; }
#cos-sorter-panel.cos-light #cos-acct-flag.cos-acct-ok { color: #0f766e; }
#cos-sorter-panel.cos-light #cos-acct-flag.cos-acct-warn { color: #b45309; }
#cos-sorter-panel.cos-light .cos-rule-tag { color: #b45309; border-color: rgba(180, 83, 9, 0.35); }
#cos-sorter-panel.cos-light #cos-load-progress.cos-lp-error #cos-lp-text { color: #b45309; }

/* Autoscroll button */
#cos-sorter-panel.cos-light #cos-autoscroll-btn {
  border-color: rgba(20, 184, 166, 0.4);
  background: rgba(20, 184, 166, 0.06);
  color: #14b8a6;
}

#cos-sorter-panel.cos-light #cos-autoscroll-btn:hover {
  background: rgba(20, 184, 166, 0.12);
  border-color: rgba(20, 184, 166, 0.6);
  color: #0f766e;
}

#cos-sorter-panel.cos-light #cos-autoscroll-btn.cos-autoscroll-active {
  background: rgba(239, 68, 68, 0.08);
  border-color: rgba(239, 68, 68, 0.4);
  color: #dc2626;
}

#cos-sorter-panel.cos-light #cos-autoscroll-btn.cos-autoscroll-done {
  background: rgba(16, 185, 129, 0.08);
  border-color: rgba(16, 185, 129, 0.3);
  color: #059669;
  opacity: 0.6;
  cursor: not-allowed;
}

#cos-sorter-panel.cos-light #cos-autoscroll-btn.cos-autoscroll-done:hover::after {
  background: #ebe5d9;
  color: #1a1917;
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
}

/* Controls */
#cos-sorter-panel.cos-light #cos-controls {
  background: #f6f1e8;
  border-bottom-color: #e2dbcb;
}

#cos-sorter-panel.cos-light .cos-control-group label {
  color: #847e72;
}

#cos-sorter-panel.cos-light .cos-control-group select,
#cos-sorter-panel.cos-light .cos-control-group input {
  background-color: #ffffff;
  border-color: #d2ccc0;
  color: #1a1917;
}

#cos-sorter-panel.cos-light .cos-control-group select {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='%2364748b' viewBox='0 0 16 16'%3E%3Cpath d='M8 11L3 6h10z'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
}

#cos-sorter-panel.cos-light .cos-control-group select:focus {
  border-color: #14b8a6;
  background-color: #ffffff;
  box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.1);
}

#cos-sorter-panel.cos-light .cos-control-group input:focus {
  border-color: #14b8a6;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.1);
}

#cos-sorter-panel.cos-light .cos-control-group input::placeholder {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-control-group select option {
  background: #ffffff;
  color: #1a1917;
}

#cos-sorter-panel.cos-light .cos-persist-text {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-toggle {
  background: rgba(148, 163, 184, 0.25);
}

#cos-sorter-panel.cos-light .cos-toggle-knob {
  background: #d2ccc0;
}

#cos-sorter-panel.cos-light .cos-toggle-on {
  background: rgba(20, 184, 166, 0.3);
}

#cos-sorter-panel.cos-light .cos-toggle-on .cos-toggle-knob {
  background: #14b8a6;
}

/* Items */
#cos-sorter-panel.cos-light .cos-item {
  background: #ffffff;
  border-color: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-item:hover {
  background: #f6f1e8;
  border-color: #e2dbcb;
}

#cos-sorter-panel.cos-light .cos-item-rank {
  background: #ebe5d9;
  color: #847e72;
}

#cos-sorter-panel.cos-light .cos-item-merchant {
  color: #1a1917;
}

#cos-sorter-panel.cos-light .cos-item-desc {
  color: #847e72;
}

#cos-sorter-panel.cos-light .cos-item-expiry {
  color: #dc2626;
}

#cos-sorter-panel.cos-light .cos-reward-label {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-reward-max {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-child-reward-max {
  color: #9e978b;
}

/* Pills - lighter backgrounds for light theme */
#cos-sorter-panel.cos-light .cos-item-pill {
  opacity: 0.9;
}

/* Group styles */
#cos-sorter-panel.cos-light .cos-group {
  border-color: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-group:hover {
  border-color: #e2dbcb;
}

#cos-sorter-panel.cos-light .cos-group-expanded {
  border-color: rgba(20, 184, 166, 0.2);
}

#cos-sorter-panel.cos-light .cos-group-expanded .cos-group-header {
  background: rgba(20, 184, 166, 0.04);
}

#cos-sorter-panel.cos-light .cos-bonus-header {
  border-left-color: #d97706 !important;
}

#cos-sorter-panel.cos-light .cos-bonus-header .cos-item-rank {
  color: #d97706 !important;
}

#cos-sorter-panel.cos-light .cos-group-expanded .cos-bonus-header {
  background: rgba(245, 158, 11, 0.04);
}

#cos-sorter-panel.cos-light .cos-group-count {
  color: #14b8a6;
  background: rgba(20, 184, 166, 0.08);
}

#cos-sorter-panel.cos-light .cos-group-chevron {
  color: #9e978b;
}

#cos-sorter-panel.cos-light .cos-group-header:hover .cos-group-chevron {
  color: #14b8a6;
}

#cos-sorter-panel.cos-light .cos-group-children {
  background: #faf6f0;
  border-top-color: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-group-child {
  border-bottom-color: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-group-child:hover {
  background: #ebe5d9;
}

#cos-sorter-panel.cos-light .cos-child-info .cos-item-desc {
  color: #847e72;
}

/* Arrow link */
#cos-sorter-panel.cos-light .cos-item-link {
  box-shadow: 0 2px 8px rgba(20, 184, 166, 0.2);
}

/* Empty state */
#cos-sorter-panel.cos-light .cos-empty-state {
  color: #847e72;
}

/* Scrollbar */
#cos-sorter-panel.cos-light .cos-col-list::-webkit-scrollbar-thumb {
  background: #d2ccc0;
}

#cos-sorter-panel.cos-light .cos-col-list::-webkit-scrollbar-thumb:hover {
  background: #9e978b;
}

/* ============================================
   Favorites Star Button
   ============================================ */
.cos-fav-btn {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 13px;
  color: rgba(255,255,255,0.2);
  padding: 0 2px;
  flex-shrink: 0;
  transition: color 0.2s, transform 0.15s;
  line-height: 1;
  width: 20px;
  min-width: 20px;
  text-align: center;
}
.cos-fav-btn:hover {
  color: #fbbf24;
  transform: scale(1.2);
}
.cos-fav-btn.cos-fav-active {
  color: #fbbf24;
  text-shadow: 0 0 6px rgba(251, 191, 36, 0.4);
}

@keyframes cos-fav-pulse {
  0% { transform: scale(1); }
  40% { transform: scale(1.6); }
  70% { transform: scale(0.9); }
  100% { transform: scale(1); }
}

.cos-fav-btn.cos-fav-just-activated {
  animation: cos-fav-pulse 0.45s ease-out;
}

/* Toast notification */
#cos-toast {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 2147483647;
  padding: 10px 16px;
  background: #2f2c27;
  color: #f1ece4;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-left: 3px solid #34d399;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 500;
  font-family: inherit;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.4);
  opacity: 0;
  transform: translateY(10px);
  transition: opacity 0.25s, transform 0.25s;
  pointer-events: none;
  max-width: 320px;
}

#cos-toast.cos-toast-visible {
  opacity: 1;
  transform: translateY(0);
}

#cos-toast.cos-toast-warning {
  border-left-color: #fbbf24;
}

#cos-toast.cos-toast-error {
  border-left-color: #f87171;
}
#cos-sorter-panel.cos-light .cos-fav-btn {
  color: rgba(0,0,0,0.15);
}
#cos-sorter-panel.cos-light .cos-fav-btn:hover {
  color: #d97706;
}
#cos-sorter-panel.cos-light .cos-fav-btn.cos-fav-active {
  color: #d97706;
  text-shadow: none;
}

/* ============================================
   Alerts — row bell, met-banner, manager
   ============================================ */
.cos-alert-btn {
  background: none;
  border: none;
  cursor: pointer;
  color: rgba(255,255,255,0.2);
  padding: 0;
  flex-shrink: 0;
  width: 20px;
  min-width: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color 0.2s, transform 0.15s;
}
.cos-alert-btn svg { width: 14px; height: 14px; pointer-events: none; }
.cos-alert-btn:hover { color: #5eead4; transform: scale(1.15); }
.cos-alert-btn.cos-alert-active { color: #5eead4; }
#cos-sorter-panel.cos-light .cos-alert-btn { color: rgba(0,0,0,0.18); }
#cos-sorter-panel.cos-light .cos-alert-btn:hover,
#cos-sorter-panel.cos-light .cos-alert-btn.cos-alert-active { color: #14b8a6; }

#cos-alerts-banner {
  flex-shrink: 0;
  padding: 8px 14px;
  background: rgba(20, 184, 166, 0.12);
  border-bottom: 1px solid rgba(20, 184, 166, 0.25);
}
.cos-alerts-banner-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: #5eead4;
  margin-bottom: 6px;
}
.cos-alerts-banner-head svg { width: 13px; height: 13px; }
.cos-alerts-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.cos-alert-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 10px;
  background: rgba(20, 184, 166, 0.25);
  color: #f6f1e8;
  text-decoration: none;
  white-space: nowrap;
}
a.cos-alert-chip:hover { background: rgba(20, 184, 166, 0.4); }
#cos-sorter-panel.cos-light #cos-alerts-banner {
  background: rgba(20, 184, 166, 0.08);
  border-bottom-color: rgba(20, 184, 166, 0.2);
}
#cos-sorter-panel.cos-light .cos-alerts-banner-head { color: #0f766e; }
#cos-sorter-panel.cos-light .cos-alert-chip { background: rgba(20, 184, 166, 0.12); color: #0f766e; }

/* Alerts manager (reuses .cos-cat-editor shell) */
.cos-alerts-hint { font-size: 10px; color: #9e978b; margin-bottom: 10px; line-height: 1.4; }
.cos-alert-rule { font-size: 9px; color: #847e72; white-space: nowrap; }
.cos-alert-rule.cos-alert-met { color: #34d399; font-weight: 700; }
.cos-alert-type-select {
  flex: 0 0 auto;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: #f1ece4;
  font-size: 11px;
}
.cos-alert-thresh-input { flex: 0 0 70px !important; min-width: 0 !important; }
#cos-alert-add-btn {
  width: 100% !important;
  min-width: 0 !important;
  padding: 8px !important;
  border-radius: 8px;
  border: 1px solid rgba(20, 184, 166, 0.35);
  background: rgba(20, 184, 166, 0.18);
  color: #5eead4;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
}
#cos-alert-add-btn:hover { background: rgba(20, 184, 166, 0.3); }
#cos-alert-count { opacity: 0.6; font-weight: 400; }
.cos-cat-editor-light .cos-alert-type-select { background: #f6f1e8; border-color: #e2dbcb; color: #1a1917; }
#cos-sorter-panel.cos-light .cos-alert-rule.cos-alert-met { color: #059669; }

/* Settings panel (reuses the .cos-cat-editor shell and the .cos-toggle switch) */
.cos-settings-section + .cos-settings-section { margin-top: 16px; }
.cos-settings-title {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;
  color: #847e72; margin: 0 0 6px;
}
.cos-settings-links { display: flex; gap: 4px; text-transform: none; letter-spacing: 0; }
.cos-settings-links button {
  all: unset; cursor: pointer; font-size: 10px; font-weight: 600; color: #5eead4;
  padding: 2px 6px; border-radius: 4px;
}
.cos-settings-links button:hover { background: rgba(20, 184, 166, 0.15); }
.cos-settings-row { cursor: pointer; user-select: none; }
.cos-settings-row:hover { background: rgba(255, 255, 255, 0.06); }
.cos-settings-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cos-settings-desc { font-size: 9.5px; color: #847e72; line-height: 1.4; }
.cos-cat-editor-light .cos-settings-links button { color: #0d9488; }
.cos-cat-editor-light .cos-settings-links button:hover { background: rgba(20, 184, 166, 0.08); }
.cos-cat-editor-light .cos-settings-row:hover { background: #efe9dd; }

/* Settings → "Show in the list": each switch that is OFF puts a cos-hide-<key>
   class on the panel and the matching extra disappears everywhere (rows, group
   children, bonus accordions) with no re-render. Rate history is also gated in
   the renderers, because it changes whether a row is expandable at all. */
#cos-sorter-panel.cos-hide-rank .cos-item-rank,
#cos-sorter-panel.cos-hide-desc .cos-item-desc,
#cos-sorter-panel.cos-hide-pills .cos-item-pill,
#cos-sorter-panel.cos-hide-changes .cos-change-tag,
#cos-sorter-panel.cos-hide-prices .cos-price-drop,
#cos-sorter-panel.cos-hide-expiry .cos-item-expiry:not(.cos-item-starts),
#cos-sorter-panel.cos-hide-attribution .cos-item-attribution,
#cos-sorter-panel.cos-hide-rules .cos-rule-tags,
#cos-sorter-panel.cos-hide-bells .cos-alert-btn,
#cos-sorter-panel.cos-hide-history .cos-spark,
#cos-sorter-panel.cos-hide-banners #cos-alerts-banner,
#cos-sorter-panel.cos-hide-banners #cos-trending-banner { display: none !important; }

/* ============================================
   Trending — favorites whose rate jumped or are new since the last snapshot
   ============================================ */
#cos-trending-banner {
  flex-shrink: 0;
  padding: 8px 14px;
  background: rgba(251, 191, 36, 0.10);
  border-bottom: 1px solid rgba(251, 191, 36, 0.25);
}
.cos-trending-banner-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: #fbbf24;
  margin-bottom: 6px;
}
.cos-trending-banner-head svg { width: 13px; height: 13px; }
.cos-trend-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 10px;
  background: rgba(251, 191, 36, 0.18);
  color: #fef3c7;
  text-decoration: none;
  white-space: nowrap;
}
.cos-trend-chip .cos-trend-tag {
  font-size: 8px;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(251, 191, 36, 0.4);
  color: #1a1917;
  letter-spacing: 0.3px;
}
.cos-trend-chip.cos-trend-new .cos-trend-tag { background: #34d399; color: #1a1917; }
a.cos-trend-chip:hover { background: rgba(251, 191, 36, 0.32); }
#cos-sorter-panel.cos-light #cos-trending-banner {
  background: rgba(217, 119, 6, 0.08);
  border-bottom-color: rgba(217, 119, 6, 0.2);
}
#cos-sorter-panel.cos-light .cos-trending-banner-head { color: #b45309; }
#cos-sorter-panel.cos-light .cos-trend-chip { background: rgba(217, 119, 6, 0.12); color: #b45309; }
#cos-sorter-panel.cos-light .cos-trend-chip .cos-trend-tag { background: rgba(217, 119, 6, 0.5); color: #fff; }
#cos-sorter-panel.cos-light .cos-trend-chip.cos-trend-new .cos-trend-tag { background: #059669; color: #fff; }

/* ============================================
   Sparkline — inline rate-history mini chart shown inside expanded accordions
   ============================================ */
.cos-spark {
  margin: 0 12px 6px 40px;
  padding: 6px 10px;
  background: rgba(20, 184, 166, 0.06);
  border-left: 2px solid rgba(20, 184, 166, 0.3);
  border-radius: 4px;
}
.cos-spark-svg {
  width: 100%;
  max-width: 300px;
  height: auto;
  display: block;
  overflow: visible;
}
.cos-spark-line {
  fill: none;
  stroke: #2dd4bf;
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.cos-spark-area {
  fill: rgba(45, 212, 191, 0.10);
  stroke: none;
}
.cos-spark-grid {
  stroke: rgba(158, 151, 139, 0.28);
  stroke-width: 0.7;
  stroke-dasharray: 3 3;
}
.cos-spark-axis {
  fill: #9e978b;
  font-size: 8.5px;
  font-weight: 600;
}
.cos-spark-now {
  fill: #34d399;
  font-size: 9.5px;
  font-weight: 700;
}
.cos-spark-dot {
  fill: #2dd4bf;
}
.cos-spark-dot-current {
  fill: #34d399;
  stroke: #f1ece4;
  stroke-width: 1;
}
.cos-spark-summary {
  margin-top: 4px;
  font-size: 9px;
  color: #9e978b;
  font-weight: 500;
  line-height: 1.4;
}
#cos-sorter-panel.cos-light .cos-spark {
  background: rgba(20, 184, 166, 0.04);
  border-left-color: rgba(20, 184, 166, 0.25);
}
#cos-sorter-panel.cos-light .cos-spark-line { stroke: #0d9488; }
#cos-sorter-panel.cos-light .cos-spark-area { fill: rgba(13, 148, 136, 0.08); }
#cos-sorter-panel.cos-light .cos-spark-grid { stroke: rgba(132, 126, 114, 0.30); }
#cos-sorter-panel.cos-light .cos-spark-axis { fill: #847e72; }
#cos-sorter-panel.cos-light .cos-spark-now { fill: #059669; }
#cos-sorter-panel.cos-light .cos-spark-dot { fill: #0d9488; }
#cos-sorter-panel.cos-light .cos-spark-dot-current { fill: #059669; stroke: #ffffff; }
#cos-sorter-panel.cos-light .cos-spark-summary { color: #847e72; }

/* ============================================
   Change Indicators
   ============================================ */
.cos-change-tag {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255,255,255,0.06);
  letter-spacing: 0.3px;
  flex-shrink: 0;
  line-height: 1.4;
}
#cos-sorter-panel.cos-light .cos-change-tag {
  background: rgba(0,0,0,0.05);
}

/* ============================================
   Action Bar (Launch Favorites / Auto-Visit)
   ============================================ */
#cos-action-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 12px 8px;
  border-bottom: 1px solid rgba(255,255,255,0.06);
  flex-shrink: 0;
}
#cos-action-bar button {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 8px;
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 8px;
  background: rgba(255,255,255,0.04);
  color: #c4b5fd;
  font-size: 10px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}
#cos-action-bar button:hover {
  background: rgba(20, 184, 166, 0.15);
  border-color: rgba(20, 184, 166, 0.3);
  color: #e0d4ff;
}
#cos-action-bar button.cos-autoscroll-active {
  background: rgba(239, 68, 68, 0.15);
  border-color: rgba(239, 68, 68, 0.3);
  color: #fca5a5;
}
#cos-action-bar button svg {
  pointer-events: none;
  flex-shrink: 0;
}

#cos-edit-favs-btn {
  flex: 0 0 auto !important;
  width: 32px !important;
  min-width: 32px !important;
  max-width: 32px !important;
  padding: 0 !important;
  font-size: 12px;
}

.cos-fav-add-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.cos-fav-warning {
  font-size: 10px;
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.1);
  border: 1px solid rgba(245, 158, 11, 0.2);
  border-radius: 6px;
  padding: 6px 10px;
  margin-bottom: 8px;
}

.cos-fav-row-missing {
  border-color: rgba(245, 158, 11, 0.3) !important;
  background: rgba(245, 158, 11, 0.05) !important;
}

.cos-fav-inline-domain {
  flex: 1;
  min-width: 0 !important;
  padding: 4px 8px !important;
  border-radius: 6px;
  border: 1px solid rgba(245, 158, 11, 0.4);
  background: rgba(0, 0, 0, 0.2);
  color: #f1ece4;
  font-size: 10px;
  font-family: inherit;
  box-sizing: border-box;
}

.cos-fav-inline-domain:focus {
  outline: none;
  border-color: #fbbf24;
}

.cos-fav-add-row {
  display: flex;
  gap: 8px;
}

.cos-fav-add-row input {
  flex: 1;
  min-width: 0 !important;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: #f1ece4;
  font-size: 11px;
  font-family: inherit;
  box-sizing: border-box;
}

#cos-fav-add-btn {
  width: 100% !important;
  min-width: 0 !important;
  padding: 8px !important;
  border-radius: 8px;
  border: 1px solid rgba(20, 184, 166, 0.35);
  background: rgba(20, 184, 166, 0.18);
  color: #5eead4;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
  font-family: inherit;
}

#cos-fav-add-btn:hover {
  background: rgba(20, 184, 166, 0.3);
}
#cos-fav-count {
  opacity: 0.6;
  font-weight: 400;
}

/* Light theme action bar */
#cos-sorter-panel.cos-light #cos-action-bar {
  border-bottom-color: #e2dbcb;
}
#cos-sorter-panel.cos-light #cos-action-bar button {
  background: #ebe5d9;
  border-color: #e2dbcb;
  color: #14b8a6;
}
#cos-sorter-panel.cos-light #cos-action-bar button:hover {
  background: #f6f1e8;
  border-color: #5eead4;
  color: #0f766e;
}
#cos-sorter-panel.cos-light #cos-action-bar button.cos-autoscroll-active {
  background: #fef2f2;
  border-color: #fca5a5;
  color: #dc2626;
}

/* ============================================
   Category Editor
   ============================================ */
.cos-cat-editor {
  position: absolute;
  top: 50px;
  left: 10px;
  right: 10px;
  bottom: 10px;
  background: #211f1b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  z-index: 55;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  overflow: hidden;
}

.cos-cat-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 12px;
  font-weight: 600;
  color: #f1ece4;
}

.cos-cat-editor-header button {
  background: none;
  border: none;
  color: #9e978b;
  cursor: pointer;
  font-size: 13px;
  padding: 2px 8px !important;
  min-width: 0 !important;
  border-radius: 4px;
}

.cos-cat-editor-header button:hover {
  color: #f87171;
  background: rgba(248, 113, 113, 0.1);
}

.cos-cat-editor-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px 16px;
}

.cos-cat-editor-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cos-cat-editor-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.05);
}

.cos-cat-editor-name {
  flex: 1;
  font-size: 11px;
  font-weight: 600;
  color: #f1ece4;
}

.cos-cat-editor-domains {
  font-size: 9px;
  color: #847e72;
}

.cos-cat-editor-del {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 11px;
  padding: 3px 6px !important;
  min-width: 0 !important;
  border-radius: 4px;
  color: #9e978b;
}

.cos-cat-editor-del:hover { color: #f87171; background: rgba(248, 113, 113, 0.1); }

/* Light theme editor */
.cos-cat-editor-light {
  background: #ffffff !important;
  border-color: #e2dbcb !important;
}

.cos-cat-editor-light .cos-cat-editor-header {
  border-bottom-color: #e2dbcb;
  color: #1a1917;
}

.cos-cat-editor-light .cos-cat-editor-row {
  background: #f6f1e8;
  border-color: #e2dbcb;
}

.cos-cat-editor-light .cos-cat-editor-name { color: #1a1917; }

.cos-cat-editor-light .cos-fav-add-row input {
  background: #f6f1e8;
  border-color: #e2dbcb;
  color: #1a1917;
}

.cos-cat-editor-light #cos-fav-add-btn {
  background: rgba(20, 184, 166, 0.08);
  border-color: rgba(20, 184, 166, 0.3);
  color: #14b8a6;
}

.cos-cat-editor-light #cos-fav-add-btn:hover {
  background: rgba(20, 184, 166, 0.15);
}

`;
    document.head.appendChild(cosStyle);

    // ------------------------------------------
    // UI code (from content.js)
    // ------------------------------------------

  // =============================================
  // STATE
  // =============================================
  let allItems = [];
  let bufferedItems = [];
  let upcomingItems = []; // deals that start later: shown in the list, left out of everything else (see takeItems)
  let currentSort = 'value-desc';
  let currentFilter = 'all';
  let searchQuery = '';
  let panelVisible = false;
  let panelMinimized = false;
  let expandedGroups = new Set();
  let currentTheme = 'dark';
  let favorites = new Set();
  let previousHistory = {};  // Frozen at init — used for all change comparisons this session
  let loadAllTriggered = false;
  let autoScrolling = false;
  let autoScrollInterval = null;
  let visitInterval = null;
  let visitQueue = [];
  let visitIdx = 0;
  let visitTabs = []; // every tab Auto-Visit has opened, so we can sweep-close leftovers
  let persistFilters = false;
  let favsOnTop = false;
  let singleColumn = true;
  let dollarFirst = false;
  let mergedView = true;
  let alerts = {};                       // merchantName -> { type:'percentage'|'dollar', threshold:Number }
  const alertedThisSession = new Set();  // alert keys already toasted, so we don't re-toast every reload
  let historySeries = {};                // merchantName -> [{date, value, type, raw}], capped HISTORY_SERIES_CAP entries per type; sparkline data
  let knownDomains = {};                  // merchantName -> domain for any TRACKED merchant; lets a feed RENAME be matched back by its stable domain
  const HISTORY_SERIES_CAP = 30;

  // Settings panel (gear button in the header).
  // uiPrefs: which list extras to show. Every key defaults to ON, so a fresh
  // install looks exactly as before; a key is stored only once it's turned off.
  // visitTracked: Favorites / Auto-Visit open the offer's C1S tracking link
  // instead of the plain store site (see getVisitUrl).
  // The account-status check switch lives under a SHARED key (ACCT_CHECK_KEY,
  // below) because the Rewards Tracker runs the same check and honors it too.
  let uiPrefs = {};
  let visitTracked = false;
  // Running version. Tampermonkey exposes GM_info even with @grant none; the
  // literal is the fallback for managers that don't. KEEP IN SYNC with @version.
  const SORTER_VERSION = (typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) || '1.20.3';
  // [key, label, what it hides]. key doubles as the panel class suffix (cos-hide-<key>).
  const UI_PREF_FIELDS = [
    ['rank',        'Rank numbers',            'The numbered badge at the left of each row.'],
    ['desc',        'Offer text',              'The one-line offer description under the store name.'],
    ['pills',       'Kind of offer',           'Exclusive, Bonus, Deal or Expiring next to the store name.'],
    ['changes',     'Change tags',             'NEW, UP and DOWN next to a store: what changed since you loaded the offers before.'],
    ['prices',      'Price drops',             'Old → new price lines on price-drop offers.'],
    ['expiry',      'Expiry lines',            '"Expires in 3 days" lines. Rows that expire soon keep their tint.'],
    ['attribution', 'Days to buy',            '"30 days to buy" lines: how long after a click a purchase still counts.'],
    ['rules',       'Rule tags',               'Limits such as "1 per customer" or "New customers only".'],
    ['bells',       'Alert bells',             'The bell in each row that sets an alert. The Alerts button still works.'],
    ['history',     'Rate history',            'The expand arrow and the chart of past rates for a store.'],
    ['banners',     'News above the list',     'The lines about alerts that are reached and favorites that went up.'],
  ];

  // =============================================
  // STORAGE HELPERS
  // =============================================
  // All localStorage access goes through these so try/catch boilerplate isn't
  // smeared through every load/save site. Failures (quota, private-browsing,
  // disabled storage) collapse to the default value — never throw.
  //
  // storeGetString:  raw string value or default
  // storeGetJSON:    parsed JSON value or default (catches JSON.parse errors too)
  // storeSet:        write string-or-JSON-stringified value; deletes when value is undefined
  function storeGetString(key, def) {
    try { const v = localStorage.getItem(key); return v === null ? def : v; }
    catch (_) { return def; }
  }
  function storeGetJSON(key, def) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : JSON.parse(v);
    } catch (_) { return def; }
  }
  function storeSet(key, val) {
    try {
      if (val === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val));
    } catch (_) {}
  }

  // =============================================
  // PERSISTENCE
  // =============================================
  function loadFavorites() {
    const arr = storeGetJSON('cos-sorter-favorites', null);
    if (Array.isArray(arr)) favorites = new Set(arr);
  }

  function saveFavorites() {
    storeSet('cos-sorter-favorites', [...favorites]);
  }

  // Panel open-state persistence. Default is CLOSED.
  function loadPanelVisible() {
    return storeGetString('cos-sorter-panel-visible', 'false') === 'true';
  }

  function savePanelVisible() {
    storeSet('cos-sorter-panel-visible', panelVisible ? 'true' : 'false');
  }

  // Settings → "Show in the list". Only OFF keys are stored (ON is the default),
  // so an extra added in a later version starts ON for everyone, and a backup
  // from an older version imports cleanly.
  const UI_PREF_KEYS = new Set(UI_PREF_FIELDS.map(f => f[0]));
  function sanitizeUiPrefs(obj) {
    const out = {};
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const k of UI_PREF_KEYS) if (obj[k] === false) out[k] = false;
    return out;
  }
  function loadUiPrefs() { uiPrefs = sanitizeUiPrefs(storeGetJSON('cos-sorter-ui-prefs', null)); }
  function saveUiPrefs() {
    uiPrefs = sanitizeUiPrefs(uiPrefs);
    storeSet('cos-sorter-ui-prefs', Object.keys(uiPrefs).length ? uiPrefs : undefined);
  }
  function showPref(key) { return uiPrefs[key] !== false; }
  // Each OFF switch becomes a cos-hide-<key> class on the panel; the CSS does the
  // hiding, so no re-render is needed (rate history is the one exception — see
  // the renderers, where it decides whether a row is expandable at all).
  function applyUiPrefs() {
    const panel = document.getElementById('cos-sorter-panel');
    if (!panel) return;
    for (const [key] of UI_PREF_FIELDS) panel.classList.toggle('cos-hide-' + key, !showPref(key));
  }

  function loadVisitTracked() { visitTracked = storeGetString('cos-sorter-visit-tracked', 'false') === 'true'; }
  function saveVisitTracked() { storeSet('cos-sorter-visit-tracked', visitTracked ? 'true' : 'false'); }

  // Map v1.6.x sort/filter values onto the v1.7 simplified set. Old values
  // were per-type (percentage-desc, dollar-desc, etc.) and per-type filters
  // (percentage, dollar) — both collapsed in v1.7 since columns already separate
  // by type. Returns the canonical value, falling back to the v1.7 default.
  function migrateSortValue(v) {
    if (!v) return 'value-desc';
    if (v === 'value-desc' || v === 'value-asc' || v === 'merchant-asc' || v === 'merchant-desc') return v;
    if (v === 'percentage-desc' || v === 'dollar-desc') return 'value-desc';
    if (v === 'percentage-asc' || v === 'dollar-asc') return 'value-asc';
    return 'value-desc';
  }
  function migrateFilterValue(v) {
    if (!v) return 'all';
    if (v === 'percentage' || v === 'dollar') return 'all'; // columns handle this now
    return v;
  }

  function loadPersistFilters() {
    persistFilters = storeGetString('cos-sorter-persist-filters', 'false') === 'true';
    if (persistFilters) {
      const s = storeGetString('cos-sorter-sort', null);
      const f = storeGetString('cos-sorter-filter', null);
      if (s) currentSort = migrateSortValue(s);
      if (f) currentFilter = migrateFilterValue(f);
    }
  }

  function savePersistFilters() {
    storeSet('cos-sorter-persist-filters', persistFilters ? 'true' : 'false');
    if (persistFilters) {
      storeSet('cos-sorter-sort', currentSort);
      storeSet('cos-sorter-filter', currentFilter);
    } else {
      storeSet('cos-sorter-sort', undefined);
      storeSet('cos-sorter-filter', undefined);
    }
  }

  function loadFavsOnTop() {
    favsOnTop = storeGetString('cos-sorter-favs-on-top', 'false') === 'true';
  }

  function saveFavsOnTop() {
    storeSet('cos-sorter-favs-on-top', favsOnTop ? 'true' : 'false');
  }

  function loadSingleColumn() {
    // Default ON — fresh users start in single-column (merged) view.
    singleColumn = storeGetString('cos-sorter-single-column', 'true') === 'true';
  }

  function saveSingleColumn() {
    storeSet('cos-sorter-single-column', singleColumn ? 'true' : 'false');
  }

  function loadDollarFirst() {
    dollarFirst = storeGetString('cos-sorter-dollar-first', 'false') === 'true';
  }

  function saveDollarFirst() {
    storeSet('cos-sorter-dollar-first', dollarFirst ? 'true' : 'false');
  }

  function loadMergedView() {
    // Default ON — combined %/$ list is the default single-column layout.
    mergedView = storeGetString('cos-sorter-merged-view', 'true') === 'true';
  }

  function saveMergedView() {
    storeSet('cos-sorter-merged-view', mergedView ? 'true' : 'false');
  }

  function loadAlerts() {
    const data = storeGetJSON('cos-sorter-alerts', null);
    if (data && typeof data === 'object' && !Array.isArray(data)) alerts = data;
  }

  function saveAlerts() {
    storeSet('cos-sorter-alerts', alerts);
  }

  // Per-merchant timeline of distinct rate observations. Powers the inline sparkline
  // shown when a merchant accordion is expanded. New entries are appended only when
  // the rate actually changes (see updateHistorySeries) so the series is a meaningful
  // change log rather than a daily-duplicate timeline.
  function loadHistorySeries() {
    const data = storeGetJSON('cos-sorter-history-series', null);
    if (data && typeof data === 'object' && !Array.isArray(data)) historySeries = data;
    // First-run migration: seed the series with whatever the legacy single-snapshot
    // has, so users with prior data see a baseline point instead of "no history".
    // Only runs once — subsequent loads find historySeries already populated.
    if (Object.keys(historySeries).length === 0 && Object.keys(previousHistory).length > 0) {
      for (const [m, v] of Object.entries(previousHistory)) {
        if (!v || typeof v.cashbackValue !== 'number') continue;
        historySeries[m] = [{ date: v.date, value: v.cashbackValue, type: v.cashbackType, raw: v.cashbackRaw }];
      }
      saveHistorySeries();
    }
  }

  function saveHistorySeries() {
    storeSet('cos-sorter-history-series', historySeries);
  }

  function loadOfferHistory() {
    const data = storeGetJSON('cos-sorter-history', null);
    if (data && typeof data === 'object') previousHistory = data;
    // Deep freeze — this object must never change during this session
    previousHistory = JSON.parse(JSON.stringify(previousHistory));
    Object.freeze(previousHistory);
  }

  function snapshotOffers() {
    const now = new Date().toISOString();
    const best = {};
    for (const item of allItems) {
      if (isPromo(item)) continue; // Exclude bonus offers from history tracking
      const key = item.merchantName;
      if (!best[key] || item.cashbackValue > best[key].cashbackValue) {
        best[key] = { cashbackValue: item.cashbackValue, cashbackRaw: item.cashbackRaw, cashbackType: item.cashbackType, domain: item.domain || '' };
      }
    }
    // Merge with previous: preserve date if value unchanged
    const merged = {};
    for (const [k, v] of Object.entries(best)) {
      const prev = previousHistory[k];
      if (prev && prev.cashbackValue === v.cashbackValue && prev.cashbackType === v.cashbackType) {
        merged[k] = { ...v, date: prev.date };
        if (!merged[k].domain && prev.domain) merged[k].domain = prev.domain;
      } else {
        merged[k] = { ...v, date: now };
      }
    }
    // Keep merchants not in current set
    for (const [k, v] of Object.entries(previousHistory)) {
      if (!merged[k]) merged[k] = { ...v };
    }
    storeSet('cos-sorter-history', merged);
    updateHistorySeries();
  }

  // Append a new point to each merchant's series ONLY when their rate has actually
  // changed (different value or type) from the most recent entry. That way the
  // series stays meaningful — each point represents an observed change — and a
  // sparkline shows the rate's trajectory over time rather than a flat line of
  // duplicates from repeated Load Alls. A store can have a % AND a $ offer: each
  // kind keeps its own line, because 19% and $45 can't be compared.
  function updateHistorySeries() {
    const now = new Date().toISOString();
    const bestOf = new Map(); // merchant -> { type: best offer of that kind }
    for (const item of allItems) {
      if (isPromo(item) || !item.cashbackRaw) continue;
      if (!bestOf.has(item.merchantName)) bestOf.set(item.merchantName, {});
      const kinds = bestOf.get(item.merchantName), b = kinds[item.cashbackType];
      if (!b || item.cashbackValue > b.value) kinds[item.cashbackType] = { value: item.cashbackValue, type: item.cashbackType, raw: item.cashbackRaw };
    }
    let dirty = false;
    for (const [merchant, kinds] of bestOf) {
      const series = Object.hasOwn(historySeries, merchant) ? historySeries[merchant] : (historySeries[merchant] = []);
      for (const best of Object.values(kinds)) {
        const last = series.filter(e => e.type === best.type).pop();
        if (last && last.value === best.value) continue;
        series.push({ date: now, value: best.value, type: best.type, raw: best.raw });
        dirty = true;
      }
      capSeries(series);
    }
    if (dirty) saveHistorySeries();
  }

  // Keeps the newest HISTORY_SERIES_CAP points of each kind. Changes the array itself.
  function capSeries(series) {
    const left = {};
    for (let i = series.length - 1; i >= 0; i--) {
      const t = series[i].type;
      left[t] = (left[t] || 0) + 1;
      if (left[t] > HISTORY_SERIES_CAP) series.splice(i, 1);
    }
  }

  function getOfferChange(merchantName, currentValue, currentType) {
    const prev = previousHistory[merchantName];
    if (!prev) return null;
    if (prev.cashbackType !== currentType) return { tag: 'CHANGED', color: '#a78bfa', title: `Was ${prev.cashbackRaw} on ${new Date(prev.date).toLocaleDateString()}` };
    if (currentValue > prev.cashbackValue) return { tag: '\u25B2 UP', color: '#34d399', title: `Was ${prev.cashbackRaw} on ${new Date(prev.date).toLocaleDateString()}` };
    if (currentValue < prev.cashbackValue) return { tag: '\u25BC DOWN', color: '#f87171', title: `Was ${prev.cashbackRaw} on ${new Date(prev.date).toLocaleDateString()}` };
    return { tag: '\u2014', color: '#847e72', title: `No change: ${prev.cashbackRaw} since ${new Date(prev.date).toLocaleDateString()}` };
  }

  // =============================================
  // DATA EVENT
  // =============================================
  // A passing promo, or a deal that asks you to spend an amount first: no rate to
  // compare with others, so it stays out of the history, the alerts and the trends.
  function isPromo(it) {
    return !!(it._isHomePageBonus || it._isReactivation || it.stats?.rewardTiers?.some(t => t?.spendCents > 0));
  }
  // Decided when the page read the tile, so a deal never turns into a live offer by itself.
  function isUpcoming(it) {
    return !!it._isUpcoming;
  }
  // The deals to show as "Starts …". One whose start has passed leaves the list until
  // the page reads it again: then it is a normal offer.
  function waitingItems() {
    return upcomingItems.filter(i => !(Date.parse(i.startDate) <= Date.now()));
  }

  // A deal that starts later pays nothing yet, so it never enters allItems: history,
  // alerts, trending, Auto-Visit and the counts all read that. Only the list shows it.
  // allItems is always updated so lookups work (favorite star handler, auto-visit, etc.);
  // bufferedItems keeps track of pre-Load-All state for display purposes only.
  function takeItems(items) {
    allItems = items.filter(i => !isUpcoming(i));
    upcomingItems = items.filter(isUpcoming);
    if (!loadAllTriggered) bufferedItems = allItems;
  }

  window.addEventListener('cos-items-updated', (e) => {
    const items = e.detail.items;
    takeItems(items);
    // Auto-capture domains for favorited merchants (for Auto-Visit) AND for every
    // TRACKED merchant (favorite/alert/history) so a later feed RENAME can be
    // matched back by its stable domain (see reconcileRenames).
    let captured = false, kdChanged = false;
    for (const item of items) {
      if (!item.domain || !item.merchantName) continue;
      if (favorites.has(item.merchantName) && !manualFavDomains[item.merchantName]) {
        manualFavDomains[item.merchantName] = item.domain;
        captured = true;
      }
      if ((favorites.has(item.merchantName) || alerts[item.merchantName] || historySeries[item.merchantName]) && knownDomains[item.merchantName] !== item.domain) {
        knownDomains[item.merchantName] = item.domain;
        kdChanged = true;
      }
    }
    if (captured) saveManualFavDomains();
    if (kdChanged) saveKnownDomains();
    if (loadAllTriggered && panelVisible) { renderItems(); updateStatusBar(); }
    if (autoScrolling) { updateLoadProgress(); updateBadge(); }
    // While bulk-loading (autoScrolling) this event fires once per page; the
    // alert/trending re-eval is O(alerts × items) and items grow per page, so
    // coalesce it into ONE trailing pass. stopAutoScroll() flushes it, so no alert
    // is dropped. Gated on autoScrolling (not loadAllTriggered, which never resets)
    // so normal post-load feed updates still evaluate immediately.
    if (autoScrolling) scheduleAlertEval();
    else { evaluateAlerts({ toast: true }); updateTrendingBanner(); } // fire even when the panel is closed
    updateBadge();
  });

  // Coalesced alert + trending evaluation, used during Load All (see the handler).
  let alertEvalTimer = null;
  function scheduleAlertEval() {
    if (alertEvalTimer) clearTimeout(alertEvalTimer);
    alertEvalTimer = setTimeout(flushAlertEval, 400);
  }
  function flushAlertEval() {
    if (alertEvalTimer) { clearTimeout(alertEvalTimer); alertEvalTimer = null; }
    evaluateAlerts({ toast: true });
    updateTrendingBanner();
  }

  // Domain-fallback: when a favorited / alerted / tracked merchant is RENAMED in the
  // feed, its old name vanishes but its domain reappears under the new name. Match by
  // domain and migrate favorites + alerts + history + captured domains to the new
  // name, so a rename never silently drops alerts or resets a sparkline. Runs ONLY on
  // a fully-loaded feed (called from stopAutoScroll('complete')) — on a partial feed a
  // present merchant could look "absent" and trigger a false rename.
  function reconcileRenames() {
    if (!allItems || !allItems.length) return false;
    const present = new Set();
    const domainNames = new Map();    // domain -> Set of merchantNames currently in the feed
    for (const it of allItems) {
      if (it.merchantName) present.add(it.merchantName);
      if (it.domain && it.merchantName) {
        let s = domainNames.get(it.domain); if (!s) domainNames.set(it.domain, s = new Set());
        s.add(it.merchantName);
      }
    }
    // Only treat a domain as a rename target when it maps to EXACTLY ONE current
    // merchant — otherwise (e.g. "Amazon" + "Amazon Business" both on amazon.com)
    // we can't tell which is the rename, so we skip rather than mis-migrate.
    const feedByDomain = new Map();   // domain -> current merchantName (unambiguous only)
    for (const [dom, names] of domainNames) { if (names.size === 1) feedByDomain.set(dom, [...names][0]); }
    const tracked = new Set([...favorites, ...Object.keys(alerts), ...Object.keys(historySeries)]);
    let changed = false;
    for (const old of tracked) {
      if (present.has(old)) continue;             // still present under its old name → not renamed
      const dom = knownDomains[old] || manualFavDomains[old];
      if (!dom) continue;                          // no domain captured → can't match safely
      const neu = feedByDomain.get(dom);
      if (!neu || neu === old || !present.has(neu)) continue;
      if (favorites.has(old)) { favorites.delete(old); favorites.add(neu); }
      if (alerts[old]) { if (!alerts[neu]) alerts[neu] = alerts[old]; delete alerts[old]; }
      if (historySeries[old]) { historySeries[neu] = mergeSeries(historySeries[neu], historySeries[old]); delete historySeries[old]; }
      if (manualFavDomains[old]) { manualFavDomains[neu] = manualFavDomains[old]; delete manualFavDomains[old]; }
      knownDomains[neu] = dom; delete knownDomains[old];
      changed = true;
    }
    if (changed) { saveFavorites(); saveAlerts(); saveHistorySeries(); saveManualFavDomains(); saveKnownDomains(); }
    return changed;
  }

  // =============================================
  // UTILITIES
  // =============================================
  // Toast notification — less intrusive than alert(), auto-dismisses
  let toastTimer = null;
  function showToast(message, variant, ms) {
    let toast = document.getElementById('cos-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'cos-toast';
      document.body.appendChild(toast);
    }
    toast.className = variant ? `cos-toast-visible cos-toast-${variant}` : 'cos-toast-visible';
    toast.textContent = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.classList.remove('cos-toast-visible'); }, ms || 2500);
  }

  // Canonical COS escaper — kept identical across all four apps. Escapes the 5
  // HTML-sensitive chars INCLUDING quotes, so values are safe in attribute
  // contexts too (the old textContent round-trip left " and ' unescaped).
  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function generateClickId() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  // Activation links come from the feed (untrusted). Escaping alone doesn't stop
  // a `javascript:` URL, so only http(s) links survive (relative ones resolve
  // against the site); anything else becomes '' and renders as no link.
  function fixHref(href) {
    if (!href) return '';
    let u;
    try { u = new URL(String(href).replace(/__WBCLICKID__/g, generateClickId()), location.origin); } catch (_) { return ''; }
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  }

  const BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
  const TRENDING_UP_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>';

  // =============================================
  // UI: TOGGLE BUTTON (with resilience against removal)
  // =============================================

  const AUTO_VISIT_TIP = 'Opens the website of every store in the list for a few seconds and closes it again, one after another. Capital One Shopping can send you better offers for stores you visited. It asks first, and it buys nothing';
  function createToggleButton() {
    if (document.getElementById('cos-sorter-toggle')) return; // already exists
    const btn = document.createElement('div');
    btn.id = 'cos-sorter-toggle';
    btn.setAttribute('data-cos-sorter', '1');
    btn.title = 'Offer Sorter: every offer of Capital One Shopping in one list, best first';
    btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h12M3 18h6"/></svg><span id="cos-sorter-badge" style="display:none">0</span>`;
    btn.addEventListener('click', togglePanel);
    document.body.appendChild(btn);
    // Position immediately based on current roster — handles both first mount and re-injection
    positionMyFab();
    scheduleFan();
  }

  // Watch for our elements being removed from the DOM and re-inject
  function watchForRemoval() {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.removedNodes) {
          if (node.id === 'cos-sorter-toggle' || node.id === 'cos-sorter-panel' ||
              (node.nodeType === 1 && node.querySelector && (node.querySelector('#cos-sorter-toggle') || node.querySelector('#cos-sorter-panel')))) {
            console.log('[COS Sorter] Elements removed from DOM, re-injecting...');
            setTimeout(reinject, 100);
            return;
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Fallback: periodic check every 3s in case observer misses something
    setInterval(() => {
      if (!document.getElementById('cos-sorter-toggle')) {
        console.log('[COS Sorter] Toggle missing, re-injecting...');
        reinject();
      } else keepVisitFrame();
    }, 3000);
  }

  function reinject() {
    keepVisitFrame();
    if (!document.getElementById('cos-sorter-toggle')) createToggleButton();
    if (!document.getElementById('cos-sorter-panel')) {
      createPanel();
      applyTheme();
      applyColumnMode();
      applySectionOrder();
      updateFavCount();
      applyUiPrefs();           // the hide-* classes live on the panel element, so a fresh panel needs them again
      checkAccountFlags(false); // and the account chip (cached answer; a fresh chip starts hidden)
      // The fresh panel starts as "Load All" with no progress bar — put back
      // the real load state (a load may be running or finished).
      syncLoadButton();
      if (loadPhase && loadPhase !== 'done' && loadPhase !== 'error') setLoadPhase(loadPhase);
      if (panelVisible) {
        // Restore the open-slide state without animation (no need to reflow — the
        // panel was just inserted and is fresh).
        const p = document.getElementById('cos-sorter-panel');
        p.style.display = 'flex';
        p.classList.add('cos-open');
        renderItems();
        updateStatusBar();
      }
    }
    updateBadge();
  }

  function updateBadge() {
    const badge = document.getElementById('cos-sorter-badge');
    if (!badge) return;
    if (!loadAllTriggered || allItems.length === 0) { badge.style.display = 'none'; return; }
    badge.textContent = allItems.length;
    badge.style.display = 'flex';
  }

  // =============================================
  // UI: PANEL
  // =============================================
  function createPanel() {
    if (document.getElementById('cos-sorter-panel')) return; // already exists
    const panel = document.createElement('div');
    panel.id = 'cos-sorter-panel';
    panel.setAttribute('data-cos-sorter', '1');
    panel.innerHTML = `
      <div id="cos-sorter-header">
        <div class="cos-header-left">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h12M3 18h6"/></svg>
          <span>Offer Sorter</span>
        </div>
        <div class="cos-header-right">
          <button id="cos-goto-home-btn" title="Go to the start page of Capital One Shopping"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12L12 3l9 9"/><path d="M5 10v10h14V10"/></svg></button>
          <button id="cos-cols-btn" title="Switch to single column">
            <svg id="cos-cols-icon-two" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/></svg>
            <svg id="cos-cols-icon-one" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none"><rect x="6" y="4" width="12" height="16" rx="1"/></svg>
          </button>
          <button id="cos-merge-btn" title="Combine % and $ into one list">
            <svg id="cos-merge-icon-split" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/></svg>
            <svg id="cos-merge-icon-merged" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>
          </button>
          <button id="cos-swap-btn" title="Show the $ offers above the % offers"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 11 12 6 7 11"/><polyline points="7 13 12 18 17 13"/></svg></button>
          <button id="cos-settings-btn" title="Settings: what the list shows, the account check, and how stores open"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
          <button id="cos-data-btn" title="Save your favorites, alerts and rate history as a file, or bring them back from one"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
          <button id="cos-theme-btn" title="Light or dark">
            <svg id="cos-theme-icon-sun" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
            <svg id="cos-theme-icon-moon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="display:none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          </button>
          <button id="cos-minimize-btn" title="Make this panel small, or big again"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
          <button id="cos-close-btn" title="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
        </div>
      </div>
      <div id="cos-sorter-body">
        <div id="cos-status-bar">
          <span class="cos-status-left"><span id="cos-item-count">Press Load All to start</span><span id="cos-acct-flag" style="display:none"></span></span>
          <button id="cos-autoscroll-btn" title="${LOAD_TIP}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg> Load All</button>
        </div>
        <div id="cos-load-progress" style="display:none">
          <div class="cos-lp-row"><span id="cos-lp-text">Loading offers…</span><span id="cos-lp-count"></span></div>
          <div class="cos-lp-track"><div class="cos-lp-bar"></div></div>
          <div id="cos-lp-sub"></div>
        </div>
        <div id="cos-controls">
          <div class="cos-control-group"><label>Sort by</label>
            <select id="cos-sort-select">
              <option value="value-desc">Best first</option>
              <option value="value-asc">Worst first</option>
              <option value="merchant-asc">Store A-Z</option>
              <option value="merchant-desc">Store Z-A</option>
            </select>
          </div>
          <div class="cos-control-group"><label>Filter</label>
            <select id="cos-filter-select">
              <option value="all">All Offers</option>
              <option value="favorites">\u2605 Favorites Only</option>
              <option value="expiring">\u23f3 Expiring Soon</option>
              <option value="5plus">5%+ Back</option>
              <option value="25plus">25%+ Back</option>
              <option value="50plus">50%+ Back</option>
              <option value="75plus">75%+ Back</option>
              <option value="bonus">Bonus (spend an amount, get $)</option>
            </select>
          </div>
          <div class="cos-control-group cos-search-group">
            <div class="cos-search-wrap">
              <input type="text" id="cos-search-input" placeholder="Search stores..." />
              <button type="button" class="cos-search-clear" id="cos-search-clear" aria-label="Clear search" tabindex="-1">×</button>
            </div>
            <div class="cos-persist-group" title="On: the sort and the filter stay as you set them, also next time">
              <span class="cos-persist-text">Remember</span>
              <div id="cos-persist-toggle" class="cos-toggle"><div class="cos-toggle-knob"></div></div>
            </div>
            <div class="cos-persist-group" title="On: the stores you starred come first in each list">
              <span class="cos-persist-text">Favs on top</span>
              <div id="cos-favs-top-toggle" class="cos-toggle"><div class="cos-toggle-knob"></div></div>
            </div>
          </div>
        </div>
        <div id="cos-action-bar">
          <button id="cos-launch-favs-btn" title="Opens the website of each starred store for a few seconds and closes it again, one after another. It asks first, and it buys nothing"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg> Visit favorites <span id="cos-fav-count">(0)</span></button>
          <button id="cos-edit-favs-btn" title="Edit your favorites: add or remove a store, or give it its website">\u270E</button>
          <button id="cos-auto-visit-btn" title="${AUTO_VISIT_TIP}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> Auto-Visit</button>
          <button id="cos-alerts-btn" title="Tells you here when a store reaches the rate you want"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg> Alerts <span id="cos-alert-count">(0)</span></button>
        </div>
        <div id="cos-alerts-banner" style="display:none"></div>
        <div id="cos-trending-banner" style="display:none"></div>
        <div id="cos-results-container">
          <div class="cos-col" data-type="percentage">
            <div class="cos-col-header"><span id="cos-col-label-pct">% Back</span><span class="cos-col-count" id="cos-col-count-pct"></span></div>
            <div class="cos-col-list" id="cos-results-list-pct"></div>
          </div>
          <div class="cos-col" data-type="dollar">
            <div class="cos-col-header"><span>$ Back</span><span class="cos-col-count" id="cos-col-count-dollar"></span></div>
            <div class="cos-col-list" id="cos-results-list-dollar"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(panel);

    // Header buttons
    ['cos-close-btn', 'cos-minimize-btn', 'cos-theme-btn', 'cos-settings-btn', 'cos-data-btn', 'cos-goto-home-btn', 'cos-cols-btn', 'cos-swap-btn', 'cos-merge-btn'].forEach(id => {
      document.getElementById(id).addEventListener('mousedown', e => e.stopPropagation());
    });
    document.getElementById('cos-close-btn').addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.getElementById('cos-minimize-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleMinimize(); });
    document.getElementById('cos-theme-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleTheme(); });
    document.getElementById('cos-data-btn').addEventListener('click', (e) => { e.stopPropagation(); showDataMenu(); });
    document.getElementById('cos-settings-btn').addEventListener('click', (e) => { e.stopPropagation(); showSettingsEditor(); });
    document.getElementById('cos-goto-home-btn').addEventListener('click', (e) => { e.stopPropagation(); goToHomePage(); });
    document.getElementById('cos-cols-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleColumnMode(); });
    document.getElementById('cos-swap-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleSectionOrder(); });
    document.getElementById('cos-merge-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleMergeView(); });
    document.getElementById('cos-sort-select').addEventListener('change', (e) => { currentSort = e.target.value; if (persistFilters) savePersistFilters(); renderItems(); });
    document.getElementById('cos-filter-select').addEventListener('change', (e) => { currentFilter = e.target.value; if (persistFilters) savePersistFilters(); renderItems(); });
    document.getElementById('cos-search-input').addEventListener('input', (e) => { searchQuery = e.target.value.toLowerCase(); renderItems(); });
    document.getElementById('cos-search-clear').addEventListener('click', () => { const inp = document.getElementById('cos-search-input'); inp.value = ''; searchQuery = ''; renderItems(); inp.focus(); });
    const persistEl = document.getElementById('cos-persist-toggle');
    if (persistFilters) persistEl.classList.add('cos-toggle-on');
    persistEl.addEventListener('click', () => { persistFilters = !persistFilters; persistEl.classList.toggle('cos-toggle-on', persistFilters); savePersistFilters(); });
    const favsTopEl = document.getElementById('cos-favs-top-toggle');
    if (favsOnTop) favsTopEl.classList.add('cos-toggle-on');
    favsTopEl.addEventListener('click', () => { favsOnTop = !favsOnTop; favsTopEl.classList.toggle('cos-toggle-on', favsOnTop); saveFavsOnTop(); renderItems(); });
    // Sync dropdowns to loaded values (if persisted)
    document.getElementById('cos-sort-select').value = currentSort;
    document.getElementById('cos-filter-select').value = currentFilter;
    document.getElementById('cos-autoscroll-btn').addEventListener('click', requestLoadAll);
    document.getElementById('cos-launch-favs-btn').addEventListener('click', showFavoritesPopover);
    document.getElementById('cos-edit-favs-btn').addEventListener('click', showFavoritesEditor);
    document.getElementById('cos-auto-visit-btn').addEventListener('click', toggleAutoVisit);
    document.getElementById('cos-alerts-btn').addEventListener('click', showAlertsEditor);
  }

  // =============================================
  // UI: PANEL ACTIONS
  // =============================================
  // =============================================
  // FAB POSITIONING (shared roster across sibling C1S userscripts)
  // =============================================
  // Each FAB computes its own left offset from a shared roster so the trio
  // reflows automatically when scripts are installed/uninstalled and ordering
  // is deterministic regardless of mount timing. See spec for the algorithm.
  const FAB_ROSTER = ['cos-sorter-toggle', 'crt-toggle', 'cos-rrl-fab', 'cos-gcw-fab'];
  const MY_FAB_ID = 'cos-sorter-toggle';
  const FAB_SIZE = 52;
  const FAB_GAP = 12;
  const FAB_BOTTOM = 24;
  const FAB_BASE_LEFT = 24;

  function positionMyFab() {
    const myFab = document.getElementById(MY_FAB_ID);
    if (!myFab) return;
    const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
    if (myIdx < 0) return;
    // Stacked at slot 0 until we fan; once fanned, COMPACT — count only the apps
    // actually present before me, so a missing/uninstalled app leaves NO gap. We
    // fan straight to the tight slot and never shuffle left to fill a hole later.
    let slot = 0;
    if (_fanned) {
      for (let i = 0; i < myIdx; i++) {
        const el = document.getElementById(FAB_ROSTER[i]);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        slot++;
      }
    }
    const left = FAB_BASE_LEFT + slot * (FAB_SIZE + FAB_GAP);
    // Snap (no animation) the first placement of a freshly-mounted FAB so it
    // appears at its slot instead of sliding in from the CSS default.
    if (!myFab.style.left) {
      myFab.style.transition = 'none';
      myFab.style.left = left + 'px';
      void myFab.offsetWidth;
      myFab.style.transition = '';
    } else {
      myFab.style.left = left + 'px';
    }
    myFab.style.right = 'auto';
    myFab.style.bottom = FAB_BOTTOM + 'px';
  }

  function fabDebounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  // Stack-then-fan: every app's button mounts at the first-from-left spot (slot 0).
  // Once the Tracker (the last sibling to mount — it waits for window.load + 800ms)
  // is present we know they're all loaded, so each button fans out to the RIGHT to
  // its real slot, staggered by index → they spread one by one. A fallback covers
  // the Tracker not being installed; a re-mount after the fan goes straight to slot.
  let _fanned = false;
  function scheduleFan() {
    if (_fanned) { positionMyFab(); return; }
    const t0 = Date.now();
    const fan = () => {
      if (_fanned) return;
      const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
      setTimeout(() => { if (_fanned) return; _fanned = true; positionMyFab(); }, myIdx * 110); // spread out one by one
    };
    const poll = () => {
      if (_fanned) return;
      if (document.getElementById('crt-toggle')) { fan(); return; }                 // Tracker present → all apps loaded
      const settled = document.readyState === 'complete' && Date.now() - t0 > 1000;  // page loaded, no Tracker → fan anyway
      if (settled || Date.now() - t0 > 8000) { fan(); return; }                      // absolute safety cap
      setTimeout(poll, 80);
    };
    poll();
  }

  // Set up reactive repositioning once. Guarded so init() can be re-entrant
  // without double-installing observers/listeners.
  let _fabPositioningInstalled = false;
  function installFabPositioning() {
    if (_fabPositioningInstalled) return;
    _fabPositioningInstalled = true;
    const repositionDebounced = fabDebounce(positionMyFab, 200);
    positionMyFab();
    setTimeout(positionMyFab, 600);
    setTimeout(positionMyFab, 2000);
    if (document.body) {
      new MutationObserver(repositionDebounced).observe(document.body, { childList: true });
    }
    window.addEventListener('resize', repositionDebounced);
  }

  // Mutually-exclusive panel coordination across our family of C1S userscripts.
  // Called only when this script's panel transitions closed → open.
  // Safe no-op when sibling scripts aren't installed (optional chaining + null guards).
  function closeSiblingPanels() {
    // === COS Gift Card Wallet (Shadow DOM, public API) ===
    try {
      if (window.__cosGCW?.isPanelOpen?.()) window.__cosGCW.closePanel();
    } catch (_) {}

    // === COS Rewards Redemption List (Shadow DOM, public API) ===
    try {
      if (window.__cosRRL?.isPanelOpen?.()) window.__cosRRL.closePanel();
    } catch (_) {}

    // === Capital One Rewards Tracker (public API; DOM fallback) ===
    try {
      if (window.__crtTracker?.isPanelOpen?.()) {
        window.__crtTracker.closePanel();
      } else {
        const trackerPanel = document.getElementById('crt-panel');
        if (trackerPanel?.classList.contains('open')) {
          document.getElementById('crt-close-btn')?.click();
        }
      }
    } catch (_) {}
  }

  // Slide-animation order matters for sibling-script coordination. The panel
  // stays display:none when closed (so getComputedStyle().display === 'none' for
  // siblings checking us), and only swaps to display:flex during the slide.
  // Opening: display:flex → force reflow → add .cos-open → slide in.
  // Closing: remove .cos-open → slide out → after 350ms set display:none.
  function togglePanel() {
    panelVisible = !panelVisible;
    const panel = document.getElementById('cos-sorter-panel');
    if (!panel) return;
    if (panelVisible) {
      // Closed → open transition. Dismiss any sibling panels so only one is visible.
      closeSiblingPanels();
      panelMinimized = false;
      panel.style.display = 'flex';
      void panel.offsetWidth; // force reflow so the transform transitions from translateX(100%)
      panel.classList.add('cos-open');
      document.getElementById('cos-sorter-body').style.display = 'flex';
      renderItems();
      updateStatusBar();
    } else {
      panel.classList.remove('cos-open');
      setTimeout(() => {
        // Re-check panelVisible — user may have re-opened during the transition
        if (!panelVisible) panel.style.display = 'none';
      }, 350);
    }
    savePanelVisible();
  }

  function toggleMinimize() {
    panelMinimized = !panelMinimized;
    const body = document.getElementById('cos-sorter-body');
    if (body) body.style.display = panelMinimized ? 'none' : 'flex';
  }

  // The home page is where the script's feed-interception logic captures offers.
  const HOME_URL = 'https://capitaloneshopping.com/';
  const AUTO_LOAD_FLAG = 'cos-sorter-auto-load';
  const onHomePage = () => location.pathname === '/' || location.pathname === '';

  // Go-home button: navigate home (auto-loading on arrival), or, if already
  // home, start Load All — the user clearly wants to act on home-page data.
  function goToHomePage() {
    if (onHomePage()) {
      if (!autoScrolling && !loadAllTriggered) startAutoScroll();
      return;
    }
    try { sessionStorage.setItem(AUTO_LOAD_FLAG, '1'); } catch (_) {}
    location.href = HOME_URL;
  }

  // Load All action button: on the home page it starts/stops the auto-scroll
  // loader; from any other page it redirects home and auto-loads on arrival.
  function requestLoadAll() {
    if (onHomePage()) { startAutoScroll(); return; }
    try { sessionStorage.setItem(AUTO_LOAD_FLAG, '1'); } catch (_) {}
    location.href = HOME_URL;
  }

  // =============================================
  // DATA EXPORT / IMPORT
  // =============================================
  function showDataMenu() {
    let menu = document.getElementById('cos-data-menu');
    if (menu) { menu.remove(); return; }
    const btn = document.getElementById('cos-data-btn');
    const rect = btn.getBoundingClientRect();
    const panelRect = document.getElementById('cos-sorter-panel').getBoundingClientRect();
    menu = document.createElement('div');
    menu.id = 'cos-data-menu';
    menu.className = currentTheme === 'light' ? 'cos-data-menu cos-data-menu-light' : 'cos-data-menu';
    menu.innerHTML = `
      <button id="cos-export-btn">\u2913 Save as a file</button>
      <button id="cos-import-btn">\u2912 Bring back a file</button>
    `;
    menu.style.top = (rect.bottom - panelRect.top + 4) + 'px';
    menu.style.right = (panelRect.right - rect.right) + 'px';
    document.getElementById('cos-sorter-panel').appendChild(menu);

    document.getElementById('cos-export-btn').addEventListener('click', () => { menu.remove(); exportData(); });
    document.getElementById('cos-import-btn').addEventListener('click', () => { menu.remove(); importData(); });

    // Close on click outside
    const closeHandler = (e) => {
      if (!menu.contains(e.target) && e.target !== btn) { menu.remove(); document.removeEventListener('click', closeHandler, true); }
    };
    setTimeout(() => document.addEventListener('click', closeHandler, true), 0);
  }

  function exportData() {
    const data = {
      _version: 1,
      _exported: new Date().toISOString(),
      favorites: [...favorites],
      manualFavDomains: { ...manualFavDomains },
      alerts: { ...alerts },
      historySeries: { ...historySeries },
      offerHistory: {},
      settings: {
        theme: currentTheme,
        persistFilters,
        favsOnTop,
        singleColumn,
        dollarFirst,
        mergedView,
        sort: currentSort,
        filter: currentFilter,
        uiPrefs: { ...uiPrefs },
        visitTracked,
        acctCheck: isAcctCheckOn()
      }
    };
    // Get offer history from localStorage
    const hist = storeGetJSON('cos-sorter-history', null);
    if (hist) data.offerHistory = hist;

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cos-sorter-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (!data._version) { alert('Invalid backup file.'); return; }
          // Don't import anything yet \u2014 show a preview of what would change and let the
          // user choose Merge (non-destructive) or Replace all (wholesale overwrite).
          showImportPreview(data, computeImportDiff(data));
        } catch(e) { alert('Error reading backup file: ' + e.message); }
      };
      reader.readAsText(file);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }

  // Stable key for one history-series observation (same date+value+type = same point).
  function histPointKey(e) { return e.date + '|' + e.value + '|' + e.type; }

  // Merge two history-series arrays into one chronological, de-duplicated, capped series.
  // Shared by the import preview and the apply so their counts can't drift. Drops entries
  // with a non-numeric value or an unparseable date (guards against hand-edited backups).
  function mergeSeries(curArr, backupArr) {
    const seen = new Set(), out = [];
    for (const e of (curArr || []).concat(backupArr || [])) {
      if (!e || typeof e.value !== 'number' || typeof e.date !== 'string' || isNaN(new Date(e.date).getTime())) continue;
      const k = histPointKey(e);
      if (seen.has(k)) continue;
      seen.add(k); out.push(e);
    }
    out.sort((a, b) => new Date(a.date) - new Date(b.date));
    capSeries(out);
    return out;
  }

  // Count what a MERGE would add, per category, without mutating anything \u2014 drives the
  // preview so the user sees the impact before committing.
  function computeImportDiff(data) {
    const d = {};
    const bf = Array.isArray(data.favorites) ? data.favorites : [];
    d.favNew = bf.filter(n => !favorites.has(n)).length;
    d.favExisting = bf.length - d.favNew;

    const ba = (data.alerts && typeof data.alerts === 'object' && !Array.isArray(data.alerts)) ? data.alerts : {};
    const baKeys = Object.keys(ba);
    d.alertNew = baKeys.filter(k => !alerts[k]).length;
    d.alertExisting = baKeys.length - d.alertNew;

    const bd = (data.manualFavDomains && typeof data.manualFavDomains === 'object') ? data.manualFavDomains : {};
    const bdKeys = Object.keys(bd);
    d.domNew = bdKeys.filter(k => !manualFavDomains[k]).length;
    d.domExisting = bdKeys.length - d.domNew;

    const bh = (data.historySeries && typeof data.historySeries === 'object' && !Array.isArray(data.historySeries)) ? data.historySeries : {};
    let pts = 0, newMerch = 0;
    for (const [m, arr] of Object.entries(bh)) {
      if (!Array.isArray(arr)) continue;
      if (!historySeries[m]) newMerch++;
      // Net points actually retained after merge+cap, so the preview can't overstate.
      // mergeSeries reads its args without mutating, so this stays read-only.
      const before = (historySeries[m] || []).length;
      const after = mergeSeries(historySeries[m], arr).length;
      pts += Math.max(0, after - before);
    }
    d.histPts = pts; d.histNewMerch = newMerch;

    const bo = (data.offerHistory && typeof data.offerHistory === 'object') ? data.offerHistory : {};
    const cur = storeGetJSON('cos-sorter-history', {}) || {};
    d.offNew = Object.keys(bo).filter(k => !cur[k]).length;
    return d;
  }

  // Apply an import. mode 'merge' keeps current data and only adds what's missing
  // (current values win on conflict; history-series timelines are concatenated,
  // de-duplicated, re-sorted, and capped); settings are left untouched. mode 'replace'
  // is the wholesale restore \u2014 every collection and all settings overwritten.
  function applyImport(data, mode) {
    const websites = websitesOnly(data.manualFavDomains);
    if (mode === 'replace') {
      if (data.favorites) { favorites = new Set(data.favorites); saveFavorites(); }
      if (data.manualFavDomains) { manualFavDomains = websites; saveManualFavDomains(); }
      if (data.alerts && typeof data.alerts === 'object' && !Array.isArray(data.alerts)) { alerts = data.alerts; saveAlerts(); }
      if (data.historySeries && typeof data.historySeries === 'object' && !Array.isArray(data.historySeries)) { historySeries = data.historySeries; saveHistorySeries(); }
      if (data.offerHistory) storeSet('cos-sorter-history', data.offerHistory);
      if (data.settings) {
        const s = data.settings;
        if (s.theme) { currentTheme = s.theme; storeSet('cos-sorter-theme', currentTheme); applyTheme(); }
        if (typeof s.persistFilters === 'boolean') { persistFilters = s.persistFilters; savePersistFilters(); }
        if (typeof s.favsOnTop === 'boolean') { favsOnTop = s.favsOnTop; saveFavsOnTop(); }
        if (typeof s.singleColumn === 'boolean') { singleColumn = s.singleColumn; saveSingleColumn(); applyColumnMode(); }
        if (typeof s.dollarFirst === 'boolean') { dollarFirst = s.dollarFirst; saveDollarFirst(); applySectionOrder(); }
        if (typeof s.mergedView === 'boolean') { mergedView = s.mergedView; saveMergedView(); applyMergeView(); }
        if (s.uiPrefs && typeof s.uiPrefs === 'object' && !Array.isArray(s.uiPrefs)) { uiPrefs = sanitizeUiPrefs(s.uiPrefs); saveUiPrefs(); applyUiPrefs(); }
        if (typeof s.visitTracked === 'boolean') { visitTracked = s.visitTracked; saveVisitTracked(); }
        if (typeof s.acctCheck === 'boolean') setAcctCheck(s.acctCheck); // fires ACCT_CHECK_EVENT -> chip re-rendered
        if (s.sort) { currentSort = migrateSortValue(s.sort); const sel = document.getElementById('cos-sort-select'); if (sel) sel.value = currentSort; }
        if (s.filter) { currentFilter = migrateFilterValue(s.filter); const sel = document.getElementById('cos-filter-select'); if (sel) sel.value = currentFilter; }
      }
    } else {
      // favorites: union
      if (Array.isArray(data.favorites)) { data.favorites.forEach(n => favorites.add(n)); saveFavorites(); }
      // saved domains: add missing (keep curated current values)
      for (const [m, dom] of Object.entries(websites)) if (!manualFavDomains[m]) manualFavDomains[m] = dom;
      saveManualFavDomains();
      // alerts: add missing (keep current thresholds)
      if (data.alerts && typeof data.alerts === 'object' && !Array.isArray(data.alerts)) {
        for (const [m, rule] of Object.entries(data.alerts)) if (!alerts[m]) alerts[m] = rule;
        saveAlerts();
      }
      // history series: concat + dedup + chronological sort + cap. This is the point of
      // merge \u2014 combine timelines observed on different devices into one.
      if (data.historySeries && typeof data.historySeries === 'object' && !Array.isArray(data.historySeries)) {
        for (const [m, arr] of Object.entries(data.historySeries)) {
          if (!Array.isArray(arr)) continue;
          historySeries[m] = mergeSeries(historySeries[m], arr);
        }
        saveHistorySeries();
      }
      // offer-history baselines: add missing only (current wins)
      if (data.offerHistory && typeof data.offerHistory === 'object') {
        const cur = storeGetJSON('cos-sorter-history', {}) || {};
        let changed = false;
        for (const [m, v] of Object.entries(data.offerHistory)) if (!cur[m]) { cur[m] = v; changed = true; }
        if (changed) storeSet('cos-sorter-history', cur);
      }
      // settings: intentionally untouched in merge mode
    }

    // previousHistory is frozen at init; re-read it from the (now-updated) store so the
    // imported offer-baselines take effect immediately for change tags / trending AND
    // aren't clobbered by the next snapshotOffers() merging against a stale in-memory copy.
    loadOfferHistory();

    updateFavCount();
    updateAlertCount();
    const persistEl = document.getElementById('cos-persist-toggle');
    if (persistEl) persistEl.classList.toggle('cos-toggle-on', persistFilters);
    const favsTopEl = document.getElementById('cos-favs-top-toggle');
    if (favsTopEl) favsTopEl.classList.toggle('cos-toggle-on', favsOnTop);
    renderItems();
  }

  // Preview overlay: shows the per-category diff and offers Merge / Replace all / Cancel.
  function showImportPreview(data, diff) {
    const existing = document.getElementById('cos-import-modal');
    if (existing) existing.remove();
    const panel = document.getElementById('cos-sorter-panel');
    const modal = document.createElement('div');
    modal.id = 'cos-import-modal';
    modal.className = currentTheme === 'light' ? 'cos-import-modal cos-import-modal-light' : 'cos-import-modal';
    const when = data._exported ? new Date(data._exported).toLocaleString() : 'unknown date';
    const row = (label, main, extra) => `<div class="cos-import-row"><span>${label}</span><span class="cos-import-num">${main}${extra ? ` <span class="cos-import-dim">\u00b7 ${extra}</span>` : ''}</span></div>`;
    modal.innerHTML = `
      <div class="cos-import-head">Bring back a saved file <span class="cos-import-when">${escapeHtml(when)}</span></div>
      <div class="cos-import-rows">
        ${row('Favorites', `+${diff.favNew} new`, diff.favExisting ? `${diff.favExisting} already have` : '')}
        ${row('Alerts', `+${diff.alertNew} new`, diff.alertExisting ? `${diff.alertExisting} already set` : '')}
        ${row('Store websites', `+${diff.domNew} new`, diff.domExisting ? `${diff.domExisting} already set` : '')}
        ${row('Rate history', `+${diff.histPts} points`, diff.histNewMerch ? `${diff.histNewMerch} new brands` : '')}
        ${row('Offers seen before', `+${diff.offNew} new`, '')}
      </div>
      <div class="cos-import-note"><b>Merge</b> keeps what you have and adds what is missing. The rate history keeps the newest ${HISTORY_SERIES_CAP} changes of each store, for % rates and $ rates apart. Your settings stay. <b>Replace all</b> puts each list in the file in place of yours, also the settings. A list that is not in the file stays as it is.</div>
      <div class="cos-import-btns">
        <button id="cos-import-merge" class="cos-import-primary">Merge</button>
        <button id="cos-import-replace">Replace all</button>
        <button id="cos-import-cancel">Cancel</button>
      </div>
    `;
    panel.appendChild(modal);
    modal.querySelector('#cos-import-cancel').addEventListener('click', () => modal.remove());
    modal.querySelector('#cos-import-merge').addEventListener('click', () => {
      applyImport(data, 'merge');
      modal.remove();
      showToast('Backup merged into your data');
    });
    modal.querySelector('#cos-import-replace').addEventListener('click', () => {
      if (!confirm('Replace ALL current data \u2014 favorites, alerts, history, and settings \u2014 with this backup? This cannot be undone.')) return;
      applyImport(data, 'replace');
      modal.remove();
      showToast('Data replaced from backup');
    });
  }

  function toggleTheme() {
    currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme();
    renderItems();
    storeSet('cos-sorter-theme', currentTheme);
  }

  function applyTheme() {
    const panel = document.getElementById('cos-sorter-panel');
    const toggle = document.getElementById('cos-sorter-toggle');
    if (!panel) return;
    panel.classList.toggle('cos-light', currentTheme === 'light');
    if (toggle) toggle.classList.toggle('cos-light', currentTheme === 'light');
    const tip = document.getElementById('cos-tooltip');
    if (tip) tip.className = currentTheme === 'light' ? 'cos-tooltip cos-tooltip-light' : 'cos-tooltip';
    const sun = document.getElementById('cos-theme-icon-sun');
    const moon = document.getElementById('cos-theme-icon-moon');
    if (sun && moon) { sun.style.display = currentTheme === 'dark' ? 'block' : 'none'; moon.style.display = currentTheme === 'light' ? 'block' : 'none'; }
  }

  function toggleColumnMode() {
    singleColumn = !singleColumn;
    saveSingleColumn();
    applyColumnMode();
    renderItems(); // merged-vs-split content depends on being in single-column
  }

  // Sets the single-column layout class + cols button state, then re-syncs merged
  // state (merged view is only valid in single-column). Does not render itself;
  // callers render when content needs rebuilding.
  function applyColumnMode() {
    const panel = document.getElementById('cos-sorter-panel');
    if (!panel) return;
    panel.classList.toggle('cos-single-col', singleColumn);
    const iconOne = document.getElementById('cos-cols-icon-one');
    const iconTwo = document.getElementById('cos-cols-icon-two');
    if (iconOne && iconTwo) {
      iconOne.style.display = singleColumn ? 'block' : 'none';
      iconTwo.style.display = singleColumn ? 'none' : 'block';
    }
    const btn = document.getElementById('cos-cols-btn');
    if (btn) btn.title = singleColumn ? 'Switch to two columns' : 'Switch to single column';
    applyMergeView();
  }

  function toggleSectionOrder() {
    dollarFirst = !dollarFirst;
    saveDollarFirst();
    applySectionOrder();
  }

  // Pure layout switch (single-column split only) — CSS `order` flips which section
  // stacks on top. Only the panel class + button title change.
  function applySectionOrder() {
    const panel = document.getElementById('cos-sorter-panel');
    if (!panel) return;
    panel.classList.toggle('cos-dollar-first', dollarFirst);
    const btn = document.getElementById('cos-swap-btn');
    if (btn) btn.title = dollarFirst ? 'Show the % offers above the $ offers' : 'Show the $ offers above the % offers';
  }

  function toggleMergeView() {
    mergedView = !mergedView;
    saveMergedView();
    applyMergeView();
    renderItems(); // merged collapses the two sections into one list — content changes
  }

  // Syncs the merged-view class + merge button state + section label. Merged only
  // takes effect in single-column (the class guards rendering). No render here.
  function applyMergeView() {
    const panel = document.getElementById('cos-sorter-panel');
    if (!panel) return;
    panel.classList.toggle('cos-merged', singleColumn && mergedView);
    const iconSplit = document.getElementById('cos-merge-icon-split');
    const iconMerged = document.getElementById('cos-merge-icon-merged');
    if (iconSplit && iconMerged) {
      iconSplit.style.display = mergedView ? 'none' : 'block';
      iconMerged.style.display = mergedView ? 'block' : 'none';
    }
    const btn = document.getElementById('cos-merge-btn');
    if (btn) btn.title = mergedView ? 'Split into % and $' : 'Combine % and $ into one list';
    const lbl = document.getElementById('cos-col-label-pct');
    if (lbl) lbl.textContent = (singleColumn && mergedView) ? 'All Offers' : '% Back';
  }

  function updateStatusBar() {
    const el = document.getElementById('cos-item-count');
    if (el) el.textContent = loadAllTriggered ? `${allItems.length} offers loaded` : 'Press Load All to start';
  }

  // Use limits from an offer's cash-back terms (exclusionsText), plus two the
  // site states elsewhere: "New Customer Offers" tiles, and the Home Page
  // Reactivation Bonus (ONE per account in total, across all brands). The
  // headline is not read — its "first order" is usually the store's coupon.
  // Same rules as the Multi-Account Collector's offerRules().
  const RULE_TAGS = {
    'new-customer': ['New customers only', 'The offer terms say the cash back is only for new customers of this store. The store decides who counts as new.'],
    'new-customer-listed': ['New-customer offer', 'Capital One Shopping lists this under "New Customer Offers", but the terms do not say new customers only. The store may or may not check.'],
    'one-per-customer': ['1 per customer', 'The offer terms limit this to one use per customer (or per user or household).'],
    'one-order-per-day': ['1 order a day', 'The offer terms say only one order per day earns this cash back.'],
    'single-purchase': ['One purchase', 'The offer terms say the spend must happen in a single purchase.'],
    'one-bonus-total': ['1 per account', 'Each account can get only one Home Page Reactivation Bonus, across all stores. Pick the best one. This comes from the name of the bonus, not from the offer terms.'],
    'one-per-bonus-type': ['1 of each kind', 'Each account can get one Activation Bonus of each kind. This comes from the name of the bonus, not from the offer terms.'],
  };
  function offerRules(it) {
    // Terms text, with all whitespace (line breaks, non-breaking spaces) folded
    // to single spaces. Bonus items keep their terms under stats.
    const t = String(it.exclusionsText || (it.stats && it.stats.exclusionsText) || '').replace(/\s+/g, ' ');
    const out = [];
    // 'new-customer' only for wording that EXCLUDES everyone else ("only
    // eligible for new customers", "new users only", "first paid subscription").
    // A mere mention ("new customers earn 20%, existing earn 5%", "excludes new
    // customer promotions") is not a restriction. When only C1S's "New Customer
    // Offers" section says so → 'new-customer-listed', a weaker signal.
    if (/\bonly (eligible|available|valid) (for|to) new\b|\bnew (customers?|users?|subscribers?|app users?|members?)(,)? only\b|\bfirst (paid )?subscription\b|\bfirst[- ]time (customers?|buyers?|users?) only\b/i.test(t)) out.push('new-customer');
    else if (it.filterLabel === 'New Customer Offers') out.push('new-customer-listed');
    // From the terms only. "Limit one order per day" is its own rule below.
    if (/\blimit(ed)? (to )?one\b(?! order per day)|\bone per (customer|user|person|household|account|member)\b|\b1 per (customer|user|person|household|account)\b/i.test(t)) out.push('one-per-customer');
    if (/\b(one|1) order per day\b/i.test(t)) out.push('one-order-per-day');
    if (/\bsingle (transaction|purchase|order)\b/i.test(t)) out.push('single-purchase');
    // C1S's own bonus rules (from the bonus labels, NOT the offer terms):
    // Home Page Reactivation Bonus = one per account in total, all brands;
    // other Activation Bonuses = one of each bonus type per account.
    if (it._isReactivation || it.filterLabel === 'Reactivation Bonus') out.push('one-bonus-total');
    else if (it._isHomePageBonus) out.push('one-per-bonus-type');
    return out;
  }
  function ruleTagsHtml(item) {
    const codes = offerRules(item);
    if (!codes.length) return '';
    return '<div class="cos-rule-tags">' + codes.map(c => '<span class="cos-rule-tag" title="' + escapeHtml(RULE_TAGS[c][1]) + '">' + escapeHtml(RULE_TAGS[c][0]) + '</span>').join('') + '</div>';
  }

  // Account status from C1S's own redeem page data: userUnderReview and
  // bankLinkingRequired. Read with ONE background request (the router's
  // fetcher, the same data the site loads for that page), only when the saved
  // answer is over 6 hours old, and never more than once per page load (a
  // window flag shared with the Tracker — see ACCT_ASKED_FLAG). Shown as a
  // small chip next to the offer count.
  // The key is shared with the Rewards Tracker and the Redemption List (same
  // site, same localStorage), so whichever app saw the redeem data last fills
  // it in for the others. The old Sorter-only key is still read once.
  const ACCT_FLAGS_KEY = 'cos-account-flags';
  const ACCT_FLAGS_OLD_KEY = 'cos-sorter-account-flags';
  const ACCT_FLAGS_MAX_AGE = 6 * 3600 * 1000;
  const ACCT_FLAGS_TRY_KEY = 'cos-account-flags-try';
  const ACCT_FLAGS_RETRY = 30 * 60 * 1000;
  // Settings → "Account review status check". SHARED with the Rewards Tracker
  // (same site, same localStorage): it runs the same request, so one switch
  // must silence both. Absent = on; the literal text 'off' = off (raw text,
  // not JSON, so both scripts read it the same way). Why anyone turns it off:
  // on some accounts that request makes C1S send a "Magic Link" sign-in
  // email, and 20+ profiles on an always-on PC turn that into a flood.
  const ACCT_CHECK_KEY = 'cos-account-flags-check';
  // Fired on window by whichever script flips the switch (both run with
  // @grant none, so they share the page window); each script's listener
  // re-runs its own check, so the chip never lingers after "off" and comes
  // back after "on" without a reload. Other tabs hear it via 'storage'.
  const ACCT_CHECK_EVENT = 'cos-account-check-changed';
  function isAcctCheckOn() { return storeGetString(ACCT_CHECK_KEY, '') !== 'off'; }
  function setAcctCheck(on) {
    storeSet(ACCT_CHECK_KEY, on ? undefined : 'off');
    try { window.dispatchEvent(new Event(ACCT_CHECK_EVENT)); } catch (_) {}
  }
  function hideAccountFlags() {
    const el = document.getElementById('cos-acct-flag');
    if (el) { el.style.display = 'none'; el.textContent = ''; el.title = ''; }
  }
  // One network check per page load, across BOTH scripts (a window flag; both
  // run with @grant none and share the page window). A tab left open for days
  // must not keep asking: on a gated account every ask can mean another Magic
  // Link email. Set only when a request is actually sent, so a call that bailed
  // early (router not ready, lock taken) leaves the one ask for later.
  const ACCT_ASKED_FLAG = '__cosAcctAskedThisLoad';
  function acctAskedThisLoad() { return window[ACCT_ASKED_FLAG] === true; }
  function markAcctAsked() { try { window[ACCT_ASKED_FLAG] = true; } catch (_) {} }
  function readAccountFlags() {
    for (const k of [ACCT_FLAGS_KEY, ACCT_FLAGS_OLD_KEY]) {
      try { const f = JSON.parse(localStorage.getItem(k) || 'null'); if (f && typeof f.at === 'number') return f; } catch (_) {}
    }
    return null;
  }
  function renderAccountFlags(f) {
    const el = document.getElementById('cos-acct-flag');
    if (!el) return;
    if (!isAcctCheckOn()) { hideAccountFlags(); return; } // switched off while a request was in flight: stay hidden
    el.style.display = '';
    if (!f || typeof f.at !== 'number') {
      el.className = 'cos-acct-unknown';
      el.textContent = 'Account not checked yet';
      el.title = 'Capital One Shopping can put an account under review. The Sorter looks that up when you open a page, at most every 6 hours. You can switch this off in the settings.';
      return;
    }
    const when = new Date(f.at).toLocaleString();
    const old = Date.now() - f.at > 4 * ACCT_FLAGS_MAX_AGE;
    el.className = f.underReview ? 'cos-acct-bad' : f.bankLinkingRequired ? 'cos-acct-warn' : 'cos-acct-ok';
    // "Not under review" is all the flag says. It does not mean the account
    // has no other limits or holds.
    el.textContent = (f.underReview ? 'Account under review' : f.bankLinkingRequired ? 'Bank link needed' : 'Not under review') + (old ? ' (old check)' : '');
    el.title = 'Capital One Shopping says this about your account, checked ' + when + '. Under review: ' + (f.underReview ? 'yes' : 'no')
      + '. Bank link required to redeem: ' + (f.bankLinkingRequired ? 'yes' : 'no') + '.'
      + (f.underReview ? ' It may hold your rewards until the review ends.' : '');
  }
  async function checkAccountFlags(force) {
    if (!isAcctCheckOn()) { hideAccountFlags(); return; }
    const cached = readAccountFlags();
    renderAccountFlags(cached);
    if (!force && cached && Date.now() - cached.at < ACCT_FLAGS_MAX_AGE) return;
    // One check at a time across every tab and app on this site: a browser
    // lock (shared with the Tracker), held until the request finishes. A tab
    // that finds it taken just skips — the other one is already asking.
    if (navigator.locks && navigator.locks.request) {
      await navigator.locks.request('cos-account-flags-check', { ifAvailable: true }, (lock) => (lock ? fetchAccountFlags(force) : null));
    } else {
      await fetchAccountFlags(force);
    }
  }
  async function fetchAccountFlags(force) {
    if (!isAcctCheckOn()) return; // switched off (maybe in another tab) while we waited for the lock
    // Re-check inside the lock: another tab may have just refreshed it.
    const cached = readAccountFlags();
    if (!force && cached && Date.now() - cached.at < ACCT_FLAGS_MAX_AGE) { renderAccountFlags(cached); return; }
    // Every ATTEMPT is stamped before the request (shared by all tabs), so a
    // failing check retries at most every 30 min instead of on every page load.
    let lastTry = 0;
    try { lastTry = Number(localStorage.getItem(ACCT_FLAGS_TRY_KEY)) || 0; } catch (_) {}
    if (!force && Date.now() - lastTry < ACCT_FLAGS_RETRY) return;
    if (!force && acctAskedThisLoad()) return; // already asked once since this page loaded (either script)
    const dr = window.__reactRouterDataRouter;
    if (!dr || !dr.fetch || !dr.subscribe) return;
    markAcctAsked();
    try { localStorage.setItem(ACCT_FLAGS_TRY_KEY, String(Date.now())); } catch (_) {}
    const key = 'cos-sorter-acct-' + Date.now();
    let data = null, unsub = null;
    try {
      unsub = dr.subscribe(st => { const f = st.fetchers && st.fetchers.get(key); if (f && f.data) data = f.data; });
      dr.fetch(key, 'routes/__app/my-rewards.redeem', '/my-rewards/redeem');
      const until = Date.now() + 15000;
      while (!data && Date.now() < until) await new Promise(r => setTimeout(r, 300));
    } catch (_) {
    } finally {
      try { if (unsub) unsub(); } catch (_) {}
      try { dr.deleteFetcher(key); } catch (_) {}
    }
    if (!data || typeof data.userUnderReview !== 'boolean') return; // unknown — keep the old answer
    const f = { at: Date.now(), underReview: data.userUnderReview, bankLinkingRequired: data.bankLinkingRequired === true };
    try { localStorage.setItem(ACCT_FLAGS_KEY, JSON.stringify(f)); } catch (_) {}
    renderAccountFlags(f);
  }

  // Load All progress. Background loading doesn't scroll the page, so nothing
  // visibly moves on the site — show it here instead: a moving bar with a live
  // count in the panel, and a pulsing ring + count badge on the floating button.
  let loadPhase = null, loadPages = 0, loadLastCount = 0, loadShownCount = 0, loadDoneTimer = null, loadBumpTimer = null;
  const LOAD_SUB = {
    starting: 'Asking the site for the next page of offers…',
    background: 'One page at a time with short pauses, like normal browsing.',
    events: 'Reading the event pages, for stores that are not in the normal list.',
    scroll: 'Scrolling the page to load more offers.',
  };
  let loadFailure = '';
  // True once this run fell back to scrolling. Then "done" only means the
  // count stopped growing — the site never said it was the last page.
  let loadViaScroll = false;
  function setLoadPhase(phase, failure) {
    clearTimeout(loadDoneTimer);
    loadFailure = failure || '';
    if (phase === 'starting') loadViaScroll = false;
    if (phase === 'scroll') loadViaScroll = true;
    const box = document.getElementById('cos-load-progress');
    const fab = document.getElementById('cos-sorter-toggle');
    if (!phase) {
      loadPhase = null;
      if (fab) fab.classList.remove('cos-loading');
      if (box) box.style.display = 'none';
      return;
    }
    if (!loadPhase || loadPhase === 'done' || loadPhase === 'error') { loadPages = 0; loadLastCount = loadShownCount = allItems.length; }
    loadPhase = phase;
    if (fab) fab.classList.toggle('cos-loading', phase !== 'done' && phase !== 'error');
    if (box) { box.style.display = ''; box.classList.toggle('cos-lp-done', phase === 'done'); box.classList.toggle('cos-lp-error', phase === 'error'); }
    updateLoadProgress();
    // Leave the finished state up briefly so the result is seen, then tidy away.
    if (phase === 'done' || phase === 'error') loadDoneTimer = setTimeout(() => setLoadPhase(null), phase === 'done' ? 4000 : 10000);
  }
  function updateLoadProgress(pages) {
    if (!loadPhase) return;
    if (typeof pages === 'number') loadPages = pages;
    const text = document.getElementById('cos-lp-text');
    const count = document.getElementById('cos-lp-count');
    const sub = document.getElementById('cos-lp-sub');
    if (!text || !count || !sub) return;
    text.textContent = loadPhase === 'done' ? (loadViaScroll ? 'Offers loaded (by scrolling)' : 'All offers loaded')
      : loadPhase === 'error' ? 'Loading stopped early'
      : loadPhase === 'background' && loadPages ? `Loading offers… page ${loadPages + 1}`
      : 'Loading offers…';
    count.textContent = `${allItems.length} offers`;
    const added = allItems.length - loadLastCount;
    sub.textContent = loadPhase === 'done'
      ? (added > 0 ? `+${added} new offers this run.` : 'Nothing more to fetch.')
      : loadPhase === 'error' ? `Reason: ${loadFailure}. Press Load All to try again.`
      : (added > 0 ? `+${added} new so far. ` : '') + LOAD_SUB[loadPhase];
    if (allItems.length !== loadShownCount && loadPhase !== 'done' && loadPhase !== 'error') {
      loadShownCount = allItems.length;
      count.classList.add('cos-lp-bump');
      clearTimeout(loadBumpTimer);
      loadBumpTimer = setTimeout(() => count.classList.remove('cos-lp-bump'), 220);
    }
  }

  function updateFavCount() {
    const el = document.getElementById('cos-fav-count');
    if (el) el.textContent = `(${favorites.size})`;
  }

  // =============================================
  // ALERTS — per-brand rate thresholds
  // =============================================
  // alerts is { merchantName: { type, threshold } }. An alert is "met" when the
  // brand has a currently-loaded offer of the matching type at or above threshold.
  // Evaluation only runs when offers are present (i.e. on the home page) — a
  // userscript can't poll C1S in the background, and offers are per-account anyway.
  function alertKey(merchant, rule) { return merchant + '|' + rule.type + '|' + rule.threshold; }

  function formatThreshold(rule) {
    return rule.type === 'dollar' ? '$' + rule.threshold : rule.threshold + '%';
  }

  // Best loaded offer for a merchant of a given cashback type, or null.
  function bestOfferFor(merchant, type) {
    let best = null;
    for (const it of allItems) {
      // Spend-threshold promos can't satisfy a flat-rate alert — "spend $150,
      // get $50" is not "now $50".
      if (isPromo(it)) continue;
      if (it.merchantName !== merchant || it.cashbackType !== type) continue;
      if (!best || it.cashbackValue > best.cashbackValue) best = it;
    }
    return best;
  }

  function getMetAlerts() {
    const met = [];
    for (const merchant of Object.keys(alerts)) {
      const rule = alerts[merchant];
      if (!rule || typeof rule.threshold !== 'number') continue;
      const best = bestOfferFor(merchant, rule.type);
      if (best && best.cashbackValue >= rule.threshold) met.push({ merchant, rule, item: best });
    }
    return met;
  }

  // Re-evaluate against current offers, refresh the banner, and (when opts.toast)
  // toast each newly-met alert once per session.
  function evaluateAlerts(opts) {
    const met = getMetAlerts();
    if (opts && opts.toast) {
      // Collect only newly-met alerts (not yet toasted this session) and batch them
      // into a single toast — the toast element is shared, so separate calls would
      // overwrite each other.
      const fresh = [];
      for (const m of met) {
        const key = alertKey(m.merchant, m.rule);
        if (!alertedThisSession.has(key)) { alertedThisSession.add(key); fresh.push(m); }
      }
      if (fresh.length === 1) {
        showToast(`Alert: ${fresh[0].merchant} hit ${fresh[0].item.cashbackRaw} (target ${formatThreshold(fresh[0].rule)})`);
      } else if (fresh.length > 1) {
        showToast(`${fresh.length} alerts reached: ${fresh.map(m => m.merchant).join(', ')}`);
      }
    }
    updateAlertsBanner(met);
    return met;
  }

  function updateAlertCount() {
    const el = document.getElementById('cos-alert-count');
    if (el) el.textContent = `(${Object.keys(alerts).length})`;
  }

  // Pinned strip above the results listing every alert currently met. Clicking a
  // chip opens that merchant's offer so you can go claim it.
  function updateAlertsBanner(met) {
    const banner = document.getElementById('cos-alerts-banner');
    if (!banner) return;
    if (!met) met = getMetAlerts();
    if (met.length === 0) { banner.style.display = 'none'; banner.innerHTML = ''; return; }
    const chips = met.map(m => {
      const label = `${escapeHtml(m.merchant)} ${escapeHtml(m.item.cashbackRaw)}`;
      const title = escapeHtml(`You asked for ${formatThreshold(m.rule)} or more · now ${m.item.cashbackRaw}`);
      return m.item.href
        ? `<a class="cos-alert-chip" href="${escapeHtml(fixHref(m.item.href))}" target="_blank" title="${title}">${label}</a>`
        : `<span class="cos-alert-chip" title="${title}">${label}</span>`;
    }).join('');
    banner.innerHTML = `<div class="cos-alerts-banner-head">${BELL_SVG} ${met.length} alert${met.length === 1 ? '' : 's'} reached</div><div class="cos-alerts-chips">${chips}</div>`;
    banner.style.display = 'block';
  }

  // Row bell — quick set/edit/remove for one brand via a single prompt.
  function alertBtnHtml(merchant, type) {
    const t = type === 'dollar' ? 'dollar' : 'percentage';
    const has = !!alerts[merchant];
    const title = has ? `You get a notice at ${formatThreshold(alerts[merchant])} or more. Click to change it` : 'Tell me when this store reaches a rate I choose';
    return `<button class="cos-alert-btn ${has ? 'cos-alert-active' : ''}" data-merchant="${escapeHtml(merchant)}" data-type="${t}" title="${escapeHtml(title)}">${BELL_SVG}</button>`;
  }

  function promptAlert(merchant, type) {
    const existing = alerts[merchant];
    const unit = type === 'dollar' ? '$' : '%';
    const cur = prompt(`Tell me when ${merchant} reaches this rate or more, in ${unit}.\nLeave it empty to remove the alert:`, existing ? String(existing.threshold) : '');
    if (cur === null) return; // cancelled
    const trimmed = cur.trim();
    if (trimmed === '') {
      if (existing) { delete alerts[merchant]; saveAlerts(); showToast(`Removed alert for ${merchant}`); }
    } else {
      const num = parseFloat(trimmed.replace(/[$,%\s]/g, ''));
      if (isNaN(num) || num <= 0) { alert('Enter a number above 0.'); return; }
      alerts[merchant] = { type: type === 'dollar' ? 'dollar' : 'percentage', threshold: num };
      saveAlerts();
      showToast(`Alert set: ${merchant} ≥ ${formatThreshold(alerts[merchant])}`);
    }
    updateAlertCount();
    evaluateAlerts({ toast: false });
    renderItems(); // refresh bell active states
  }

  // Full alerts manager overlay — add brands not in the current feed, edit, remove.
  function showAlertsEditor() {
    const existing = document.getElementById('cos-alerts-editor');
    if (existing) { existing.remove(); return; }
    const panel = document.getElementById('cos-sorter-panel');
    const editor = document.createElement('div');
    editor.id = 'cos-alerts-editor';
    editor.className = currentTheme === 'light' ? 'cos-cat-editor cos-cat-editor-light' : 'cos-cat-editor';

    function renderList() {
      const names = Object.keys(alerts).sort((a, b) => a.localeCompare(b));
      editor.innerHTML = `
        <div class="cos-cat-editor-header"><span>Rate alerts (${names.length})</span><button id="cos-alerts-editor-close" title="Close">✕</button></div>
        <div class="cos-cat-editor-body">
          <div class="cos-alerts-hint">Choose a store and a rate. When an offer reaches it, a line shows above the list. This is checked each time the offers load.</div>
          <div class="cos-cat-editor-list">${names.map(name => {
            const rule = alerts[name];
            const best = bestOfferFor(name, rule.type);
            const met = best && best.cashbackValue >= rule.threshold;
            const status = best ? `now ${escapeHtml(best.cashbackRaw)}` : 'no current offer';
            return `<div class="cos-cat-editor-row">
              <span class="cos-cat-editor-name">${escapeHtml(name)}</span>
              <span class="cos-alert-rule ${met ? 'cos-alert-met' : ''}">≥ ${escapeHtml(formatThreshold(rule))} · ${status}</span>
              <button class="cos-cat-editor-del cos-alert-del" data-name="${escapeHtml(name)}" title="Remove">✕</button>
            </div>`;
          }).join('') || '<div style="text-align:center;color:#847e72;padding:20px;font-size:11px">No alerts yet. Add one below, or click the bell on any offer.</div>'}
          </div>
          <div class="cos-fav-add-form">
            <div class="cos-fav-add-row">
              <input id="cos-alert-add-name" placeholder="Store name..." />
              <select id="cos-alert-add-type" class="cos-alert-type-select"><option value="percentage">% back</option><option value="dollar">$ back</option></select>
              <input id="cos-alert-add-threshold" class="cos-alert-thresh-input" type="number" min="0" step="0.1" placeholder="min" />
            </div>
            <button id="cos-alert-add-btn">+ Add Alert</button>
          </div>
        </div>
      `;
      editor.querySelector('#cos-alerts-editor-close').addEventListener('click', () => editor.remove());
      editor.querySelectorAll('.cos-alert-del').forEach(b => {
        b.addEventListener('click', () => {
          delete alerts[b.dataset.name];
          saveAlerts(); updateAlertCount(); renderList();
          evaluateAlerts({ toast: false }); renderItems();
        });
      });
      editor.querySelector('#cos-alert-add-btn').addEventListener('click', () => {
        const name = editor.querySelector('#cos-alert-add-name').value.trim();
        const type = editor.querySelector('#cos-alert-add-type').value === 'dollar' ? 'dollar' : 'percentage';
        const num = parseFloat(editor.querySelector('#cos-alert-add-threshold').value);
        if (!name) { alert('Enter the name of a store.'); return; }
        if (isNaN(num) || num <= 0) { alert('Enter a number above 0.'); return; }
        alerts[name] = { type, threshold: num };
        saveAlerts(); updateAlertCount(); renderList();
        evaluateAlerts({ toast: true }); renderItems();
      });
    }

    renderList();
    panel.appendChild(editor);
  }

  // =============================================
  // SETTINGS (gear button): list extras on/off + behavior switches
  // =============================================
  function showSettingsEditor() {
    const existing = document.getElementById('cos-settings-editor');
    if (existing) { existing.remove(); return; }
    // One overlay at a time — the Alerts and Favorites editors use the same slot.
    for (const id of ['cos-alerts-editor', 'cos-fav-editor']) { const o = document.getElementById(id); if (o) o.remove(); }
    const panel = document.getElementById('cos-sorter-panel');
    const editor = document.createElement('div');
    editor.id = 'cos-settings-editor';
    editor.className = currentTheme === 'light' ? 'cos-cat-editor cos-cat-editor-light' : 'cos-cat-editor';

    const rowHtml = (id, label, desc, on) => `<div class="cos-cat-editor-row cos-settings-row" data-setting="${escapeHtml(id)}">
      <div class="cos-settings-text"><span class="cos-cat-editor-name">${escapeHtml(label)}</span><span class="cos-settings-desc">${escapeHtml(desc)}</span></div>
      <div class="cos-toggle ${on ? 'cos-toggle-on' : ''}"><div class="cos-toggle-knob"></div></div>
    </div>`;

    function render() {
      editor.innerHTML = `
        <div class="cos-cat-editor-header"><span>Settings</span><button id="cos-settings-close" title="Close">✕</button></div>
        <div class="cos-cat-editor-body">
          <div class="cos-settings-section">
            <div class="cos-settings-title"><span>Show in the list</span><span class="cos-settings-links"><button id="cos-settings-hide-all">Hide all</button><button id="cos-settings-show-all">Show all</button></span></div>
            <div class="cos-alerts-hint">Turn off anything you don't need for a cleaner list. Changes apply right away and are remembered in this browser profile.</div>
            <div class="cos-cat-editor-list">${UI_PREF_FIELDS.map(([k, label, desc]) => rowHtml('ui:' + k, label, desc, showPref(k))).join('')}</div>
          </div>
          <div class="cos-settings-section">
            <div class="cos-settings-title"><span>Behavior</span></div>
            <div class="cos-cat-editor-list">
              ${rowHtml('acct', 'Account review status check', 'Asks Capital One Shopping if this account is under review, at most every 6 hours. The answer shows next to the number of offers. On some accounts Capital One Shopping then sends a "Magic Link" sign-in email. Switch this off if you get too many of those. The same switch also stops the Rewards Tracker\'s check in this profile.', isAcctCheckOn())}
              ${rowHtml('tracked', 'Visit stores through their offer link', 'On: Visit favorites and Auto-Visit open a store through its offer, like the → arrow does. Capital One Shopping then counts the visit also without its browser extension, and the days of that offer start to run. Off: they open the plain website, which counts only with the extension. A store without a loaded offer always opens plainly.', visitTracked)}
            </div>
          </div>
        </div>`;
      editor.querySelector('#cos-settings-close').addEventListener('click', () => editor.remove());
      editor.querySelector('#cos-settings-hide-all').addEventListener('click', () => {
        for (const [k] of UI_PREF_FIELDS) uiPrefs[k] = false;
        saveUiPrefs(); applyUiPrefs(); renderItems(); render();
      });
      editor.querySelector('#cos-settings-show-all').addEventListener('click', () => {
        uiPrefs = {};
        saveUiPrefs(); applyUiPrefs(); renderItems(); render();
      });
      editor.querySelectorAll('.cos-settings-row').forEach(row => {
        row.addEventListener('click', () => {
          const id = row.dataset.setting;
          const sw = row.querySelector('.cos-toggle');
          const on = !sw.classList.contains('cos-toggle-on');
          sw.classList.toggle('cos-toggle-on', on);
          if (id.startsWith('ui:')) {
            const k = id.slice(3);
            if (on) delete uiPrefs[k]; else uiPrefs[k] = false;
            saveUiPrefs(); applyUiPrefs();
            if (k === 'history') renderItems(); // expandability is decided at render time
          } else if (id === 'acct') {
            setAcctCheck(on); // fires ACCT_CHECK_EVENT: this script and the Tracker each re-run their check
          } else if (id === 'tracked') {
            visitTracked = on; saveVisitTracked();
          }
        });
      });
    }

    render();
    panel.appendChild(editor);
  }

  // =============================================
  // TRENDING — favorites that jumped or are new since the last snapshot
  // =============================================
  // Defaults: 5 percentage points for % offers, $10 for $ offers. Past these,
  // a favorite's current rate is "meaningfully" better than last time we saw it,
  // worth surfacing. NEW only fires when there's a baseline (>= 10 prior entries)
  // to avoid first-run noise where everything looks "new".
  const TREND_JUMP_PCT = 5;
  const TREND_JUMP_DOLLAR = 10;

  function getTrendingFavorites() {
    const out = [];
    const haveBaseline = Object.keys(previousHistory).length >= 10;
    for (const merchant of favorites) {
      // Best current offer for this favorite (skip Home Page Bonuses — they're transient promos)
      let best = null;
      for (const it of allItems) {
        if (it.merchantName !== merchant || isPromo(it)) continue;
        if (!best || it.cashbackValue > best.cashbackValue) best = it;
      }
      if (!best || !best.cashbackRaw) continue; // not currently loaded, or no parseable rate
      const prev = previousHistory[merchant];
      if (!prev) {
        if (haveBaseline) out.push({ merchant, kind: 'new', item: best });
        continue;
      }
      if (prev.cashbackType !== best.cashbackType) continue; // type changed — TYPE CHG tag handles this
      const delta = best.cashbackValue - prev.cashbackValue;
      const thresh = best.cashbackType === 'dollar' ? TREND_JUMP_DOLLAR : TREND_JUMP_PCT;
      if (delta >= thresh) out.push({ merchant, kind: 'jump', item: best, prev, delta });
    }
    // Biggest jumps first; NEW entries sort to top (no comparable delta, treat as highest).
    out.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'new' ? -1 : 1;
      return (b.delta || 0) - (a.delta || 0);
    });
    return out;
  }

  function formatTrendDelta(delta, type) {
    if (type === 'dollar') return '+$' + (Math.round(delta * 100) / 100);
    return '+' + (Math.round(delta * 10) / 10) + '%';
  }

  function updateTrendingBanner(items) {
    const banner = document.getElementById('cos-trending-banner');
    if (!banner) return;
    if (!items) items = getTrendingFavorites();
    if (items.length === 0) { banner.style.display = 'none'; banner.innerHTML = ''; return; }
    const chips = items.map(t => {
      const tag = t.kind === 'new' ? 'NEW' : formatTrendDelta(t.delta, t.item.cashbackType);
      const label = `${escapeHtml(t.merchant)} ${escapeHtml(t.item.cashbackRaw)}`;
      const title = t.kind === 'new'
        ? escapeHtml(`New since you loaded the offers before · now ${t.item.cashbackRaw}`)
        : escapeHtml(`Was ${t.prev.cashbackRaw} on ${new Date(t.prev.date).toLocaleDateString()} · now ${t.item.cashbackRaw}`);
      const inner = `<span class="cos-trend-tag">${escapeHtml(tag)}</span>${label}`;
      return t.item.href
        ? `<a class="cos-trend-chip cos-trend-${t.kind}" href="${escapeHtml(fixHref(t.item.href))}" target="_blank" title="${title}">${inner}</a>`
        : `<span class="cos-trend-chip cos-trend-${t.kind}" title="${title}">${inner}</span>`;
    }).join('');
    banner.innerHTML = `<div class="cos-trending-banner-head">${TRENDING_UP_SVG} Favorites that went up or are new</div><div class="cos-alerts-chips">${chips}</div>`;
    banner.style.display = 'block';
  }

  // =============================================
  // SORTING & FILTERING
  // =============================================
  // Returns items after search + filter. Sort is applied per-column in renderItems()
  // since each column has its own value-type to sort by.
  function getFilteredItems() {
    // Until the user explicitly presses Load All, render nothing — even though
    // allItems is populated internally for favorite-starring and auto-visit lookups.
    // This keeps the "Press Load All to start" gate consistent with user expectation.
    if (!loadAllTriggered) return [];
    let items = allItems.concat(waitingItems());
    if (searchQuery) items = items.filter(i => i.merchantName.toLowerCase().includes(searchQuery) || i.primaryText.toLowerCase().includes(searchQuery));
    switch (currentFilter) {
      case 'favorites': items = items.filter(i => favorites.has(i.merchantName) && !i._isHomePageBonus && !i._isReactivation); break; // transient promos aren't the favorited offer
      case 'expiring': items = items.filter(i => { const e = !isUpcoming(i) && getExpiryInfo(i.end); return e && e.urgency !== 'normal'; }); break; // expiring within ~7 days (getExpiryInfo is null for expired/no-end)
      case '5plus':  items = items.filter(i => i.cashbackType === 'percentage' && i.cashbackValue >= 5); break;
      case '25plus': items = items.filter(i => i.cashbackType === 'percentage' && i.cashbackValue >= 25); break;
      case '50plus': items = items.filter(i => i.cashbackType === 'percentage' && i.cashbackValue >= 50); break;
      case '75plus': items = items.filter(i => i.cashbackType === 'percentage' && i.cashbackValue >= 75); break;
      case 'bonus':  items = items.filter(i => i._isBonus || i.type?.includes('bonus') || i.filterLabel === 'Bonus Offer'); break;
    }
    return items;
  }

  // Sort a group list using the current sort mode. Both columns share the same
  // sort because both are scoped to their own value-type — "Best first" means
  // "highest percentage" on the left and "highest dollar amount" on the right.
  function sortGroupsByCurrentSort(groups) {
    if (currentSort === 'merchant-asc')  { groups.sort((a, b) => a.merchant.localeCompare(b.merchant)); return; }
    if (currentSort === 'merchant-desc') { groups.sort((a, b) => b.merchant.localeCompare(a.merchant)); return; }
    const asc = currentSort === 'value-asc';
    groups.sort((a, b) => asc ? a.bestCashbackValue - b.bestCashbackValue : b.bestCashbackValue - a.bestCashbackValue);
  }

  // =============================================
  // DISPLAY HELPERS
  // =============================================
  function getCashbackColor(item) {
    const l = currentTheme === 'light';
    if (item.cashbackType === 'dollar') return l ? '#2563eb' : '#60a5fa';
    if (item.cashbackValue >= 20) return l ? '#059669' : '#34d399';
    if (item.cashbackValue >= 10) return l ? '#0d9488' : '#2dd4bf';
    if (item.cashbackValue >= 5) return l ? '#0284c7' : '#38bdf8';
    return l ? '#847e72' : '#9e978b';
  }

  function getPillColor(item) {
    const t = item.type, l = currentTheme === 'light';
    if (isUpcoming(item)) return { bg: l ? '#f1efeb' : 'rgba(255,255,255,0.08)', text: l ? '#57534a' : '#c9c2b6', label: 'Upcoming' };
    if (item._via === 'event') return { bg: l ? '#f0fdfa' : 'rgba(20,184,166,0.15)', text: l ? '#0f766e' : '#5eead4', label: 'Event' };
    if (t.includes('expiring')) return { bg: l ? '#fef2f2' : 'rgba(239,68,68,0.15)', text: l ? '#dc2626' : '#f87171', label: 'Expiring' };
    if (t.includes('exclusive') || t === 'so_exclusive_deal') return { bg: l ? '#ecfdf5' : 'rgba(16,185,129,0.15)', text: l ? '#059669' : '#34d399', label: 'Exclusive' };
    if (item._isReactivation) return { bg: l ? '#f0fdf4' : 'rgba(134,197,111,0.15)', text: l ? '#15803d' : '#86efac', label: 'Reactivation' };
    if (t.includes('bonus') || item._isBonus) return { bg: l ? '#fffbeb' : 'rgba(245,158,11,0.15)', text: l ? '#b45309' : '#fbbf24', label: 'Bonus' };
    if (t.includes('price_drop') || t.includes('great_deal')) return { bg: l ? '#fefce8' : 'rgba(234,179,8,0.15)', text: l ? '#a16207' : '#facc15', label: 'Deal' };
    if (t.includes('mobile_games')) return { bg: l ? '#faf5ff' : 'rgba(168,218,220,0.15)', text: l ? '#0f766e' : '#5eead4', label: 'Game' };
    return null;
  }

  function changeTagHtml(merchantName, value, type) {
    const ch = getOfferChange(merchantName, value, type);
    if (!ch) return '';
    return `<span class="cos-change-tag" style="color:${ch.color}" ${ch.title ? `title="${escapeHtml(ch.title)}"` : ''}>${ch.tag}</span>`;
  }

  const PILL_TIPS = {
    Upcoming: 'Starts later, so it does not work yet',
    Event: 'From an event page. It is not in the normal list of offers',
    Expiring: 'Ends soon',
    Exclusive: 'Capital One Shopping calls this an exclusive offer',
    Reactivation: 'Capital One Shopping calls this a reactivation bonus. Each account can get only one',
    Bonus: 'A bonus. Often you have to spend a certain amount first',
    Deal: 'A product that costs less than before',
    Game: 'A reward for playing a mobile game',
  };
  function pillTagHtml(item) {
    const p = getPillColor(item);
    return p ? `<span class="cos-item-pill" style="background:${p.bg};color:${p.text}" title="${PILL_TIPS[p.label]}">${p.label}</span>` : '';
  }

  // Reward column HTML — handles the case where cashback isn't yet known
  // (e.g., upcoming headline offers with reward encrypted in opaque /api/v3/r tokens).
  // Without this, the reward column rendered blank with just "back" underneath.
  function rewardCellHtml(item, opts) {
    const isChild = !!opts?.child;
    const labelText = isChild ? '' : 'back';
    const cls = isChild ? 'cos-child-reward' : 'cos-item-reward';
    const valueCls = isChild ? 'cos-child-reward-value' : 'cos-reward-value';

    if (!item.cashbackRaw) {
      // No cashback parseable (typically future/upcoming offers with encrypted reward token).
      // Show a "Soon" indicator rather than a misleading empty cell.
      const tooltip = item._isHeadline && item._headlineLabel ? item._headlineLabel : 'Capital One Shopping does not show the rate yet';
      if (isChild) {
        return `<div class="${cls} cos-reward-pending" title="${escapeHtml(tooltip)}"><span class="${valueCls}">Soon</span></div>`;
      }
      return `<div class="${cls} cos-reward-pending" title="${escapeHtml(tooltip)}"><div class="${valueCls}">Soon</div><div class="cos-reward-label">no rate yet</div></div>`;
    }

    const cbColor = getCashbackColor(item);
    const maxPayout = item.rewardMaxPayout ? `<${isChild ? 'span' : 'div'} class="${isChild ? 'cos-child-reward-max' : 'cos-reward-max'}">${escapeHtml(item.rewardMaxPayout)} max</${isChild ? 'span' : 'div'}>` : '';
    if (isChild) {
      return `<div class="${cls}" style="color:${cbColor}"><span class="${valueCls}">${escapeHtml(item.cashbackRaw)}</span>${maxPayout}</div>`;
    }
    return `<div class="${cls}" style="color:${cbColor}"><div class="${valueCls}">${escapeHtml(item.cashbackRaw)}</div><div class="cos-reward-label">${labelText}</div>${maxPayout}</div>`;
  }

  // Expiry urgency — computed at render time because urgency shifts with the clock.
  // Returns { text, urgency } where urgency is one of: 'urgent' (<24h), 'soon' (<48h),
  // 'near' (<7d), 'normal' (>=7d), or null if no end date / already expired.
  function getExpiryInfo(endIso) {
    if (!endIso) return null;
    const end = new Date(endIso).getTime();
    if (isNaN(end)) return null;
    const now = Date.now();
    const msLeft = end - now;
    if (msLeft <= 0) return null; // expired — don't render
    const hoursLeft = msLeft / 3_600_000;
    const daysLeft = hoursLeft / 24;

    if (hoursLeft < 24) {
      const h = Math.max(1, Math.round(hoursLeft));
      return { text: `Expires in ${h} hour${h === 1 ? '' : 's'}`, urgency: 'urgent' };
    }
    if (hoursLeft < 48) {
      return { text: 'Expires tomorrow', urgency: 'soon' };
    }
    if (daysLeft < 7) {
      const d = Math.round(daysLeft);
      return { text: `Expires in ${d} days`, urgency: 'near' };
    }
    return { text: `Expires: ${new Date(endIso).toLocaleDateString()}`, urgency: 'normal' };
  }

  function startsText(item) {
    const t = Date.parse(item.startDate);
    return isNaN(t) ? 'Starts later' : 'Starts ' + new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  function expiryHtml(item) {
    if (isUpcoming(item)) return `<div class="cos-item-expiry cos-item-starts">${escapeHtml(startsText(item))}</div>`;
    const info = getExpiryInfo(item.end);
    if (!info) return '';
    return `<div class="cos-item-expiry cos-expiry-${info.urgency}">${escapeHtml(info.text)}</div>`;
  }

  // Attribution window — how long after clicking through a purchase still earns the
  // reward. Closest per-offer timing signal C1S exposes (actual payout timing only
  // exists per-transaction on the rewards-history page, not on offers).
  function attributionHtml(item) {
    // Number-coerce: this is untrusted network data going into an attribute and
    // the HTML body — a crafted string here would be a DOM injection.
    const d = Number(item.attributionWindowDays);
    if (!d || !isFinite(d) || d <= 0) return '';
    return `<div class="cos-item-attribution" title="After you click the offer, a purchase within ${d} day${d === 1 ? '' : 's'} still earns this reward">${d} day${d === 1 ? '' : 's'} to buy</div>`;
  }

  // =============================================
  // GROUPING — per-column
  // =============================================
  // groupKey distinguishes left-vs-right column collapse state for the same merchant.
  // Without it, expanding "DoorDash" in the % column would also expand it in the $ column.
  function groupItems(items, columnTag) {
    const groups = [], map = new Map();
    for (const item of items) {
      const key = item.merchantName;
      if (map.has(key)) {
        const g = map.get(key);
        g.items.push(item);
        // The best offer is one you can use now; a deal that starts later only leads a group of its own kind.
        const later = isUpcoming(item), bestLater = isUpcoming(g.bestItem);
        if (later === bestLater ? item.cashbackValue > g.bestCashbackValue : bestLater) { g.bestCashbackValue = item.cashbackValue; g.bestCashbackRaw = item.cashbackRaw; g.bestCashbackType = item.cashbackType; g.bestRewardMaxPayout = item.rewardMaxPayout; g.bestItem = item; }
      } else {
        const g = {
          key,
          groupKey: columnTag + '|' + key,
          merchant: key,
          bestCashbackRaw: item.cashbackRaw,
          bestCashbackValue: item.cashbackValue,
          bestCashbackType: item.cashbackType,
          bestRewardMaxPayout: item.rewardMaxPayout,
          bestItem: item,
          items: [item]
        };
        map.set(key, g); groups.push(g);
      }
    }
    for (const g of groups) g.items.sort((a, b) => isUpcoming(a) - isUpcoming(b) || b.cashbackValue - a.cashbackValue);
    return groups;
  }

  // =============================================
  // RENDER — per-card / per-group HTML helpers
  // =============================================
  // A single-offer merchant. Receives the group (not the bare item) so it can reuse
  // the column-scoped groupKey for expand state. When the merchant has a real rate
  // trend (>= 2 recorded points) the card becomes an expandable accordion that reveals
  // its sparkline — single-offer merchants are the common case, so without this their
  // history would never be visible. With no trend it renders the original flat row,
  // pixel-identical to before (no chevron, not clickable).
  const favTip = (on) => (on ? 'Remove this store from your favorites' : 'Add this store to your favorites');
  function renderSingleItemCard(group, rank) {
    const item = group.bestItem;
    const isFav = favorites.has(item.merchantName);
    const priceDropHtml = item.priceDropInfo
      ? `<div class="cos-price-drop"><span class="cos-price-old">${escapeHtml(item.priceDropInfo.previous)}</span> → <span class="cos-price-new">${escapeHtml(item.priceDropInfo.current)}</span>${item.priceDropInfo.priceAfterRewards ? `<span class="cos-price-after">after cashback: <b>${escapeHtml(item.priceDropInfo.priceAfterRewards)}</b></span>` : ''}</div>`
      : '';
    const exclTitle = item.exclusionsText ? ` title="${escapeHtml(item.exclusionsText)}"` : '';
    const expInfo = isUpcoming(item) ? null : getExpiryInfo(item.end);
    const expUrgencyClass = expInfo ? ` cos-row-${expInfo.urgency}` : '';
    const infoHtml = `<div class="cos-item-info">
        <div class="cos-item-top-row"><span class="cos-item-merchant">${escapeHtml(item.merchantName)}</span>${pillTagHtml(item)}${isUpcoming(item) ? '' : changeTagHtml(item.merchantName, item.cashbackValue, item.cashbackType)}</div>
        <div class="cos-item-desc">${escapeHtml(item.primaryText)}</div>
        ${priceDropHtml}
        ${expiryHtml(item)}
        ${attributionHtml(item)}
        ${ruleTagsHtml(item)}
      </div>`;
    const favBtn = `<button class="cos-fav-btn ${isFav ? 'cos-fav-active' : ''}" data-merchant="${escapeHtml(item.merchantName)}" data-domain="${escapeHtml(item.domain || '')}" title="${favTip(isFav)}">★</button>`;
    const linkHtml = item.href && !isUpcoming(item) ? `<a class="cos-item-link" href="${escapeHtml(fixHref(item.href))}" target="_blank" title="Open this offer" aria-label="Open this offer">→</a>` : '';

    // Expandable only when there's an actual trend to show.
    const hasTrend = showPref('history') && (historySeries[item.merchantName]?.length || 0) >= 2;
    if (!hasTrend) {
      return `<div class="cos-item${expUrgencyClass}" data-rank="${rank}"${exclTitle}>
        <div class="cos-item-rank">${rank}</div>
        ${infoHtml}
        ${rewardCellHtml(item)}
        ${alertBtnHtml(item.merchantName, item.cashbackType)}
        ${favBtn}
        ${linkHtml}
      </div>`;
    }

    // Reuse the .cos-group accordion shell so the existing group-header click handler
    // toggles it. cos-single-header keeps the → arrow visible (group headers hide it).
    const expanded = expandedGroups.has(group.groupKey);
    return `<div class="cos-group ${expanded ? 'cos-group-expanded' : ''}${expUrgencyClass}" data-rank="${rank}">
      <div class="cos-item cos-group-header cos-single-header" data-group-key="${escapeHtml(group.groupKey)}"${exclTitle}>
        <div class="cos-item-rank">${rank}</div>
        ${infoHtml}
        ${rewardCellHtml(item)}
        ${alertBtnHtml(item.merchantName, item.cashbackType)}
        ${favBtn}
        ${linkHtml}
        <div class="cos-group-chevron">${expanded ? '▾' : '▸'}</div>
      </div>
      <div class="cos-group-children" style="display:${expanded ? 'block' : 'none'}">${sparklineHtml(item.merchantName)}</div>
    </div>`;
  }

  function renderGroupCard(group, rank) {
    const best = group.bestItem;
    const cbColor = getCashbackColor(best);
    const isFav = favorites.has(group.merchant);
    const expanded = expandedGroups.has(group.groupKey);
    const childrenHtml = group.items.map(item => {
      const cpH = pillTagHtml(item);
      const catsHtml = Array.isArray(item.cashbackCategories) && item.cashbackCategories.length > 0
        ? `<div class="cos-cashback-cats">${item.cashbackCategories.map(c => `<div class="cos-cashback-cat"><span class="cos-cat-name">${escapeHtml(c.name)}</span><span class="cos-cat-rate">${escapeHtml(c.cashback)}</span></div>`).join('')}</div>`
        : '';
      const childPriceDrop = item.priceDropInfo
        ? `<div class="cos-price-drop"><span class="cos-price-old">${escapeHtml(item.priceDropInfo.previous)}</span> → <span class="cos-price-new">${escapeHtml(item.priceDropInfo.current)}</span>${item.priceDropInfo.priceAfterRewards ? `<span class="cos-price-after">after: <b>${escapeHtml(item.priceDropInfo.priceAfterRewards)}</b></span>` : ''}</div>`
        : '';
      const childExclTitle = item.exclusionsText ? ` title="${escapeHtml(item.exclusionsText)}"` : '';
      const childExp = isUpcoming(item) ? null : getExpiryInfo(item.end);
      const childExpClass = childExp ? ` cos-row-${childExp.urgency}` : '';
      return `<div class="cos-group-child${childExpClass}"${childExclTitle}><div class="cos-child-info"><div class="cos-item-top-row">${cpH}</div><div class="cos-item-desc">${escapeHtml(item.primaryText)}</div>${childPriceDrop}${catsHtml}${expiryHtml(item)}${attributionHtml(item)}${ruleTagsHtml(item)}</div>${rewardCellHtml(item, {child: true})}${item.href && !isUpcoming(item) ? `<a class="cos-item-link cos-child-link" href="${escapeHtml(fixHref(item.href))}" target="_blank">→</a>` : ''}</div>`;
    }).join('');
    const urgencyRank = { urgent: 3, soon: 2, near: 1, normal: 0 };
    const groupUrgency = group.items.reduce((bestU, it) => {
      const info = isUpcoming(it) ? null : getExpiryInfo(it.end);
      if (!info) return bestU;
      return !bestU || urgencyRank[info.urgency] > urgencyRank[bestU] ? info.urgency : bestU;
    }, null);
    const groupUrgencyClass = groupUrgency && groupUrgency !== 'normal' ? ` cos-row-${groupUrgency}` : '';
    return `<div class="cos-group ${expanded ? 'cos-group-expanded' : ''}${groupUrgencyClass}" data-rank="${rank}">
      <div class="cos-item cos-group-header" data-group-key="${escapeHtml(group.groupKey)}">
        <div class="cos-item-rank">${rank}</div>
        <div class="cos-item-info">
          <div class="cos-item-top-row"><span class="cos-item-merchant">${escapeHtml(group.merchant)}</span><span class="cos-group-count">${group.items.length} offers</span>${isUpcoming(best) ? pillTagHtml(best) : changeTagHtml(group.merchant, group.bestCashbackValue, group.bestCashbackType)}</div>
          <div class="cos-item-desc">Best: ${escapeHtml(best.primaryText)}</div>${isUpcoming(best) ? expiryHtml(best) : ''}
        </div>
        ${group.bestCashbackRaw
          ? `<div class="cos-item-reward" style="color:${cbColor}"><div class="cos-reward-value">${escapeHtml(group.bestCashbackRaw)}</div><div class="cos-reward-label">best</div>${group.bestRewardMaxPayout ? `<div class="cos-reward-max">${escapeHtml(group.bestRewardMaxPayout)} max</div>` : ''}</div>`
          : `<div class="cos-item-reward cos-reward-pending" title="Capital One Shopping does not show the rate yet"><div class="cos-reward-value">Soon</div><div class="cos-reward-label">no rate yet</div></div>`}
        ${alertBtnHtml(group.merchant, group.bestCashbackType)}
        <button class="cos-fav-btn ${isFav ? 'cos-fav-active' : ''}" data-merchant="${escapeHtml(group.merchant)}" data-domain="${escapeHtml(best.domain || '')}" title="${favTip(isFav)}">★</button>
        <div class="cos-group-chevron">${expanded ? '▾' : '▸'}</div>
      </div>
      <div class="cos-group-children" style="display:${expanded ? 'block' : 'none'}">${showPref('history') ? sparklineHtml(group.merchant) : ''}${childrenHtml}</div>
    </div>`;
  }

  // One pinned accordion of transient promo items. Used twice: Home Page Bonuses
  // and (directly below it) Home Page Reactivation Bonuses — same shape, separate
  // group key so each remembers its own expanded state.
  function renderBonusAccordion(bonusItems, groupKey, title) {
    if (!bonusItems || bonusItems.length === 0) return '';
    const bonusKey = groupKey || '__home_page_bonus__';
    const expanded = expandedGroups.has(bonusKey);
    bonusItems.sort((a, b) => b.cashbackValue - a.cashbackValue);
    const bestBonus = bonusItems[0];
    const bonusChildrenHtml = bonusItems.map(item => {
      const cbColor = getCashbackColor(item);
      return `<div class="cos-group-child"><div class="cos-child-info"><div class="cos-item-top-row"><span class="cos-item-merchant">${escapeHtml(item.merchantName)}</span></div><div class="cos-item-desc">${escapeHtml(item.primaryText)}</div>${ruleTagsHtml(item)}</div><div class="cos-child-reward" style="color:${cbColor}"><span class="cos-child-reward-value">${escapeHtml(item.cashbackRaw)}</span></div>${item.href ? `<a class="cos-item-link cos-child-link" href="${escapeHtml(fixHref(item.href))}" target="_blank">→</a>` : ''}</div>`;
    }).join('');
    return `<div class="cos-group ${expanded ? 'cos-group-expanded' : ''}" data-rank="0">
      <div class="cos-item cos-group-header cos-bonus-header" data-group-key="${bonusKey}">
        <div class="cos-item-rank">★</div>
        <div class="cos-item-info">
          <div class="cos-item-top-row"><span class="cos-item-merchant">${escapeHtml(title || 'Home Page Bonuses')}</span><span class="cos-group-count">${bonusItems.length} offers</span></div>
          <div class="cos-item-desc">Best: ${escapeHtml(bestBonus.merchantName)} — ${escapeHtml(bestBonus.primaryText)}</div>
          ${ruleTagsHtml({ _isReactivation: bestBonus._isReactivation, _isHomePageBonus: bestBonus._isHomePageBonus, filterLabel: bestBonus.filterLabel })}
        </div>
        <div class="cos-item-reward" style="color:${getCashbackColor(bestBonus)}"><div class="cos-reward-value">${escapeHtml(bestBonus.cashbackRaw)}</div><div class="cos-reward-label">best</div></div>
        <div class="cos-group-chevron">${expanded ? '▾' : '▸'}</div>
      </div>
      <div class="cos-group-children" style="display:${expanded ? 'block' : 'none'}">${bonusChildrenHtml}</div>
    </div>`;
  }

  // Inline sparkline of a merchant's observed rate history. Renders inside the
  // expanded accordion (not on the row) so it doesn't crowd the list. Y is scaled
  // to the series' own min/max so the trend is visible even for small changes.
  // The most recent point is highlighted; each point has a hover tooltip.
  // One line per kind of offer (% and $) the store has now; with none loaded, the
  // kind that was recorded last.
  function sparklineHtml(merchant) {
    const series = historySeries[merchant];
    if (!series || series.length === 0) return '';
    const now = new Set(allItems.filter(i => i.merchantName === merchant && !isPromo(i)).map(i => i.cashbackType));
    const kinds = [...new Set(series.map(e => e.type))].filter(t => now.has(t));
    if (!kinds.length) kinds.push(series[series.length - 1].type);
    return kinds.map(t => sparklineOfKind(series, t, kinds)).join('');
  }
  function sparklineOfKind(series, curType, shownTypes) {
    if (series.length === 1) {
      const e = series[0];
      return `<div class="cos-spark"><div class="cos-spark-summary">First seen ${escapeHtml(e.raw)} on ${escapeHtml(new Date(e.date).toLocaleDateString())} — not enough history for a trend yet.</div></div>`;
    }
    // A merchant can switch between % and $ offers over time; one numeric axis
    // can't compare 10% with $20, so plot ONLY the points in the CURRENT type
    // and say how many other-unit points are hidden.
    const plot = series.filter(e => e.type === curType);
    const hidden = series.filter(e => !shownTypes.includes(e.type)).length;
    const hiddenNote = hidden > 0 ? ` · ${hidden} older ${curType === 'dollar' ? '%' : '$'} pt${hidden === 1 ? '' : 's'} hidden` : '';
    if (plot.length === 1) {
      const e = plot[0];
      return `<div class="cos-spark"><div class="cos-spark-summary">Now ${escapeHtml(e.raw)} (${escapeHtml(new Date(e.date).toLocaleDateString())}) — no earlier history in this unit${escapeHtml(hiddenNote)}.</div></div>`;
    }
    // Fixed-aspect chart (no preserveAspectRatio:none — that stretched dots and
    // makes text impossible). Left gutter carries a real y-axis: high/low labels
    // on dashed gridlines, so every point can be judged, not just the last one.
    const W = 272, H = 84, padL = 40, padR = 10, padT = 12, padB = 16;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const values = plot.map(e => e.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const flat = max === min;
    const range = max - min || 1;
    const yFor = (v) => flat ? padT + plotH / 2 : padT + plotH - plotH * ((v - min) / range);
    const points = plot.map((e, i) => {
      const x = padL + plotW * (i / (plot.length - 1));
      return { x, y: yFor(e.value), e };
    });
    const linePath = 'M ' + points.map(p => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' L ');
    const areaPath = linePath + ` L ${(padL + plotW).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;
    const dots = points.map((p, i) => {
      const isLast = i === points.length - 1;
      const r = isLast ? 3.2 : 2;
      const cls = 'cos-spark-dot' + (isLast ? ' cos-spark-dot-current' : '');
      const title = `${p.e.raw} on ${new Date(p.e.date).toLocaleDateString()}`;
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" class="${cls}"><title>${escapeHtml(title)}</title></circle>`;
    }).join('');
    const highEntry = plot.reduce((a, b) => b.value > a.value ? b : a);
    const lowEntry = plot.reduce((a, b) => b.value < a.value ? b : a);
    const current = plot[plot.length - 1];
    // Gridlines + y labels: high and low (each labeled with that point's own raw
    // string, so mixed %/$ series stay truthful) plus an unlabeled midline.
    const gridY = flat ? [padT + plotH / 2] : [yFor(max), yFor((max + min) / 2), yFor(min)];
    const grid = gridY.map((y) => `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" class="cos-spark-grid"/>`).join('');
    const yLabels = flat
      ? `<text x="${padL - 5}" y="${(padT + plotH / 2 + 3).toFixed(1)}" text-anchor="end" class="cos-spark-axis">${escapeHtml(current.raw)}</text>`
      : `<text x="${padL - 5}" y="${(yFor(max) + 3).toFixed(1)}" text-anchor="end" class="cos-spark-axis">${escapeHtml(highEntry.raw)}</text>`
        + `<text x="${padL - 5}" y="${(yFor(min) + 3).toFixed(1)}" text-anchor="end" class="cos-spark-axis">${escapeHtml(lowEntry.raw)}</text>`;
    // X axis: first and last observation dates.
    const mdy = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate(); };
    const xLabels = `<text x="${padL}" y="${H - 4}" text-anchor="start" class="cos-spark-axis">${escapeHtml(mdy(plot[0].date))}</text>`
      + `<text x="${W - padR}" y="${H - 4}" text-anchor="end" class="cos-spark-axis">${escapeHtml(mdy(current.date))}</text>`;
    // Current value tag pinned to the last point; when the point hugs the top
    // (it's the series high) the tag sits to its LEFT so it can't clip the line.
    const lastP = points[points.length - 1];
    let nowX = lastP.x, nowY = lastP.y - 6, nowAnchor = 'middle';
    if (nowY < padT + 6) { nowX = lastP.x - 8; nowY = lastP.y + 3.5; nowAnchor = 'end'; }
    else if (lastP.x > W - padR - 24) nowAnchor = 'end';
    const nowLabel = `<text x="${nowX.toFixed(1)}" y="${nowY.toFixed(1)}" text-anchor="${nowAnchor}" class="cos-spark-now">${escapeHtml(current.raw)}</text>`;
    const summary = `High ${escapeHtml(highEntry.raw)} (${escapeHtml(new Date(highEntry.date).toLocaleDateString())}) · Low ${escapeHtml(lowEntry.raw)} · Now ${escapeHtml(current.raw)} · ${plot.length} pts${escapeHtml(hiddenNote)}`;
    return `<div class="cos-spark">
      <svg class="cos-spark-svg" viewBox="0 0 ${W} ${H}" aria-hidden="true">
        ${grid}
        ${yLabels}
        ${xLabels}
        <path d="${areaPath}" class="cos-spark-area"/>
        <path d="${linePath}" class="cos-spark-line"/>
        ${dots}
        ${nowLabel}
      </svg>
      <div class="cos-spark-summary">${summary}</div>
    </div>`;
  }

  // Build one column's HTML: sort, favorite-pinning, then group/single rendering.
  // bonusItems is non-null only for the $ column (Home Page Bonuses pin to top there).
  // dollarLast (merged view, value sorts): push $-type groups below the % groups,
  // since comparing a percentage to a dollar amount by value is meaningless.
  function renderColumn(groups, bonusItems, emptyText, dollarLast) {
    sortGroupsByCurrentSort(groups);
    if (favsOnTop) {
      const favs = groups.filter(g => favorites.has(g.merchant));
      const nonFavs = groups.filter(g => !favorites.has(g.merchant));
      groups = favs.concat(nonFavs);
    }
    if (dollarLast) {
      // Stable partition keeps each type in its already-sorted order.
      const pct = groups.filter(g => g.bestCashbackType !== 'dollar');
      const dol = groups.filter(g => g.bestCashbackType === 'dollar');
      groups = pct.concat(dol);
    }
    // Pinned promo accordions: Home Page Bonuses first, Reactivation Bonuses under it.
    const hpbItems = (bonusItems || []).filter(i => !i._isReactivation);
    const reactItems = (bonusItems || []).filter(i => i._isReactivation);
    const bonusHtml = renderBonusAccordion(hpbItems, '__home_page_bonus__', 'Home Page Bonuses')
      + renderBonusAccordion(reactItems, '__reactivation_bonus__', 'Reactivation Bonuses');
    let rank = 0;
    const groupsHtml = groups.map(g => {
      rank++;
      return g.items.length === 1 ? renderSingleItemCard(g, rank) : renderGroupCard(g, rank);
    }).join('');
    const html = bonusHtml + groupsHtml;
    if (!html) return { html: `<div class="cos-col-empty">${escapeHtml(emptyText)}</div>`, groupCount: 0 };
    return { html, groupCount: groups.length + (hpbItems.length > 0 ? 1 : 0) + (reactItems.length > 0 ? 1 : 0) };
  }

  // =============================================
  // RENDER — top-level
  // =============================================
  function renderItems() {
    const pctList = document.getElementById('cos-results-list-pct');
    const dollarList = document.getElementById('cos-results-list-dollar');
    const pctCountEl = document.getElementById('cos-col-count-pct');
    const dollarCountEl = document.getElementById('cos-col-count-dollar');
    if (!pctList || !dollarList) return;

    updateAlertsBanner(); // keep the met-alerts strip in sync on every render
    updateTrendingBanner();

    const items = getFilteredItems();
    if (items.length === 0) {
      const emptyMsg = loadAllTriggered ? 'No offer fits your filter or search.' : 'Press Load All above. It loads every offer, which can take a few minutes.';
      pctList.innerHTML = `<div class="cos-col-empty">${escapeHtml(emptyMsg)}</div>`;
      dollarList.innerHTML = `<div class="cos-col-empty">${escapeHtml(emptyMsg)}</div>`;
      if (pctCountEl) pctCountEl.textContent = '';
      if (dollarCountEl) dollarCountEl.textContent = '';
      const countEl = document.getElementById('cos-item-count');
      if (countEl) countEl.textContent = loadAllTriggered ? '0 offers' : 'Press Load All to start';
      return;
    }

    // Merged single-column view: one combined list grouped by merchant (mixing % and $),
    // Home Page Bonuses pinned on top. Mirrors the pre-1.7 single-list behavior.
    if (singleColumn && mergedView) {
      const bonusItems = items.filter(i => i._isHomePageBonus || i._isReactivation);
      const regularItems = items.filter(i => !i._isHomePageBonus && !i._isReactivation);
      const groups = groupItems(regularItems, 'all');
      // For value sorts, keep all $ offers below the % offers (bonuses still pin on top).
      const valueSort = currentSort === 'value-desc' || currentSort === 'value-asc';
      const rendered = renderColumn(groups, bonusItems, 'No offers.', valueSort);
      pctList.innerHTML = rendered.html;
      dollarList.innerHTML = '';
      if (pctCountEl) pctCountEl.textContent = `${rendered.groupCount} stores · ${items.length} offers`;
      if (dollarCountEl) dollarCountEl.textContent = '';
      bindColumnInteractions(pctList);
      bindTooltip([pctList]);
      const countEl = document.getElementById('cos-item-count');
      if (countEl) {
        const total = allItems.length + waitingItems().length, shown = items.length;
        countEl.textContent = shown === total
          ? `${total} offers · ${rendered.groupCount} stores`
          : `${shown} of ${total} offers · ${rendered.groupCount} stores`;
      }
      return;
    }

    // Partition: % column gets percentage + unknown (typically future/Soon items).
    // $ column gets dollar offers + Home Page Bonuses (always dollar-shaped).
    const pctItems = items.filter(i => !i._isHomePageBonus && !i._isReactivation && (i.cashbackType === 'percentage' || i.cashbackType === 'unknown'));
    const dollarItems = items.filter(i => !i._isHomePageBonus && !i._isReactivation && i.cashbackType === 'dollar');
    const bonusItems = items.filter(i => i._isHomePageBonus || i._isReactivation);

    const pctGroups = groupItems(pctItems, 'pct');
    const dollarGroups = groupItems(dollarItems, 'dol');

    const pctRendered = renderColumn(pctGroups, null, 'No % offers.');
    const dollarRendered = renderColumn(dollarGroups, bonusItems, 'No $ offers.');

    pctList.innerHTML = pctRendered.html;
    dollarList.innerHTML = dollarRendered.html;

    if (pctCountEl) pctCountEl.textContent = pctItems.length > 0 ? `${pctRendered.groupCount} stores · ${pctItems.length} offers` : '';
    if (dollarCountEl) {
      const totalDollar = dollarItems.length + bonusItems.length;
      dollarCountEl.textContent = totalDollar > 0 ? `${dollarRendered.groupCount} stores · ${totalDollar} offers` : '';
    }

    bindColumnInteractions(pctList);
    bindColumnInteractions(dollarList);
    bindTooltip([pctList, dollarList]);

    const countEl = document.getElementById('cos-item-count');
    if (countEl) {
      const total = allItems.length + waitingItems().length, shown = items.length;
      const merchants = pctRendered.groupCount + dollarRendered.groupCount;
      countEl.textContent = shown === total
        ? `${total} offers · ${merchants} stores`
        : `${shown} of ${total} offers · ${merchants} stores`;
    }
  }

  // Wires up group expand/collapse + favorite-star toggle for a column's DOM subtree.
  // Called per-column rather than once on the panel so that column-local groupKeys
  // (which differ between left and right for the same merchant) collapse independently.
  function bindColumnInteractions(container) {
    container.querySelectorAll('.cos-group-header').forEach(h => {
      h.addEventListener('click', (e) => {
        if (e.target.closest('.cos-item-link') || e.target.closest('.cos-fav-btn') || e.target.closest('.cos-alert-btn')) return;
        const key = h.dataset.groupKey;
        const g = h.closest('.cos-group');
        const ch = g.querySelector('.cos-group-children');
        const cv = g.querySelector('.cos-group-chevron');
        if (expandedGroups.has(key)) {
          expandedGroups.delete(key); ch.style.display = 'none'; g.classList.remove('cos-group-expanded'); cv.textContent = '▸';
        } else {
          expandedGroups.add(key); ch.style.display = 'block'; g.classList.add('cos-group-expanded'); cv.textContent = '▾';
        }
      });
    });

    container.querySelectorAll('.cos-fav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = btn.dataset.merchant;
        const domainFromBtn = btn.dataset.domain || '';
        if (favorites.has(m)) {
          favorites.delete(m);
          // Update all star instances for this merchant across both columns
          document.querySelectorAll(`.cos-fav-btn[data-merchant="${CSS.escape(m)}"]`).forEach(b => { b.classList.remove('cos-fav-active'); b.title = favTip(false); });
          showToast(`Removed ${m} from favorites`);
        } else {
          favorites.add(m);
          document.querySelectorAll(`.cos-fav-btn[data-merchant="${CSS.escape(m)}"]`).forEach(b => { b.classList.add('cos-fav-active'); b.title = favTip(true); });
          btn.classList.remove('cos-fav-just-activated');
          void btn.offsetWidth;
          btn.classList.add('cos-fav-just-activated');
          let domain = domainFromBtn;
          if (!domain) {
            const match = allItems.find(i => i.merchantName === m && i.domain);
            domain = match?.domain || '';
          }
          if (!domain) {
            const buf = bufferedItems.find(i => i.merchantName === m && i.domain);
            domain = buf?.domain || '';
          }
          if (domain) {
            manualFavDomains[m] = domain;
            saveManualFavDomains();
            console.log('[COS Sorter] Captured domain for favorite:', m, '->', domain);
            showToast(`Added ${m} (${domain})`);
          } else {
            console.warn('[COS Sorter] Could not find domain for favorite:', m);
            showToast(`Added ${m} — set a website via Edit to enable visiting`, 'warning');
          }
        }
        saveFavorites();
        updateFavCount();
        if (favsOnTop) renderItems(); // re-render so favs reflow to top
      });
    });

    container.querySelectorAll('.cos-alert-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        promptAlert(btn.dataset.merchant, btn.dataset.type);
      });
    });
  }

  // Single tooltip element shared across both column lists. Wired once per render.
  function bindTooltip(containers) {
    let tooltip = document.getElementById('cos-tooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'cos-tooltip';
      tooltip.className = currentTheme === 'light' ? 'cos-tooltip cos-tooltip-light' : 'cos-tooltip';
      document.getElementById('cos-sorter-panel').appendChild(tooltip);
    }
    const showTip = (e) => {
      const el = e.target.closest('.cos-item-desc, .cos-item-merchant');
      if (!el) return;
      if (el.scrollWidth <= el.clientWidth) return;
      const text = el.getAttribute('title') || el.textContent;
      if (!text) return;
      tooltip.textContent = text;
      tooltip.style.display = 'block';
      const panelRect = document.getElementById('cos-sorter-panel').getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      tooltip.style.left = (elRect.left - panelRect.left) + 'px';
      tooltip.style.top = (elRect.bottom - panelRect.top + 4) + 'px';
      tooltip.style.maxWidth = (panelRect.width - (elRect.left - panelRect.left) - 14) + 'px';
    };
    const hideTip = () => { tooltip.style.display = 'none'; };
    for (const c of containers) {
      c.addEventListener('mouseover', showTip);
      c.addEventListener('mouseout', (e) => { if (e.target.closest('.cos-item-desc, .cos-item-merchant')) hideTip(); });
      c.addEventListener('scroll', hideTip);
    }
  }


  // =============================================
  // AUTO-SCROLL (LOAD ALL)
  // =============================================
  let savedScrollY = 0;

  // The Load All button's look comes ONLY from this state, so a panel the
  // site wiped (its re-render after load does that) and reinject() rebuilt
  // shows the truth again — the Multi-Account Collector reads these classes.
  // Safe to call when the button isn't in the page.
  let loadComplete = false;
  const LOAD_TIP = 'Loads every offer of Capital One Shopping into this list. That can take a few minutes';
  const ICON_LOAD = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>';
  const ICON_STOP_SQ = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12"/></svg>';
  const ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>';
  function syncLoadButton() {
    const btn = document.getElementById('cos-autoscroll-btn');
    if (!btn) return;
    btn.classList.toggle('cos-autoscroll-active', autoScrolling);
    btn.classList.toggle('cos-autoscroll-done', !autoScrolling && loadComplete);
    if (autoScrolling) {
      btn.disabled = false;
      btn.title = 'Stop loading. The offers that are already here stay';
      btn.innerHTML = ICON_STOP_SQ + ' Stop';
    } else if (loadComplete) {
      btn.disabled = true;
      btn.title = loadViaScroll
        ? 'Loaded by scrolling. The end was guessed when no more offers appeared, so a few may be missing. Load the page again (F5) to start over.'
        : 'Every offer is in the list. Load the page again (F5) to get them new';
      btn.innerHTML = ICON_CHECK + ' ' + (loadViaScroll ? 'Loaded' : 'All Loaded');
    } else {
      btn.disabled = false;
      btn.title = LOAD_TIP;
      btn.innerHTML = ICON_LOAD + ' Load All';
    }
  }

  function startAutoScroll() {
    if (autoScrolling) { stopAutoScroll(); return; }
    if (!loadAllTriggered) {
      loadAllTriggered = true;
      if (bufferedItems.length > 0) { allItems = bufferedItems; bufferedItems = []; renderItems(); updateStatusBar(); updateBadge(); }
    }
    // Remember where the user was so we can return them there when done
    savedScrollY = window.scrollY;
    autoScrolling = true;
    // A re-kick after a (possibly premature) "All Loaded" must clear the done
    // state — otherwise the button carries done+active at once and sibling
    // scripts (Multi-Account Collector) can't tell finished from running.
    loadComplete = false;
    syncLoadButton();
    setLoadPhase('starting');
    setScanStatus('running');
    const run = ++loadRunId;
    const data = window.__cossorter;
    if (data && data.pageInBackground) runBackgroundLoad(data, run);
    else startScrollLoop();
  }

  // Each Load All gets an id; an older run's late continuation (a request that
  // finished after Stop + restart) checks it and bows out instead of stopping
  // the new run.
  let loadRunId = 0;
  // Outcome of the latest Load All, for sibling scripts (the Multi-Account
  // Collector): 'running' | 'ok' | 'stopped' | 'error: <why>'. Mirrors the
  // Tracker's c1s_last_scan_status. A failed load must never read as finished.
  const SCAN_STATUS_KEY = 'cos-sorter-last-scan-status';
  function setScanStatus(v) { try { localStorage.setItem(SCAN_STATUS_KEY, v); } catch (_) {} }

  // A jump that makes the site load more. A hidden tab moves, but its browser never tells the
  // page that it did, and the site waits for that signal. So send it.
  function jumpTo(top) {
    window.scrollTo({ top, behavior: 'instant' });
    if (document.hidden) window.dispatchEvent(new Event('scroll'));
  }

  // Background Load All: fetch the remaining feed pages directly (paced, one
  // at a time — see pageInBackground) instead of scrolling 1000+ tiles into
  // the page. Needs one real next-page request from the site as a template;
  // if none has fired yet, a single scroll makes the site send it.
  async function runBackgroundLoad(data, run) {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const live = () => autoScrolling && run === loadRunId;
    // Waits are bounded by the clock, not by a tick count: in a hidden tab the
    // browser can stretch each timer a lot, and these must still give up in time.
    const waitWhile = async (cond, ms, step) => { const until = Date.now() + ms; while (live() && cond() && Date.now() < until) await wait(step); };
    // A run stopped a moment ago may still be finishing its last request.
    await waitWhile(() => data.isBackgroundRunning(), 35000, 250);
    if (!live()) return;
    if (!data.hasFeedTemplate()) {
      // The site's "load more at the bottom" watcher only exists once its app
      // has started. A Load All right after page load (the Multi-Account
      // Collector does that) used to scroll BEFORE then — measured: no router
      // at the kick, page left at the bottom, no request ever fired. So wait
      // for the app first, give it a beat to attach, then scroll.
      await waitWhile(() => !window.__reactRouterDataRouter, 30000, 250);
      if (!live()) return;
      await wait(1500);
      if (!live()) return;
      jumpTo(document.body.scrollHeight);
      await waitWhile(() => !data.hasFeedTemplate(), 10000, 500);
      if (!live()) return;
      if (!data.hasFeedTemplate()) {
        // One nudge: leave the bottom and come back, so the watcher sees the
        // end of the list arrive again.
        jumpTo(Math.max(0, document.body.scrollHeight - 3 * window.innerHeight));
        await wait(800);
        if (!live()) return;
        jumpTo(document.body.scrollHeight);
        await waitWhile(() => !data.hasFeedTemplate(), 10000, 500);
        if (!live()) return;
      }
      // Let that page land so the cursor we continue from is current.
      await waitWhile(() => data.isBusy(800), 10000, 250);
      if (!live()) return; // a newer run owns the page now — don't move it
      window.scrollTo({ top: savedScrollY, behavior: 'instant' });
      if (!data.hasFeedTemplate()) { console.warn('[COS Sorter] No feed request to copy — falling back to scrolling'); startScrollLoop(); return; }
    }
    setLoadPhase('background');
    const r = await data.pageInBackground((pages) => { if (run === loadRunId) { updateStatusBar(); updateLoadProgress(pages); } });
    if (!live()) return; // Stopped (or superseded by a newer run) — nothing to do here
    if (r.ok) {
      console.log('[COS Sorter] Background load done:', r.pages, 'pages');
      // Extra stores from the event pages. Whatever happens there, the feed was read to the end.
      setLoadPhase('events');
      try { const e = await data.loadEvents(); if (e.pages || e.failed) console.log('[COS Sorter] Event pages:', e.pages, 'read,', e.added, 'stores added,', e.failed, 'failed'); } catch (err) { console.warn('[COS Sorter] Event pages failed:', err); }
      if (!live()) return;
      stopAutoScroll('complete');
    }
    else if (r.reason === 'no template') startScrollLoop();
    else { console.warn('[COS Sorter] Background load stopped after', r.pages, 'pages:', r.reason, '— NOT marking complete'); stopAutoScroll(null, r.reason); }
  }

  // Fallback Load All: jump to the bottom every second so the site's own
  // infinite scroll fetches the next page.
  function startScrollLoop() {
    setLoadPhase('scroll');
    let lastCount = allItems.length, staleChecks = 0, wedgeChecks = 0;
    // Busy = a feed/loader request is in flight or just settled (page still
    // rendering + queuing the next page). While busy, a flat count is NOT
    // staleness — it's a slow backend. Only flat AND idle counts toward done.
    const feedBusy = () => { try { const s = window.__cossorter; return !!(s && s.isBusy && s.isBusy()); } catch (_) { return false; } };
    autoScrollInterval = setInterval(() => {
      // Instant jumps avoid the visual lurching of smooth-scroll while still triggering lazy-load
      jumpTo(document.body.scrollHeight);
      if (allItems.length === lastCount) {
        wedgeChecks++;
        if (feedBusy()) { staleChecks = 0; } // network active — not stale, keep waiting
        else if (++staleChecks >= 5) { stopAutoScroll('complete'); return; }
        // Hard ceiling: no new items for 90s (even "busy" — a hung request never
        // settles). Stop WITHOUT 'complete' so this partial load is never stamped
        // or button-labelled as a finished scan.
        if (wedgeChecks >= 90) { console.warn('[COS Sorter] Load All wedged (no progress 90s) — stopping, NOT marking complete'); stopAutoScroll(null, 'no progress for 90s'); return; }
      } else { staleChecks = 0; wedgeChecks = 0; lastCount = allItems.length; }
      updateStatusBar();
    }, 1000);
  }

  // reason 'complete' = finished; `failure` (text) = gave up early; neither = user Stop.
  function stopAutoScroll(reason, failure) {
    autoScrolling = false;
    if (autoScrollInterval) { clearInterval(autoScrollInterval); autoScrollInterval = null; }
    try { const d = window.__cossorter; if (d && d.stopBackground) d.stopBackground(); } catch (_) {}
    // 'ok-scroll' = finished by the scroll fallback: the end was inferred from a
    // flat count, not confirmed by the feed (the collector counts it as partial).
    setScanStatus(reason === 'complete' ? (loadViaScroll ? 'ok-scroll' : 'ok') : failure ? 'error: ' + failure : 'stopped');
    setLoadPhase(reason === 'complete' ? 'done' : failure ? 'error' : null, failure);
    loadComplete = reason === 'complete';
    syncLoadButton();
    // Restore the user's scroll position — put them back where they started
    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
    // On a fully-loaded feed, heal any merchant renames BEFORE rendering so the
    // favorite stars / sparklines reflect the migrated names.
    // After the scroll fallback the list can be a part only: a store that is missing from it
    // would look renamed.
    if (reason === 'complete' && !loadViaScroll) reconcileRenames();
    renderItems();
    // Bulk load ended either way — run the final (full-feed) alert/trending pass now.
    flushAlertEval();
    if (reason === 'complete') {
      snapshotOffers();
      // Stamp a COMPLETED full Load-All so sibling scripts (the Multi-Account
      // Collector) can tell a finished scan from one still scrolling. Mirrors the
      // Tracker's c1s_last_scan and the Wallet's cos_gcw_last_scan stamps. Only the
      // 'complete' path stamps — a manual Stop / partial load must NOT look done.
      try { localStorage.setItem('cos-sorter-last-scan', String(Date.now())); } catch (_) {}
      console.log('[COS Sorter] Snapshot saved:', allItems.length, 'offers');
    } else if (allItems.length) {
      // Manual Stop with a non-empty feed — record history too so a partial session
      // isn't lost. snapshotOffers() preserves merchants not in the current set and
      // only appends on a real rate change, so it can't drop or zero anyone. (No
      // reconcileRenames here — a partial feed could false-match a rename.)
      snapshotOffers();
      console.log('[COS Sorter] Snapshot saved (manual stop):', allItems.length, 'offers');
    }
  }

  // =============================================
  // FAVORITES: LAUNCH & AUTO-VISIT
  // =============================================
  // Active favorites: favorites that currently have an offer loaded in the page
  // Returns a list of {merchant, domain, href} with one entry per favorite that has a known domain.
  // Uses manualFavDomains as a fallback when the offer isn't present but a domain was captured previously.
  function getFavoriteDomains() {
    const results = [], seen = new Set();
    for (const name of favorites) {
      // Look for matching item in currently-loaded offers
      const item = allItems.find(i => i.merchantName === name && i.domain);
      if (item) {
        if (seen.has(name)) continue;
        seen.add(name);
        results.push({ merchant: name, domain: item.domain, href: item.href || '' });
      }
    }
    return results;
  }

  function getAllDomains() {
    const best = new Map();
    for (const item of allItems) {
      if (!item.domain) continue;
      const ex = best.get(item.domain);
      if (!ex || item.cashbackValue > ex.cashbackValue) best.set(item.domain, { merchant: item.merchantName, domain: item.domain, cashbackValue: item.cashbackValue, href: item.href || '' });
    }
    return [...best.values()].sort((a, b) => b.cashbackValue - a.cashbackValue);
  }

  // Manual favorites: merchant -> domain (for favorites added outside of loaded offers)
  let manualFavDomains = {};
  const WEBSITE = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;

  // A backup file can have been edited by anybody, and Auto-Visit opens these addresses.
  function websitesOnly(map) {
    return Object.fromEntries(Object.entries(map || {}).filter(([, dom]) => typeof dom === 'string' && WEBSITE.test(dom)));
  }

  function loadManualFavDomains() {
    const data = storeGetJSON('cos-sorter-manual-fav-domains', null);
    if (data && typeof data === 'object') manualFavDomains = data;
  }

  function saveManualFavDomains() {
    storeSet('cos-sorter-manual-fav-domains', manualFavDomains);
  }

  function loadKnownDomains() {
    const data = storeGetJSON('cos-sorter-known-domains', null);
    if (data && typeof data === 'object') knownDomains = data;
  }

  function saveKnownDomains() {
    storeSet('cos-sorter-known-domains', knownDomains);
  }

  // All favorites, with domain from any source: active offer OR manual/cached entry
  function getAllFavoriteDomains() {
    const result = [], seen = new Set();
    const missingList = [];
    for (const name of favorites) {
      if (seen.has(name)) continue;
      seen.add(name);
      // Prefer active offer (has href for tracking)
      const item = allItems.find(i => i.merchantName === name && i.domain);
      if (item) {
        result.push({ merchant: name, domain: item.domain, href: item.href || '' });
      } else if (manualFavDomains[name]) {
        result.push({ merchant: name, domain: manualFavDomains[name], href: '' });
      } else {
        missingList.push(name);
      }
    }
    if (missingList.length > 0) console.log('[COS Sorter] Favorites without a domain:', missingList);
    return result;
  }

  function showFavoritesPopover() {
    if (visitInterval) { stopAutoVisit(); return; }
    if (favorites.size === 0) { alert('No favorites yet. Click the ★ of a store in the list, or add one with the \u270E button.'); return; }

    const all = getAllFavoriteDomains();
    if (all.length === 0) {
      alert('None of your favorites have a known website. Click the \u270E button next to Visit favorites and type in a website for each.');
      return;
    }

    const missing = favorites.size - all.length;
    const msg = missing > 0
      ? `Visit ${all.length} favorite site${all.length === 1 ? '' : 's'}?\n\n(${missing} favorite${missing === 1 ? ' has' : 's have'} no website yet. The \u270E button adds one.)`
      : `Visit all ${all.length} favorite site${all.length === 1 ? '' : 's'}?`;
    if (!confirm(visitTracked ? msg + '\n\n' + visitHowNote(all) : msg)) return;

    const btn = document.getElementById('cos-launch-favs-btn');
    const ICON = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
    startAutoVisit(all, (status, idx, total) => {
      if (status === 'start') btn.classList.add('cos-autoscroll-active');
      if (status === 'visiting') btn.innerHTML = `${ICON} ${idx}/${total}`;
      if (status === 'done' || status === 'stopped') { btn.classList.remove('cos-autoscroll-active'); btn.innerHTML = `${ICON} Visit favorites <span id="cos-fav-count">(${favorites.size})</span>`; }
    });
  }

  function showFavoritesEditor() {
    let existing = document.getElementById('cos-fav-editor');
    if (existing) { existing.remove(); return; }
    const panel = document.getElementById('cos-sorter-panel');
    const editor = document.createElement('div');
    editor.id = 'cos-fav-editor';
    editor.className = currentTheme === 'light' ? 'cos-cat-editor cos-cat-editor-light' : 'cos-cat-editor';

    function renderEditorList() {
      const favArr = [...favorites];
      const missingCount = favArr.filter(name => !manualFavDomains[name] && !allItems.find(i => i.merchantName === name && i.domain)).length;
      editor.innerHTML = `
        <div class="cos-cat-editor-header"><span>Edit favorites (${favArr.length})</span><button id="cos-fav-editor-close" title="Close">\u2715</button></div>
        <div class="cos-cat-editor-body">
          ${missingCount > 0 ? `<div class="cos-fav-warning">\u26A0 ${missingCount} favorite${missingCount === 1 ? '' : 's'} without a website. Type it in, so that Visit favorites can open it.</div>` : ''}
          <div class="cos-cat-editor-list">${favArr.map(name => {
            const manualDomain = manualFavDomains[name] || '';
            const offerDomain = allItems.find(i => i.merchantName === name && i.domain)?.domain || '';
            const displayDomain = manualDomain || offerDomain;
            const hasDomain = !!displayDomain;
            return `<div class="cos-cat-editor-row ${hasDomain ? '' : 'cos-fav-row-missing'}">
              <span class="cos-cat-editor-name">${escapeHtml(name)}</span>
              ${hasDomain
                ? `<span class="cos-cat-editor-domains">${escapeHtml(displayDomain)}</span>`
                : `<input class="cos-fav-inline-domain" data-name="${escapeHtml(name)}" placeholder="Its website, like chewy.com" />`}
              <button class="cos-cat-editor-del cos-fav-del" data-name="${escapeHtml(name)}" title="Remove">\u2715</button>
            </div>`;
          }).join('')}${favArr.length === 0 ? '<div style="text-align:center;color:#847e72;padding:20px;font-size:11px">No favorites yet. Click the ★ of a store in the list, or add one below.</div>' : ''}
          </div>
          <div class="cos-fav-add-form">
            <div class="cos-fav-add-row">
              <input id="cos-fav-add-name" placeholder="Store name..." />
              <input id="cos-fav-add-domain" placeholder="Its website, like chewy.com" />
            </div>
            <button id="cos-fav-add-btn">+ Add Favorite</button>
          </div>
        </div>
      `;
      editor.querySelector('#cos-fav-editor-close').addEventListener('click', () => editor.remove());
      editor.querySelectorAll('.cos-fav-del').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.dataset.name;
          favorites.delete(name);
          delete manualFavDomains[name];
          saveFavorites(); saveManualFavDomains(); updateFavCount();
          renderEditorList();
        });
      });
      // Inline domain input for favorites missing a domain
      editor.querySelectorAll('.cos-fav-inline-domain').forEach(inp => {
        const commit = () => {
          const name = inp.dataset.name;
          const val = inp.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*/, '');
          if (!val) return;
          if (!WEBSITE.test(val)) { alert('That doesn\'t look like a valid website (e.g. chewy.com).'); inp.focus(); return; }
          manualFavDomains[name] = val;
          saveManualFavDomains();
          renderEditorList();
        };
        inp.addEventListener('blur', commit);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      });
      editor.querySelector('#cos-fav-add-btn').addEventListener('click', () => {
        const nameInput = editor.querySelector('#cos-fav-add-name');
        const domainInput = editor.querySelector('#cos-fav-add-domain');
        const name = nameInput.value.trim();
        const domain = domainInput.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*/, '');
        if (!name) { alert('Enter the name of a store.'); nameInput.focus(); return; }
        if (!domain) { alert('Enter a website (e.g. chewy.com). Without it, the favorite can\'t be visited.'); domainInput.focus(); return; }
        // Basic sanity check — must look like a domain
        if (!WEBSITE.test(domain)) { alert('That doesn\'t look like a valid website (e.g. chewy.com).'); domainInput.focus(); return; }
        favorites.add(name);
        manualFavDomains[name] = domain;
        saveFavorites(); saveManualFavDomains(); updateFavCount();
        renderEditorList();
      });
    }

    renderEditorList();
    panel.appendChild(editor);
  }

  // =============================================
  // AUTO-VISIT ENGINE
  // =============================================
  function getVisitUrl(d) {
    // Default: open the raw merchant DOMAIN — a passive "view", which (with the
    // Capital One Shopping extension active) is what feeds the targeted offer
    // emails. It never burns the offer's activation window.
    // Settings → "Visit through C1S tracking links": open the offer's own C1S
    // link instead (the same one the → arrow uses; fixHref fills in the
    // __WBCLICKID__ template, so the request is well-formed). C1S then records
    // the click on its side, which is the point in a profile WITHOUT the
    // extension. Whether that nudges more offers is debated, hence a switch.
    // A favorite with no offer loaded has no link and falls back to the domain.
    if (visitTracked && d.href) { const u = fixHref(d.href); if (u) return u; }
    return 'https://' + d.domain;
  }

  // The "how a visit counts" line for the confirm dialogs. Depends on the
  // "Visit through C1S tracking links" setting.
  function visitHowNote(domains) {
    if (!visitTracked) return 'A visit counts only if the Capital One Shopping browser extension is installed and signed in, in this browser profile. The extension reports the visit. This script only opens the tabs.';
    const plain = domains.filter(d => !(d.href && fixHref(d.href))).length;
    return 'The stores open through their offer links (see Settings). Capital One Shopping counts each visit itself, so you don\'t need its extension. The days of each offer start to run with the visit.'
      + (plain > 0 ? ` ${plain} site${plain === 1 ? ' has' : 's have'} no offer link loaded and will open plainly.` : '');
  }

  let activeVisitCallback = null;
  let visitState = 'idle';        // 'idle' | 'dwell' | 'closing' | 'gap'
  let visitDeadline = 0;          // wall-clock ms for the next transition (immune to timer throttling)
  let visitCurrentTab = null;     // the one tab currently being dwelt-on / closed (we keep only ONE open)
  let visitCloseStart = 0;        // when we began trying to close the current tab
  let visitDriver = null;         // heartbeat sources: { worker, interval, audio }

  const VISIT_DWELL_MS = 5000;        // let the page + COS extension register the view
  const VISIT_DWELL_TRACKED_MS = 8000; // a tracking link redirects first (C1S → store); give the chain time to land
  function visitDwellMs() { return visitTracked ? VISIT_DWELL_TRACKED_MS : VISIT_DWELL_MS; }
  const VISIT_CLOSE_GIVEUP_MS = 8000; // a tab that won't close in this long blocks scripted close (e.g. COOP) — leave it, move on
  const VISIT_GAP_MS = 500;           // breath between sites
  const VISIT_TICK_MS = 250;

  // Close + drop every tab Auto-Visit has opened that's still around. Belt-and-
  // suspenders so an unattended run NEVER leaves a pile of tabs to clean up.
  function closeAllVisitTabs() {
    for (const t of visitTabs) { if (t && !t.closed) { try { t.close(); } catch (e) {} } }
    visitTabs = visitTabs.filter(t => t && !t.closed);
  }

  // ── HEARTBEAT ──────────────────────────────────────────────────────────────
  // Opening a visit tab steals focus, backgrounding the Sorter tab; Chrome then
  // throttles its timers and, after ~5 min hidden, FREEZES them to ~once/minute —
  // which is what made Auto-Visit "get stuck". We drive the loop off a heartbeat
  // that survives backgrounding: a Web Worker timer (not frozen the way the page's
  // timers are; may be blocked by the page CSP — fine), and if that's blocked, a
  // silent ultrasonic Web Audio tone so the tab counts as "audible" and Chrome
  // exempts it from intensive throttling. A plain setInterval is the floor.
  // visitTick() is deadline-driven, so firing from any/all sources is harmless.
  function startVisitDrivers() {
    if (visitDriver) return;
    const d = { worker: null, interval: null, audio: null };
    d.interval = setInterval(visitTick, VISIT_TICK_MS);
    let workerOk = false;
    try {
      const src = "var i=null;onmessage=function(e){if(e.data==='go'){if(!i)i=setInterval(function(){postMessage(0)}," + VISIT_TICK_MS + ")}else{if(i){clearInterval(i);i=null}}};";
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
      w.onmessage = visitTick;
      w.postMessage('go');
      d.worker = w; workerOk = true;
    } catch (e) { /* CSP blocked blob workers — fall back to the audio keep-alive */ }
    if (!workerOk) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          const ctx = new AC();
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.frequency.value = 20000;   // ultrasonic — inaudible to humans
          gain.gain.value = 0.0005;      // tiny, but non-zero so the tab counts as audible
          osc.connect(gain); gain.connect(ctx.destination); osc.start();
          if (ctx.state === 'suspended') ctx.resume().catch(() => {}); // allowed — we're inside the button-click gesture
          d.audio = { ctx, osc };
        }
      } catch (e) { /* no audio either — interval + serialization still prevent pile-up */ }
    }
    visitDriver = d;
  }
  function stopVisitDrivers() {
    const d = visitDriver; visitDriver = null;
    if (!d) return;
    try { if (d.interval) clearInterval(d.interval); } catch (e) {}
    try { if (d.worker) { d.worker.postMessage('stop'); d.worker.terminate(); } } catch (e) {}
    try { if (d.audio) { d.audio.osc.stop(); d.audio.ctx.close(); } } catch (e) {}
  }

  function finishVisit(status) {
    closeAllVisitTabs();
    stopVisitDrivers();
    visitInterval = null; visitState = 'idle'; visitCurrentTab = null;
    const cb = activeVisitCallback; activeVisitCallback = null;
    if (cb) cb(status);
  }

  function stopAutoVisit() {
    stopVisitDrivers();
    closeAllVisitTabs();
    visitInterval = null; visitState = 'idle'; visitCurrentTab = null;
    visitTabs = []; visitQueue = []; visitIdx = 0; visitDeadline = 0;
    const cb = activeVisitCallback; activeVisitCallback = null;
    if (cb) cb('stopped');
  }

  function startAutoVisit(domains, onStatus) {
    stopAutoVisit();
    if (domains.length === 0) { if (onStatus) onStatus('empty'); return; }
    visitQueue = [...domains]; visitTabs = []; visitIdx = 0;
    activeVisitCallback = onStatus;
    visitInterval = true; // running flag (also read by toggleAutoVisit / showFavoritesPopover)
    if (onStatus) onStatus('start', 0, domains.length);
    startVisitDrivers();
    openNextVisit(); // first open runs inside the click gesture, so it isn't popup-blocked
  }

  // A page can move the tab that opened it to another address. So the stores are opened by a hidden,
  // empty frame: a store gets hold of that frame only. Cutting the link (opener = null) is no option,
  // because the browser then refuses tab.close(). The frame is made when the Sorter starts: pop-up
  // blocking lets the first visit through only if the frame was there before the click.
  let visitFrameEl = null;
  function visitFrame() {
    if (!visitFrameEl || !visitFrameEl.isConnected) {
      visitFrameEl = document.createElement('iframe');
      visitFrameEl.style.display = 'none';
      document.body.appendChild(visitFrameEl);
    }
    return visitFrameEl.contentWindow;
  }
  // Ready before a click. If it fails, the Sorter's own buttons still have to come up.
  function keepVisitFrame() {
    try { visitFrame(); } catch (e) { /* the next visit tries again */ }
  }

  // Open the next site, dwell, then close it BEFORE moving on. Serialized — only
  // ever one visit tab open at a time, so tabs can never pile up.
  function openNextVisit() {
    closeAllVisitTabs(); // drop ones that have since closed; keep retrying any stubborn opens
    if (visitIdx >= visitQueue.length) { finishVisit('done'); return; }
    const d = visitQueue[visitIdx++];
    if (activeVisitCallback) activeVisitCallback('visiting', visitIdx, visitQueue.length, d);
    let tab = null;
    try { tab = visitFrame().open(getVisitUrl(d), '_blank'); } catch (e) { if (visitFrameEl) { visitFrameEl.remove(); visitFrameEl = null; } }
    if (!tab) {
      // Pop-ups blocked for capitaloneshopping.com — programmatic opens can't
      // proceed, so stop cleanly with a clear message instead of spinning.
      console.warn('[COS Sorter] Pop-up blocked — allow pop-ups for capitaloneshopping.com, then run Auto-Visit again.');
      if (activeVisitCallback) activeVisitCallback('blocked');
      finishVisit('stopped');
      return;
    }
    visitTabs.push(tab);
    visitCurrentTab = tab;
    // Best-effort: pull focus back to the Sorter tab. If Chrome honors it, the
    // merchant loads in the BACKGROUND (the view still registers) and our timers
    // never throttle; if it ignores it, the heartbeat keeps the loop alive anyway.
    try { tab.blur(); } catch (e) {}
    try { window.focus(); } catch (e) {}
    visitState = 'dwell';
    visitDeadline = Date.now() + visitDwellMs();
  }

  // Heartbeat-driven state machine. Deadline-based on the wall clock, so it stays
  // correct no matter how fast or slow the ticks arrive.
  function visitTick() {
    if (!visitInterval) return; // not running
    const now = Date.now();
    if (visitState === 'dwell') {
      if (now >= visitDeadline) { visitState = 'closing'; visitCloseStart = now; }
    } else if (visitState === 'closing') {
      const tab = visitCurrentTab;
      if (!tab || tab.closed) { afterVisitClose(); return; }
      try { tab.close(); } catch (e) {}
      if (tab.closed) { afterVisitClose(); return; }
      if (now - visitCloseStart > VISIT_CLOSE_GIVEUP_MS) {
        // This site severs the opener link (e.g. COOP), so we can't close the tab
        // from here. Leave it (it stays tracked, so Stop / the end-sweep retry it
        // in case it ever becomes closable) and move on — the run must never freeze.
        console.warn('[COS Sorter] A visit tab blocks scripted close — leaving it open and continuing.');
        if (activeVisitCallback) activeVisitCallback('noclose');
        afterVisitClose();
      }
    } else if (visitState === 'gap') {
      if (now >= visitDeadline) openNextVisit();
    }
  }

  function afterVisitClose() {
    visitCurrentTab = null;
    visitTabs = visitTabs.filter(t => t && !t.closed); // keep stubborn (still-open) ones tracked, only drop closed
    try { window.focus(); } catch (e) {}
    visitState = 'gap';
    visitDeadline = Date.now() + VISIT_GAP_MS;
  }

  function toggleAutoVisit() {
    const btn = document.getElementById('cos-auto-visit-btn');
    const ICON_CLOCK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
    const ICON_STOP = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12"/></svg>`;

    if (visitInterval) { stopAutoVisit(); btn.classList.remove('cos-autoscroll-active'); btn.innerHTML = `${ICON_CLOCK} Auto-Visit`; return; }

    const favDomains = getFavoriteDomains(), allDomains = getAllDomains();
    const favSet = new Set(favDomains.map(d => d.domain));
    const domains = [...favDomains, ...allDomains.filter(d => !favSet.has(d.domain))];

    // Always confirm: the visit only counts if the C1S browser extension is in
    // this Chrome profile (the extension, not this script, records the visit),
    // and big runs (favorites + EVERY loaded offer's domain) can take a while.
    if (domains.length) {
      const mins = Math.max(1, Math.round(domains.length * (visitDwellMs() + 1000) / 60000));
      const what = domains.length > 25 ? `\n\nThese are your favorites and every store in the list.` : '';
      if (!confirm(`Auto-Visit opens ${domains.length} store website${domains.length === 1 ? '' : 's'} and closes ${domains.length === 1 ? 'it' : 'them'} again, one at a time. That takes about ${mins} min. It buys nothing, and you can stop it with the same button.${what}\n\n${visitHowNote(domains)} Continue?`)) return;
    }

    startAutoVisit(domains, (status, idx, total) => {
      if (status === 'empty') { alert('There is no store to visit yet. Press Load All first.'); return; }
      if (status === 'start') { btn.classList.add('cos-autoscroll-active'); }
      if (status === 'visiting') { btn.innerHTML = `${ICON_STOP} Visiting ${idx}/${total}`; }
      if (status === 'blocked') { alert('Pop-ups are blocked for capitaloneshopping.com.\n\nAllow pop-ups for this site (click the icon in the address bar), then run Auto-Visit again.'); }
      if (status === 'done') { btn.classList.remove('cos-autoscroll-active'); btn.innerHTML = `${ICON_CLOCK} Visits finished \u2713`; btn.title = visitTracked ? 'All stores were opened through their offer links.' : 'All stores were opened. The Capital One Shopping extension decides if a visit counted.'; setTimeout(() => { btn.innerHTML = `${ICON_CLOCK} Auto-Visit`; btn.title = AUTO_VISIT_TIP; }, 3000); }
      if (status === 'stopped') { btn.classList.remove('cos-autoscroll-active'); btn.innerHTML = `${ICON_CLOCK} Auto-Visit`; }
    });
  }


  // =============================================
  // INIT
  // =============================================
  // =============================================
  // UPDATE NOTICE — one toast per new version, per browser profile
  // =============================================
  // Compares the running version with the last one seen here. A fresh install
  // just records the version (nothing was "updated"). The notice is consumed
  // only when it is actually shown: a tab that loads in the background waits
  // for the next time it becomes visible, so an unattended reload can't eat it.
  const SEEN_VERSION_KEY = 'cos-sorter-seen-version';
  // Optional one-liner about what's new in THIS version; set to '' when there's nothing to say.
  const SORTER_UPDATE_NOTE = 'Point at a button and it says what it does.';
  function announceUpdate() {
    const seen = storeGetString(SEEN_VERSION_KEY, '');
    if (seen === SORTER_VERSION) return;
    if (!seen) { storeSet(SEEN_VERSION_KEY, SORTER_VERSION); return; }
    const show = () => {
      if (storeGetString(SEEN_VERSION_KEY, '') === SORTER_VERSION) return; // another tab showed it meanwhile
      storeSet(SEEN_VERSION_KEY, SORTER_VERSION);
      showToast(`Offer Sorter updated to v${SORTER_VERSION}.` + (SORTER_UPDATE_NOTE ? ' ' + SORTER_UPDATE_NOTE : ''), null, 8000);
    };
    if (document.visibilityState === 'visible') { setTimeout(show, 1500); return; }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      setTimeout(show, 800);
    };
    document.addEventListener('visibilitychange', onVisible);
  }

  function init() {
    currentTheme = storeGetString('cos-sorter-theme', 'dark');
    loadFavorites();
    loadManualFavDomains();
    loadKnownDomains();
    loadOfferHistory();
    loadPersistFilters();
    loadFavsOnTop();
    loadSingleColumn();
    loadDollarFirst();
    loadMergedView();
    loadAlerts();
    loadHistorySeries();
    loadUiPrefs();
    loadVisitTracked();
    createToggleButton();
    createPanel();
    keepVisitFrame();
    applyTheme();
    applyUiPrefs();
    applyColumnMode();
    applySectionOrder();
    updateFavCount();
    updateAlertCount();
    installFabPositioning();
    installPublicApi();
    announceUpdate();
    // Last-resort safety net: if the Sorter tab is ever closed/reloaded mid-run,
    // sweep any Auto-Visit tabs still open so nothing is left behind.
    window.addEventListener('beforeunload', () => { try { closeAllVisitTabs(); } catch(e) {} });
    // Shared account-check switch: react when it flips in this document (event
    // from either script's setAcctCheck) or in another tab (storage event).
    const onAcctCheckChanged = () => {
      checkAccountFlags(false);
      // keep an open Settings overlay honest when the Tracker flipped it
      const sw = document.querySelector('#cos-settings-editor .cos-settings-row[data-setting="acct"] .cos-toggle');
      if (sw) sw.classList.toggle('cos-toggle-on', isAcctCheckOn());
    };
    window.addEventListener(ACCT_CHECK_EVENT, onAcctCheckChanged);
    window.addEventListener('storage', (e) => { if (e.key === ACCT_CHECK_KEY) onAcctCheckChanged(); });
    // Account review/bank-link status chip: cached answer now, a fresh check
    // a few seconds after load (once per page load, and only when the saved
    // answer is over 6h old — see fetchAccountFlags).
    setTimeout(() => { checkAccountFlags(false); }, 4000);
    // Apply saved panel visibility (default: open for new users)
    const shouldBeVisible = loadPanelVisible();
    if (shouldBeVisible) {
      // Panel was created hidden by default — open it via togglePanel which handles rendering/state
      togglePanel();
    }

    // Auto-load after the Load All button's cross-page redirect to home: open
    // the panel and start the loader once the feed has had a moment to buffer.
    try {
      if (sessionStorage.getItem(AUTO_LOAD_FLAG)) {
        sessionStorage.removeItem(AUTO_LOAD_FLAG);
        if (onHomePage()) {
          if (!panelVisible) togglePanel();
          setTimeout(() => { if (!autoScrolling && !loadAllTriggered) startAutoScroll(); }, 800);
        }
      }
    } catch (_) {}

    console.log('[COS Sorter] v' + SORTER_VERSION + ' initialized | favorites:', favorites.size, '| history:', Object.keys(previousHistory).length, '| panel:', panelVisible ? 'open' : 'closed');
    watchForRemoval();
  }

  // Public API for sibling-script coordination. Mirrors the surface that
  // cos-rewards-redemption-list exposes via window.__cosRRL. Sibling scripts
  // can detect/close this panel via the API instead of poking the DOM directly.
  function installPublicApi() {
    window.__cosSorter = {
      isPanelOpen: () => panelVisible,
      openPanel: () => { if (!panelVisible) togglePanel(); },
      closePanel: () => { if (panelVisible) togglePanel(); },
      togglePanel: () => togglePanel(),
      // Start-or-continue, never a toggle: a sibling re-kicking a load that's
      // already running must not STOP it (the panel button still toggles).
      loadAll: () => { if (!autoScrolling) requestLoadAll(); },
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUI);
  } else {
    bootUI();
  }
})();
/* <<< cos-sorter.user.js */
})({ script: {"name":"C1S — Offer Sorter","version":"1.20.3"} }, true);
  });

  start("tracker", "Rewards Tracker", "__crtTracker", false, () => {
(function (GM_info, COS_APPS_BUNDLE) {
/* >>> cos-rewards-tracker.user.js 1.15.2 */
(function () {
  'use strict';
  if (window.__cosApps && typeof COS_APPS_BUNDLE === 'undefined') return; // COS Apps already runs this app

  // ─── Config ──────────────────────────────────────────────────────
  const KEYS = {
    SNAPS:    'c1s_snaps_v6',
    LOG:      'c1s_log_v6',
    LEDGER:   'c1s_ledger_v1',
    MIGRATED: 'c1s_ledger_migrated',
    IDS_V2:   'c1s_ledger_ids_v2',
    OPTS:     'c1s_opts_v6',
    WIDTH:    'c1s_panel_width',
    COLS:     'c1s_visible_cols',
    WATCH:    'c1s_trip_watch',
  };
  const DEFAULTS = { theme: 'dark', eligibleOnly: false, hidePaidPayouts: true };

  const PAYOUT_SOON_DAYS   = 7;    // payout countdown shows the accent pill within this window
  const FOLLOWUP_SOON_DAYS = 3;    // trip-watch follow-up flagged "soon" within this window

  // localStorage meters in UTF-16 code units, so a ~10 MB origin quota is really
  // ~5.1M CHARACTERS. Every budget below is therefore in chars, matching what
  // String.length reports — no byte conversion anywhere.
  const KB = 1024;
  const STORAGE_QUOTA_MB = 5;                    // ~5.1M chars, the whole origin
  const STORAGE_QUOTA_KB = STORAGE_QUOTA_MB * KB;

  // The quota is PER-ORIGIN and shared with the other COS userscripts on this
  // domain (sorter history alone runs ~450 KB) plus the site's own storage, so we
  // deliberately claim well under the ceiling and leave the rest as headroom.
  //
  // Durability tiers, in the order space is sacrificed. reclaimSpace() is the one
  // place that enforces this, and every quota-pressured write goes through it:
  //   1. older snapshots — a rolling cache. Rebuildable by scanning; shed first.
  //   2. the NEWEST snapshot — not cache: it is compare()'s baseline, and without
  //      it the next scan records no diff at all. Shed only as a last resort.
  //   3. change log — the permanent record of what CHANGED. Trimmed only once
  //      every snapshot is gone, and never silently (the user gets a toast).
  //   4. ledger — every trip ever seen. NEVER pruned; outranks all of the above.
  //
  // Only SNAPS has a trimming budget. The log deliberately has none: "keep every
  // change forever" is the point of this tool, so it grows until the ORIGIN is
  // genuinely full and is trimmed only after there is nothing left to shed.
  // LOG_WARN_AT is an advisory threshold for the Settings meter, never a trigger.
  const BUDGET      = { SNAPS: 800 * KB };   // ~6 full snapshots at ~136 KB each
  const LOG_WARN_AT = 1500 * KB;             // ~1100 change entries at ~1.3 KB each
  const MIN_SNAPS   = 2;  // compare() needs a baseline, findRegressions() needs two

  // ─── Storage ─────────────────────────────────────────────────────
  // Every write here is quota-aware. A bare setItem throws QuotaExceededError
  // once the origin fills, and that throw used to abort the whole scan — losing
  // the capture outright. Writes now shed expendable data and retry instead, so
  // the worst case is "older history trimmed", never "this scan was lost".
  // Deliberately NOT gated on `instanceof DOMException`: that fails across realms
  // (a userscript sandbox is one), and some engines throw a plain Error here. A
  // rethrow would abort the scan — the exact failure this rework exists to remove.
  const isQuotaError = (e) =>
    !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);

  const store = {
    get(k, fb = null) {
      try { return JSON.parse(localStorage.getItem(k)) ?? fb; }
      catch { return fb; }
    },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
    /** setItem that reports quota exhaustion instead of throwing. */
    trySet(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; }
      catch (e) { if (isQuotaError(e)) return false; throw e; }
    },
    /** Size of one key's stored value, in the UTF-16 chars localStorage meters. */
    chars: (k) => (localStorage.getItem(k) || '').length,
  };

  /** Total chars held by EVERY key on this origin — the number the quota is actually against. */
  function originChars() {
    let n = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      n += k.length + store.chars(k);
    }
    return n;
  }

  const getSnaps  = () => store.get(KEYS.SNAPS, []);
  const getLog    = () => store.get(KEYS.LOG, []);
  const getLedger = () => store.get(KEYS.LEDGER, {});
  const getOpts   = () => store.get(KEYS.OPTS, { ...DEFAULTS });
  const getWidth  = () => store.get(KEYS.WIDTH, 975);

  /**
   * Legacy snapshots referenced their trip source by POSITION, which any
   * truncation silently invalidates. Rewrite those to the ts-keyed form (or
   * inline the trips if the target is already gone) so pruning can't strand them.
   */
  function normalizeRefs(a) {
    for (const s of a) {
      if (typeof s.tripsRef !== 'number') continue;
      const target = a[s.tripsRef];
      if (target?.ts) s.tripsRef = target.ts;
      else { s.trips = resolveTrips(s, a); delete s.tripsRef; }
    }
    return a;
  }

  /**
   * Drop the oldest snapshot, keeping survivors that referenced its trips alive.
   *
   * Several consecutive stats-only snapshots normally share ONE tripsRef target,
   * so inlining into each of them would write a ~136 KB trip array per survivor
   * and make a prune INCREASE storage. Inline once into the oldest orphan, then
   * re-point the rest at it.
   */
  function dropOldestSnap(a) {
    if (a.length <= 1) return [];
    const gone = a[0].ts;
    const kept = a.slice(1);
    const orphans = kept.filter((s) => s.tripsRef === gone && !s.trips?.length);
    if (orphans.length) {
      const host = orphans[0];
      host.trips = resolveTrips(host, a);   // resolve against the PRE-drop array
      delete host.tripsRef;
      for (const s of orphans.slice(1)) s.tripsRef = host.ts;
    }
    return kept;
  }

  /**
   * Free space by shedding the LOWEST-priority store, one step at a time.
   * The single place the durability tier order is enforced.
   *
   * By default this STOPS at the last snapshot: it is compare()'s baseline, and
   * discarding it means the next scan detects no changes at all — silently losing
   * the very history the log exists to keep. `sacrificeBaseline` overrides that,
   * and callers use it only when the alternative is losing already-recorded data.
   * Returns false once there is nothing left it is willing to shed.
   */
  function reclaimSpace(sacrificeBaseline = false) {
    let snaps = normalizeRefs(getSnaps());
    // Keep shedding on write failure rather than returning false: a failed write
    // means "this array still doesn't fit", NOT "nothing left to shed". Reporting
    // false there made callers start deleting change entries while snapshots still
    // held hundreds of KB.
    while (snaps.length > 1) {
      snaps = dropOldestSnap(snaps);
      if (store.trySet(KEYS.SNAPS, snaps)) return true;
    }
    if (snaps.length === 1 && sacrificeBaseline) return store.trySet(KEYS.SNAPS, []);
    return false;
  }

  /**
   * Drop oldest entries until `arr` fits `budget`, in a few passes rather than
   * one-by-one. `floor` is the length it will never trim below, so a bulk write
   * cannot blow straight past MIN_SNAPS on a single averaged estimate.
   * May exit still over budget (guard exhausted, or floor reached); callers must
   * treat the budget as advisory and rely on the write itself for correctness.
   */
  function trimToBudget(arr, budget, dropOne, floor = 1) {
    let dropped = 0;
    for (let guard = 0; guard < 64 && arr.length > floor; guard++) {
      const size = JSON.stringify(arr).length;
      if (size <= budget) break;
      // Estimate how many to shed from the average entry size instead of
      // re-serialising the whole store per removal.
      const need = Math.max(1, Math.ceil((size - budget) / (size / arr.length)));
      const cut  = Math.min(need, arr.length - floor);
      if (cut <= 0) break;
      for (let i = 0; i < cut; i++) arr = dropOne(arr);
      dropped += cut;
    }
    return { arr, dropped };
  }

  /**
   * Persist snapshots — the disposable tier. Sheds oldest against the soft budget,
   * then against real quota pressure.
   *
   * `ok: false` means the write never landed. Snapshots are never emptied on
   * purpose: the newest one is compare()'s baseline, and without it the next scan
   * detects no changes at all — which would lose exactly what the user cares about.
   */
  function putSnaps(a) {
    let arr = normalizeRefs(a.slice());
    let dropped = 0;
    // MIN_SNAPS floors the soft budget; hard quota pressure below may go lower.
    ({ arr, dropped } = trimToBudget(arr, BUDGET.SNAPS, dropOldestSnap, MIN_SNAPS));
    while (true) {
      if (store.trySet(KEYS.SNAPS, arr)) return { dropped, ok: true };
      if (arr.length > 1) { arr = dropOldestSnap(arr); dropped++; continue; }
      return { dropped, ok: false };
    }
  }

  /**
   * Persist the change log — the permanent record of what changed, and the whole
   * point of this tool.
   *
   * It has NO soft budget: trimming recorded history merely because the log grew
   * large would violate the one guarantee this store makes. It grows until the
   * origin is genuinely full, then sheds every snapshot — the baseline included,
   * since losing one future diff beats erasing past ones — and only trims itself
   * when there is nothing else left.
   *
   * Returns `{dropped, ok}`. `ok: false` means the newest change was NOT saved;
   * callers must surface that rather than reporting a clean scan.
   */
  function putLog(a) {
    let arr = a.slice();
    let dropped = 0;
    while (true) {
      if (store.trySet(KEYS.LOG, arr)) return { dropped, ok: true };
      if (reclaimSpace()) continue;              // older snapshots go first
      if (reclaimSpace(true)) continue;          // then the baseline snapshot
      if (arr.length <= 1) return { dropped, ok: false };
      // Shed a QUARTER per attempt, not one entry. Every retry re-serialises the
      // whole log, so one-at-a-time is quadratic — at the ~5M-char ceiling that
      // was a multi-second main-thread freeze on every scan.
      const cut = Math.max(1, Math.ceil(arr.length / 4));
      arr = arr.slice(cut);
      dropped += cut;
    }
  }

  /**
   * Fold a completed scan into the permanent trip ledger — the one store that is
   * never pruned. Snapshots are a rolling cache and the log is budgeted; this is
   * what makes "every trip ever seen" durable, including trips COS later drops
   * from the portal (they stay, flagged `gone`).
   *
   * `complete` MUST be false for partial reads — a page-0-only scan would
   * otherwise flag every unlisted trip as removed.
   */
  function updateLedger(trips, ts, complete) {
    const led = getLedger();
    foldIntoLedger(led, trips, ts, complete);
    return persistLedger(led);
  }

  /**
   * Pure in-memory fold, so callers can batch many scans into one write.
   *
   * Folds are NOT always chronological — importing an older archive, or the
   * backfill running over an already-populated ledger, replays old observations.
   * An older row must therefore never overwrite newer state: doing so would
   * resurrect a removed trip (clearing gone/goneAt) and revert its status and
   * amounts to the stale values, permanently, since nothing revisits a gone trip.
   */
  function foldIntoLedger(led, trips, ts, complete) {
    const seen = new Set();
    for (const t of trips) {
      seen.add(t._id);
      const prev = led[t._id];
      if (!prev) { led[t._id] = { ...t, firstSeen: ts, lastSeen: ts, gone: false }; continue; }

      // firstSeen only ever moves backwards.
      const first = prev.firstSeen && prev.firstSeen < ts ? prev.firstSeen : ts;
      // A removal is newer knowledge than any sighting at or before it: an
      // archive replaying an observation from before goneAt (even the trip's
      // own last sighting, same ts) must not resurrect it — e.g. a retired
      // pre-1.11.1 key whose twins now carry ids. It may still extend lastSeen.
      if (prev.gone && prev.goneAt && ts <= prev.goneAt) {
        led[t._id] = prev.lastSeen && prev.lastSeen >= ts
          ? { ...prev, firstSeen: first }
          : { ...t, firstSeen: first, lastSeen: ts, gone: true, goneAt: prev.goneAt };
        continue;
      }
      if (prev.lastSeen && prev.lastSeen > ts) {
        // Stale observation: keep the newer payload, only widen firstSeen.
        prev.firstSeen = first;
        continue;
      }
      // This observation is the newest — it owns the payload and clears gone.
      led[t._id] = { ...t, firstSeen: first, lastSeen: ts, gone: false };
    }
    if (!complete) return;
    for (const [id, e] of Object.entries(led)) {
      // Only a scan at or after the trip's last sighting can declare it removed.
      if (!seen.has(id) && !e.gone && !(e.lastSeen > ts)) { e.gone = true; e.goneAt = ts; }
    }
  }

  /**
   * Write the ledger, shedding snapshots one at a time until it fits. Trading
   * snapshots for the ledger is always a strict win — the ledger is a superset of
   * every trip those snapshots held.
   * Returns false only if the origin cannot hold the ledger even with no
   * snapshots left, which callers must treat as real data loss, not a trim.
   */
  function persistLedger(led) {
    if (store.trySet(KEYS.LEDGER, led)) return true;
    while (reclaimSpace()) {
      if (store.trySet(KEYS.LEDGER, led)) return true;
    }
    // Preserve the baseline before spending it: if the ledger still will not fit
    // afterwards, the snapshot was destroyed for nothing and — unlike the
    // migration path — updateLedger has no restore of its own.
    const baseline = localStorage.getItem(KEYS.SNAPS);
    if (reclaimSpace(true) && store.trySet(KEYS.LEDGER, led)) return true;

    // The log has no size cap, so it can grow until the ledger — the top tier —
    // can never be written again, starving the permanent record. Trim its oldest
    // entries as the true last resort. _ledgerTrimmedLog lets the caller warn.
    const log = getLog();
    if (log.length > 1) {
      let arr = log, dropped = 0;
      while (arr.length > 1) {
        const cut = Math.max(1, Math.ceil(arr.length / 4));
        arr = arr.slice(cut); dropped += cut;
        if (store.trySet(KEYS.LOG, arr) && store.trySet(KEYS.LEDGER, led)) {
          persistLedger._trimmedLog = dropped;
          return true;
        }
      }
    }
    if (baseline !== null) { try { localStorage.setItem(KEYS.SNAPS, baseline); } catch (_) {} }
    return false;
  }

  /**
   * One-time migration. The ledger arrived in v1.11.0; before it, snapshots WERE
   * the archive. From now on snapshots are a pruned cache, so fold the existing
   * history in before anything trims it — otherwise trips COS has already removed,
   * which survive only in old snapshots, would be lost on the very next scan.
   *
   * Folds oldest-to-newest in memory and writes ONCE: a per-snapshot write would
   * hit the full origin, and its shed-snapshots fallback would delete the
   * snapshots still waiting to be read.
   *
   * Gated on an explicit MIGRATED marker rather than "is the ledger empty", so a
   * failed write retries on the next load instead of being mistaken for done, and
   * so one ordinary scan can't mark the migration complete.
   *
   * Returns the trip count, or -1 if the ledger could not be persisted.
   */
  function backfillLedger() {
    if (store.get(KEYS.MIGRATED, false)) return 0;
    const snaps = getSnaps();
    if (!snaps.length) { store.trySet(KEYS.MIGRATED, true); return 0; }
    const led = getLedger();
    for (const s of snaps) {
      const trips = dedupTrips(resolveTrips(s, snaps));
      // `complete: false` throughout — an old snapshot omitting a trip proves
      // nothing about removal, and these may predate full-pagination scans.
      if (trips.length) foldIntoLedger(led, trips, s.ts, false);
    }
    const n = Object.keys(led).length;
    if (!n) { store.trySet(KEYS.MIGRATED, true); return 0; }
    // Only claim the migration once the ledger is durably on disk. persistLedger
    // sheds snapshots to make room, which is fine WHEN IT SUCCEEDS — everything
    // they held is in `led`. When it fails, those snapshots are the only remaining
    // copy and the next attempt needs to read them again, so put them back before
    // giving up. Without this, one failed migration empties the snapshots, the
    // retry finds nothing to fold, and it marks itself done having lost the lot.
    if (!persistLedger(led)) {
      // Restore RAW, not through putSnaps: these snapshots predate BUDGET.SNAPS and
      // are currently the only copy of their trips. Budget-pruning them here would
      // destroy most of the archive the next attempt still has to read — the exact
      // second-order loss this branch exists to prevent. Fall back to a budgeted
      // write only if the raw restore itself cannot fit.
      if (!store.trySet(KEYS.SNAPS, snaps)) putSnaps(snaps);
      return -1;
    }
    // A failed marker write would re-run the whole migration and re-toast on every
    // load; the fold is idempotent, so report success only once it is recorded.
    if (!store.trySet(KEYS.MIGRATED, true)) return 0;
    return n;
  }

  /**
   * v1.11.1 moved id-less rows from tripKey's bare `~` composite to a content
   * id (canonTripId). Rename existing ledger entries once, so their history
   * carries over instead of every such trip reading as removed + re-added.
   * Same retry contract as backfillLedger: the marker is set only after the
   * renamed ledger is durably written.
   */
  function migrateLedgerIds() {
    if (store.get(KEYS.IDS_V2, false)) return;
    // persistLedger may shed snapshots. That is only safe once backfillLedger
    // has folded them all in; until then they are the only copy of that history.
    if (!store.get(KEYS.MIGRATED, false)) return;
    const led = getLedger();
    const out = {};
    let changed = false;
    for (const [id, e] of Object.entries(led)) {
      const nid = storedTripId({ ...e, _id: id });
      if (nid !== id) changed = true;
      const prev = out[nid];
      if (!prev) { out[nid] = { ...e, _id: nid }; continue; }
      // Two old keys landing on one id (not expected): newest payload wins,
      // earliest firstSeen survives, and a removal stands unless some sighting
      // is later than it (same rule as foldIntoLedger).
      const first = [prev.firstSeen, e.firstSeen].filter(Boolean).sort()[0];
      const newer = (e.lastSeen || '') > (prev.lastSeen || '') ? e : prev;
      const goneAt = [prev, e].filter((x) => x.gone && x.goneAt).map((x) => x.goneAt).sort().at(-1) || null;
      const gone = !!goneAt && goneAt >= (newer.lastSeen || '');
      out[nid] = { ...newer, _id: nid, firstSeen: first, gone, ...(gone ? { goneAt } : { goneAt: undefined }) };
    }
    if (changed && !persistLedger(out)) return; // storage full — retry next load
    store.trySet(KEYS.IDS_V2, true);
  }

  /**
   * Build the snapshot array to persist after an import.
   * `stored` must come from storage, NOT from the pre-import merge: shedding
   * repairs survivors' tripsRef (inlining or re-pointing them), so a pre-shed
   * copy carries refs that no longer resolve — a survivor that read 20 trips
   * would silently read 0, breaking the compare baseline.
   */
  function mergeForImport(stored, incoming) {
    const storedTs = new Set(stored.map((s) => s.ts));
    return [...stored, ...incoming.filter((s) => !storedTs.has(s.ts))]
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }

  /**
   * Report what a write had to shed. Trimming snapshots is routine — they're a
   * rebuildable cache. Trimming the log means permanent change history was
   * sacrificed to fit the origin, so it gets a loud warning and an export nudge
   * rather than disappearing quietly.
   * The toast element is a singleton whose text is replaced, so the severe case
   * is queued behind the caller's own toast instead of overwriting it.
   */
  /**
   * Downgrade a scan's health status when a durable write failed. The collector
   * reads c1s_last_scan_status to decide whether an account's data is trustworthy,
   * so reporting 'ok' after a lost ledger or change entry would push stale data
   * under a fresh lastSync — the silent-staleness hole the RR7 migration exposed.
   */
  function writeStatus(base, { ledgerOk = true, log, snaps, snapsOptional = false } = {}) {
    // A partial-read base must survive the downgrade — the collector needs both
    // signals, and replacing it would hide that the scan was short.
    const suffix = base && base !== 'ok' ? ` (${base})` : '';
    if (!ledgerOk)      return `error: trip ledger not saved — storage full${suffix}`;
    if (log && !log.ok) return `error: change log not saved — storage full${suffix}`;
    if (log?.dropped)   return `error: storage full — ${log.dropped} old change entries deleted${suffix}`;
    // `snapsOptional`: on the no-changes path the only unsaved thing is a cosmetic
    // lastChecked stamp. Nothing was lost, so it must not mark the account untrusted.
    if (snaps && !snaps.ok && !snapsOptional) return `error: snapshot not saved — storage full${suffix}`;
    return base;
  }

  const NOT_SAVED = 'This snapshot was not saved: the storage of the browser for this site is full';
  function warnIfPruned({ snaps, log, ledgerOk = true, ledgerAte = 0 }) {
    // Ordered by severity — only the worst gets said, since the toast is a
    // singleton and a stacked queue would just overwrite itself.
    const later = (msg, kind) => setTimeout(() => toast(msg, kind), 4200);

    if (!ledgerOk) {
      return later('⚠️ Trip ledger could NOT be saved — storage is full. ' +
        'Export → Trip ledger now, then use Delete Snapshots to free space.', 'error');
    }
    if (log && !log.ok) {
      return later('⚠️ This scan\'s changes could NOT be saved — storage is full. ' +
        'Export → Change history, then Delete Snapshots.', 'error');
    }
    if (ledgerAte > 0) {
      return later(`⚠️ Storage full — ${ledgerAte} oldest change ` +
        `${ledgerAte === 1 ? 'entry was' : 'entries were'} deleted to keep the trip ledger. ` +
        `Export → Change history to keep a copy.`, 'error');
    }
    if (log?.dropped > 0) {
      return later(`⚠️ Storage full — ${log.dropped} oldest change ` +
        `${log.dropped === 1 ? 'entry' : 'entries'} deleted. Export → Change history to keep a copy.`, 'error');
    }
    if (snaps && !snaps.ok) {
      return later('⚠️ Snapshot could not be saved — storage is full. ' +
        'Changes and the trip ledger are safe.', 'warning');
    }
    if (snaps?.dropped > 0) {
      return later(`Trimmed ${snaps.dropped} old snapshot${snaps.dropped === 1 ? '' : 's'} ` +
        `to stay within storage. Changes and the trip ledger are untouched.`, 'info');
    }
  }
  const putOpts  = (o) => store.set(KEYS.OPTS, o);
  const putWidth = (w) => store.set(KEYS.WIDTH, w);
  const getWatch = () => store.get(KEYS.WATCH, []);
  const putWatch = (a) => store.set(KEYS.WATCH, a);

  const DEFAULT_COLS = ['status','vendor','purchaseAmount','rewardsAmount','rate','couponsSavings','createdAt','payoutAt'];
  const getCols = () => store.get(KEYS.COLS, DEFAULT_COLS);
  const putCols = (a) => store.set(KEYS.COLS, a);

  // ─── Utilities ───────────────────────────────────────────────────

  // ── Canonical brand identity — KEEP IDENTICAL across all COS scripts ──
  // A brand's key is its domain when known, else a slug of its name — the same
  // identity the dashboard's brandKey and the collector use to join a
  // brand across accounts. Domain wins, so a feed RENAME never changes the key.
  // If you edit this, update the copy in every cos-*.user.js + collector.user.js.
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const brandKey = (domain, name) => (domain ? String(domain).toLowerCase().trim() : slug(name));

  /** Build a stable composite key for a trip, handling null orderId/tripId (coupon-only trips). */
  function tripKey(t) {
    if (t.orderId && t.tripId) return `${t.orderId}|${t.tripId}`;
    // Coupon-only rows have null order/trip ids. The site's own row id (live
    // since RR7) is stable where the legacy composite is not — couponsSavings
    // can be adjusted, which used to re-register the row as removed + added.
    if (t.id) return `id:${t.id}`;
    return `~${t.vendor}|${t.domain}|${t.createdAt}|${t.couponsSavings}`;
  }

  // Id-less rows (referral credits, adjustments, coupon-only trips — no
  // id/orderId/tripId since RR7) used to be keyed by tripKey's `~` composite,
  // which two DIFFERENT rows can share, e.g. a $0 and an $80 referral credit
  // stamped in the same batch. Keeping only the first of a key made the
  // survivor depend on the site's row order, so the change log flip-flopped
  // "$0 → $80 → $0" scan after scan.
  //
  // Such rows have no identity the site vouches for, so any rule that decides
  // which row "continued" (by position, by remembered suffix, by partial label,
  // or by falling back to the bare composite when a twin vanishes) can hand one
  // row's history to another. Their id is therefore ALWAYS their full content,
  // twin or not: an id-less row that changes in any way reads as removed +
  // added — honest, never a transfer. Rows the site identifies are untouched.
  const TRIP_SIG_FIELDS = ['status', 'vendor', 'domain', 'purchaseAmount', 'rewardsAmount', 'couponsSavings', 'createdAt', 'payoutAt', 'payoutGroupingName'];
  const tripSig = (t) => JSON.stringify(TRIP_SIG_FIELDS.map((f) => t[f] ?? null));
  // 2×32-bit djb2 variants → 64 bits, so two different rows sharing a composite
  // effectively never hash alike.
  const sigHash = (s) => {
    let a = 5381, b = 52711;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
    return a.toString(36) + b.toString(36);
  };

  /** A trip's canonical identity: tripKey for rows the site identifies, full content for id-less rows. */
  function canonTripId(t) {
    const k = tripKey(t);
    return k.startsWith('~') ? `${k}|h=${sigHash(tripSig(t))}` : k;
  }

  /** Id for a STORED trip: legacy fallback ids (`null|null`, bare pre-1.11.1
   *  `~` composite, or none) are re-derived; anything else is kept as stored —
   *  an imported/sparse row may lack the fields that would rebuild its `id:x`
   *  or `order|trip` anchor, and re-deriving it would merge distinct trips. */
  function storedTripId(t) {
    const id = t._id;
    const legacy = !id || id === 'null|null' || (id.startsWith('~') && !id.includes('|h='));
    return legacy ? canonTripId(t) : id;
  }

  /** Deduplicate trips by canonical id (older snapshots: pagination dupes, legacy
   *  `null|null` / bare-composite ids). Never mutates the stored objects. Rows
   *  with an identical id-less content are indistinguishable from a pagination
   *  re-delivery and collapse — a known limit with no cheap provenance signal. */
  function dedupTrips(trips) {
    const seen = new Map();
    let changed = false;
    for (const t of trips) {
      const id = storedTripId(t);
      if (seen.has(id)) { changed = true; continue; }
      if (id !== t._id) changed = true;
      seen.set(id, id === t._id ? t : { ...t, _id: id });
    }
    return changed ? [...seen.values()] : trips;
  }

  /** Resolve trips for a snapshot, following tripsRef if present. */
  function resolveTrips(snap, snaps) {
    if (!snap) return [];
    let s = snap;
    const visited = new Set();
    while (s.tripsRef !== undefined && !s.trips?.length) {
      const ref = s.tripsRef;
      if (visited.has(ref)) return [];
      visited.add(ref);
      // Current format: ts-keyed (string) ref, resolved by lookup so it stays
      // valid even after the snaps array is truncated or re-sorted. Legacy
      // format: a numeric positional index.
      const next = typeof ref === 'string' ? snaps.find((x) => x.ts === ref) : snaps[ref];
      if (!next) return [];
      s = next;
    }
    return s.trips || [];
  }

  // Canonical COS escaper — kept identical across all four apps. Escapes the 5
  // HTML-sensitive chars INCLUDING quotes, so values are safe in attribute
  // contexts too (the old textContent round-trip left " and ' unescaped).
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Date-only strings ("2026-07-15") are LOCAL calendar dates. new Date() would
  // parse them as UTC midnight, which toLocale* then renders as the PREVIOUS day
  // in any UTC-minus timezone — appending T00:00:00 forces local-time parsing.
  // Full ISO timestamps (with time/zone) pass through untouched.
  const parseDateish = (iso) =>
    new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00:00' : iso);

  const fmtDate = (iso) =>
    iso ? parseDateish(iso).toLocaleString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: 'numeric', minute: '2-digit',
    }) : '—';

  const fmtDateShort = (iso) =>
    iso ? parseDateish(iso).toLocaleDateString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
    }) : '—';

  // Today's LOCAL calendar date as YYYY-MM-DD. Never use toISOString().slice(0,10)
  // for calendar dates — that's the UTC date, which is off by one near midnight
  // (and after ~8pm for US timezones).
  const localDS = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const fmtMoney = (n, cur = 'USD') =>
    typeof n === 'number' ? n.toLocaleString('en-US', { style: 'currency', currency: cur }) : '—';

  const norm = (v) => (v === null || v === undefined ? '' : String(v).trim());

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /** Build an accordion section. */
  const accordion = (icon, title, body, open = true, extra = '') =>
    `<div class="crt-ci${open ? ' open' : ''}"${extra}><div class="crt-ci-h" onclick="this.parentElement.classList.toggle('open')"><span>${icon} ${title}</span><span class="arr">▾</span></div><div class="crt-ci-b">${body}</div></div>`;

  /** Build human-readable summary of a diff. */
  function diffParts(d) {
    const p = [];
    if (d.summary?.length)  p.push(`${d.summary.length} stat(s)`);
    if (d.added?.length)    p.push(`${d.added.length} added`);
    if (d.removed?.length)  p.push(`${d.removed.length} removed`);
    if (d.modified?.length) p.push(`${d.modified.length} modified`);
    return p;
  }

  /** Wire a checkbox toggle to an option key, re-rendering on change. */
  function wireToggle(id, optKey, renderFn) {
    const el = $(id);
    if (el) el.addEventListener('change', (e) => {
      const o = getOpts(); o[optKey] = e.target.checked; putOpts(o); renderFn();
    });
  }

  /** Standard centered empty-state block (icon + message + optional sub-line). */
  const emptyState = (ico, msg, sub = '') =>
    `<div class="crt-empty"><span class="ico">${ico}</span><span class="msg">${msg}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;

  // ─── Theme ───────────────────────────────────────────────────────
  const isDark     = () => getOpts().theme === 'dark';
  const themeClass = () => isDark() ? 'crt-dark' : 'crt-light';

  function applyTheme() {
    const cls = themeClass();
    for (const id of ['crt-panel', 'crt-toggle']) {
      const el = $(`#${id}`);
      if (el) { el.classList.remove('crt-dark', 'crt-light'); el.classList.add(cls); }
    }
    const sun  = $('#crt-ico-sun');
    const moon = $('#crt-ico-moon');
    if (sun && moon) {
      sun.style.display  = isDark() ? 'none' : 'inline';
      moon.style.display = isDark() ? 'inline' : 'none';
    }
  }

  function toggleTheme() {
    const o = getOpts();
    o.theme = o.theme === 'dark' ? 'light' : 'dark';
    putOpts(o);
    applyTheme();
  }

  // ─── Field config ────────────────────────────────────────────────
  const FIELDS = [
    { key: 'orderId',         label: 'Order ID' },
    { key: 'tripId',          label: 'Trip ID' },
    { key: 'status',          label: 'Status' },
    { key: 'vendor',          label: 'Store',            csv: 'Vendor' },
    { key: 'domain',          label: 'Website',          csv: 'Domain' },
    { key: 'purchaseAmount',  label: 'Purchase Amount',  fmt: 'money' },
    { key: 'rewardsAmount',   label: 'Rewards Amount',   fmt: 'money' },
    { key: 'rate',            label: 'Rate',             fmt: 'rate', computed: true },
    { key: 'couponsSavings',  label: 'Coupon Savings',   fmt: 'money' },
    { key: 'orderCurrency',   label: 'Currency' },
    { key: 'createdAt',       label: 'Trip date',        fmt: 'date', csv: 'Created' },
    { key: 'payoutAt',        label: 'Expected Payout',  fmt: 'date' },
    { key: 'payoutGroupingName', label: 'Payout Group' },
  ];

  const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

  // Friendly labels + formatting for the dashboard-summary stat keys
  // (captured by extractSummary). Summary values are stored as strings, so
  // money() reparses before currency-formatting. We only money-format the
  // credit fields, which we know are dollars; transactions / lifetime are
  // shown verbatim to avoid mis-scaling unknown units.
  const SUMMARY_META = {
    transactions:       { label: 'Transactions' },
    lifetimeSavingsAmt: { label: 'Lifetime Savings' },
    availableCredit:    { label: 'Available Credit', money: true },
    couponCredit:       { label: 'Coupon Credit',    money: true },
    currency:           { label: 'Currency' },
  };
  const summaryLabel  = (key) => SUMMARY_META[key]?.label || key;
  const fmtSummaryVal = (key, v) => {
    if (v == null || v === '' || v === '(absent)') return '—';
    if (SUMMARY_META[key]?.money) {
      const n = parseFloat(v);
      if (Number.isFinite(n)) return fmtMoney(n);
    }
    return v;
  };

  /** Get value for a field from a trip, including computed fields. */
  function tripVal(trip, key) {
    if (key === 'rate') {
      const p = trip.purchaseAmount;
      return (typeof p === 'number' && p > 0) ? (trip.rewardsAmount || 0) / p : 0;
    }
    return trip[key];
  }

  function fmtField(key, value) {
    const f = FIELD_MAP[key];
    if (!f) return norm(value) || '—';
    if (f.fmt === 'money') return fmtMoney(value);
    if (f.fmt === 'date')  return fmtDate(value);
    if (f.fmt === 'rate')  return typeof value === 'number' && value > 0 ? (value * 100).toFixed(1) + '%' : '—';
    return norm(value) || '—';
  }

  // ═══════════════════════════════════════════════════════════════════
  //  STYLES
  // ═══════════════════════════════════════════════════════════════════
  const css = document.createElement('style');
  css.id = 'crt-styles';
  css.textContent = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
/* === Shared COS design system (Tracker = AMBER accent) ===
   Identical type + neutrals across all three COS userscripts; only the
   accent differs (Sorter teal, Tracker amber, RRL indigo).
   Dark:  bg #1a1917, surface #262420, border #332f29,
          text #f1ece4, muted #9e978b, faint #6f695e
   Light: bg #faf6f0, surface #fff, border #e2dbcb,
          text #26231d, muted #847e72, faint #a7a096
   Accent (amber): #f59e0b / #d97706 (deep) / #fbbf24 (bright) */

/* ── Theme tokens (only neutrals/accent differ between the 3 apps) ── */
.crt-dark {
  --bg: #1a1917; --surface: #262420; --surface-2: #262420; --surface-hover: #34302a;
  --tabs-bg: #141310; --border: #332f29;
  --text: #f1ece4; --text-2: #c4bdb3; --text-muted: #9e978b; --text-faint: #6f695e;
  --accent: #f59e0b; --accent-text: #fbbf24; --accent-soft: rgba(245,158,11,.18);
  --accent-border: rgba(245,158,11,.45); --grad-accent: linear-gradient(135deg,#f59e0b,#d97706);
  --hover-faint: rgba(255,255,255,.02); --row-sep: rgba(255,255,255,.04); --setting-sep: rgba(255,255,255,.05);
  --resize-grip: rgba(255,255,255,.2); --btn-bg: rgba(255,255,255,.06); --btn-hover-bg: rgba(255,255,255,.1);
  --inp-bg: rgba(255,255,255,.05); --pill-bg: rgba(255,255,255,.08);
  --panel-shadow: -4px 0 48px rgba(0,0,0,.5), inset 1px 0 0 rgba(255,255,255,.06);
  --primary-hover-shadow: 0 2px 12px rgba(245,158,11,.3);
  --danger-bg: rgba(239,68,68,.15); --danger-hover-bg: rgba(239,68,68,.25); --danger-text: #fca5a5; --danger-border: rgba(239,68,68,.2);
  --del-bg: rgba(239,68,68,.12); --add-bg: rgba(106,176,76,.15); --add-text: #6ee7b7;
  --hl-bg: rgba(245,158,11,.12); --hl-text: #fbbf24;
}
.crt-light {
  --bg: #faf6f0; --surface: #ffffff; --surface-2: #f6f1e8; --surface-hover: #ebe5d9;
  --tabs-bg: #f6f1e8; --border: #e2dbcb;
  --text: #26231d; --text-2: #847e72; --text-muted: #847e72; --text-faint: #a7a096;
  --accent: #d97706; --accent-text: #d97706; --accent-soft: rgba(245,158,11,.14);
  --accent-border: rgba(217,119,6,.4); --grad-accent: linear-gradient(135deg,#f59e0b,#d97706);
  --hover-faint: rgba(0,0,0,.02); --row-sep: #ebe5d9; --setting-sep: #ebe5d9;
  --resize-grip: rgba(0,0,0,.15); --btn-bg: #ffffff; --btn-hover-bg: #f6f1e8;
  --inp-bg: #ffffff; --pill-bg: rgba(0,0,0,.05);
  --panel-shadow: -4px 0 48px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.06);
  --primary-hover-shadow: 0 2px 12px rgba(217,119,6,.25);
  --danger-bg: #fef2f2; --danger-hover-bg: #fee2e2; --danger-text: #dc2626; --danger-border: #fecaca;
  --del-bg: #fef2f2; --add-bg: #f0fdf4; --add-text: #16a34a;
  --hl-bg: #fef3c7; --hl-text: #92400e;
}

/* ── Toggle ── */
#crt-toggle {
  position: fixed; bottom: 24px; z-index: 2147483646;
  width: 52px; height: 52px; border-radius: 16px;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; border: none; color: #fff;
  transition: transform .2s, box-shadow .2s, left .32s cubic-bezier(0.16,1,0.3,1); user-select: none;
}
#crt-toggle:hover { transform: scale(1.08); }
#crt-toggle.crt-dark  { background: var(--grad-accent); box-shadow: 0 4px 20px rgba(245,158,11,.4), inset 0 0 0 1px rgba(255,255,255,.1); }
#crt-toggle.crt-dark:hover  { box-shadow: 0 6px 28px rgba(245,158,11,.55), inset 0 0 0 1px rgba(255,255,255,.15); }
#crt-toggle.crt-light { background: var(--grad-accent); box-shadow: 0 4px 20px rgba(217,119,6,.35), inset 0 0 0 1px rgba(255,255,255,.15); }
#crt-toggle.crt-light:hover { box-shadow: 0 6px 28px rgba(217,119,6,.5), inset 0 0 0 1px rgba(255,255,255,.2); }
#crt-badge {
  position: absolute; top: -5px; right: -5px;
  background: #ef4444; color: #fff; border-radius: 50%;
  min-width: 20px; height: 20px; font-size: 10px; font-weight: 800;
  display: none; align-items: center; justify-content: center;
  padding: 0 4px; line-height: 1;
}
#crt-badge { border: 2px solid var(--bg); }

/* ── Overlay ── */
#crt-ov {
  position: fixed; inset: 0; z-index: 2147483644;
  background: rgba(0,0,0,.45); backdrop-filter: blur(2px);
  display: none; opacity: 0; transition: opacity .3s;
}
#crt-ov.open { display: block; opacity: 1; }

/* ── Panel ── */
#crt-panel {
  position: fixed; top: 0; right: -1100px; height: 100vh;
  z-index: 2147483645; display: flex; flex-direction: column;
  font-family: 'Plus Jakarta Sans', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 13px; overflow: hidden;
  transition: right .35s cubic-bezier(.4,0,.2,1);
}
#crt-panel.open { right: 0; }
#crt-panel { background: var(--bg); color: var(--text); box-shadow: var(--panel-shadow); container-type: inline-size; }

/* ── Resize ── */
#crt-resize { position: absolute; top: 0; left: 0; width: 5px; height: 100%; cursor: ew-resize; z-index: 10; }
#crt-resize::after {
  content: ''; position: absolute; left: 1px; top: 50%; transform: translateY(-50%);
  width: 3px; height: 48px; border-radius: 3px; opacity: 0; transition: opacity .2s;
}
#crt-resize:hover::after, #crt-resize.dragging::after { opacity: 1; }
#crt-resize::after { background: var(--resize-grip); }

/* ── Header ── */
.crt-hdr {
  background: var(--grad-accent);
  padding: 14px 14px 14px 18px; display: flex;
  justify-content: space-between; align-items: center; flex-shrink: 0;
}
.crt-hdr-l { display: flex; align-items: center; gap: 10px; color: #fff; font-size: 14px; font-weight: 600; letter-spacing: .2px; }
.crt-hdr-r { display: flex; align-items: center; gap: 4px; }
/* Account status chip (header) + banner when under review */
#crt-acct {
  padding: 1px 8px; border-radius: 999px; font-size: 10px; font-weight: 700;
  white-space: nowrap; cursor: help; letter-spacing: 0;
  background: rgba(255,255,255,.18); color: #fff;
}
#crt-acct.bad  { background: #dc2626; }
#crt-acct.warn { background: #fbbf24; color: #3b2600; }
#crt-acct.unknown { background: rgba(255,255,255,.1); color: rgba(255,255,255,.75); }
#crt-acct-banner {
  background: #dc2626; color: #fff; padding: 8px 14px;
  font-size: 12px; font-weight: 600; line-height: 1.4; flex-shrink: 0;
}
.crt-hdr-r button {
  background: rgba(255,255,255,.15); border: 1px solid rgba(255,255,255,.12);
  color: #fff; width: 22px; height: 22px; min-width: 22px; max-width: 22px;
  border-radius: 6px; cursor: pointer; display: flex; align-items: center;
  justify-content: center; transition: background .15s; padding: 0; font-size: 13px;
}
.crt-hdr-r button:hover { background: rgba(255,255,255,.28); }

/* ── Tabs ── */
.crt-tabs { display: flex; flex-shrink: 0; }
.crt-tabs { background: var(--tabs-bg); border-bottom: 1px solid var(--border); }
.crt-tabs button {
  flex: 1; padding: 11px 6px; text-align: center; cursor: pointer;
  font-size: 11px; font-weight: 600; letter-spacing: .3px;
  background: none; border: none; border-bottom: 2.5px solid transparent;
  transition: all .15s; text-transform: uppercase; font-family: inherit;
}
.crt-tabs button { color: var(--text-faint); }
.crt-tabs button:hover { color: var(--text-muted); background: var(--hover-faint); }
.crt-tabs button.on { color: var(--accent-text); border-bottom-color: var(--accent); }

/* ── Body & Panes ── */
.crt-body { flex: 1; overflow-y: auto; padding: 18px; }
.crt-pane { display: none; }
.crt-pane.on { display: block; }

/* ── Buttons ── */
.crt-btn {
  padding: 8px 16px; border-radius: 10px; font-size: 11px; font-weight: 600;
  cursor: pointer; transition: all .15s; border: 1px solid transparent;
  font-family: inherit; line-height: 1;
  min-width: 0 !important; white-space: nowrap;
}
.crt-btn { background: var(--btn-bg); color: var(--text); border-color: var(--border); }
.crt-btn:hover { background: var(--btn-hover-bg); }
.crt-btn.primary { color: #fff; border-color: transparent; }
.crt-btn.primary { background: var(--grad-accent); }
.crt-btn.primary:hover { box-shadow: var(--primary-hover-shadow); }
.crt-btn.danger { background: var(--danger-bg); color: var(--danger-text); border-color: var(--danger-border); }
.crt-btn.danger:hover { background: var(--danger-hover-bg); }

/* ── Cards ── */
.crt-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
/* One-row stat cards (Overview): 4-up with compact type; the panel is a size
   container, so a narrow (resized) panel falls back to 2×2 instead of squishing. */
.crt-grid.quad { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.crt-grid.quad .crt-card { padding: 11px 8px; }
.crt-grid.quad .crt-card .lb { font-size: 9px; letter-spacing: .4px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crt-grid.quad .crt-card .vl { font-size: 16px; }
.crt-grid.quad .crt-card .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 559px) {
  .crt-grid.quad { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.crt-card { padding: 14px; border-radius: 12px; text-align: center; }
.crt-card { background: var(--surface); border: 1px solid var(--border); }
.crt-card .lb { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .5px; margin-bottom: 6px; }
.crt-card .lb { color: var(--text-muted); }
.crt-card .vl { font-size: 20px; font-weight: 800; }
.crt-card .vl { color: var(--accent-text); }
.crt-card.full { grid-column: 1 / -1; text-align: left; }
.crt-card.full .lb { text-transform: none; font-size: 12px; }
.crt-card .sub { font-size: 10px; font-weight: 600; opacity: .55; margin-top: 3px; }
.crt-card-accent { border-color: var(--accent-border); }
/* Payout countdown pill — accent for due-soon, muted otherwise */
.crt-cd { font-size: 9px; font-weight: 700; padding: 1px 6px; border-radius: 8px; margin-left: 4px; white-space: nowrap; }
.crt-cd       { background: var(--pill-bg); color: var(--text-muted); }
.crt-cd.soon  { background: var(--accent-soft); color: var(--accent-text); }

/* ── Status segment bar ── */
.crt-seg { display: flex; height: 10px; border-radius: 6px; overflow: hidden; }
.crt-seg div { min-width: 3px; transition: width .3s; }
.crt-seg-leg { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 11px; font-weight: 500; }
.crt-seg-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }

/* ── Accordion ── */
.crt-ci { border-radius: 10px; margin-bottom: 6px; overflow: hidden; }
.crt-ci { border: 1px solid var(--border); }
.crt-ci-h {
  padding: 10px 14px; cursor: pointer; display: flex;
  justify-content: space-between; align-items: center;
  font-size: 12px; font-weight: 600;
}
.crt-ci-h { background: var(--surface-2); }
.crt-ci-h:hover { background: var(--surface-hover); }
.crt-ci-h .arr { transition: transform .2s; font-size: 10px; }
.crt-ci.open > .crt-ci-h .arr { transform: rotate(180deg); }
.crt-ci-b { padding: 10px 14px; display: none; font-size: 12px; }
.crt-ci.open > .crt-ci-b { display: block; }

.crt-row { display: flex; padding: 5px 0; font-size: 12px; align-items: baseline; gap: 6px; }
.crt-row { border-bottom: 1px solid var(--row-sep); }
.crt-row:last-child { border: none; }
.crt-fld { width: 140px; font-weight: 600; flex-shrink: 0; }
.crt-fld { color: var(--text-muted); }

.crt-old { padding: 2px 8px; border-radius: 5px; text-decoration: line-through; font-size: 11px; }
.crt-old { background: var(--del-bg); color: var(--danger-text); }
.crt-new { padding: 2px 8px; border-radius: 5px; font-size: 11px; }
.crt-new { background: var(--add-bg); color: var(--add-text); }
.crt-dark  .crt-arr-sym { color: #6f695e; font-size: 10px; }
.crt-light .crt-arr-sym { color: #c4b9aa; font-size: 10px; }

/* ── Tags ── */
.crt-tag { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: 700; letter-spacing: .3px; text-transform: uppercase; }
.crt-tag.add { background: rgba(106,176,76,.15); color: #6ab04c; }
.crt-tag.mod { background: rgba(245,158,11,.15); color: #fbbf24; }
.crt-tag.del { background: rgba(224,85,85,.15); color: #e05555; }

/* ── Table ── */
.crt-tw { overflow-x: auto; border-radius: 10px; margin-top: 6px; }
.crt-tw { border: 1px solid var(--border); }
.crt-tbl { width: 100%; border-collapse: collapse; font-size: 11px; }
.crt-tbl th {
  padding: 8px 10px; text-align: left; font-weight: 700; font-size: 10px;
  text-transform: uppercase; letter-spacing: .3px;
  position: sticky; top: 0; z-index: 1; white-space: nowrap;
}
.crt-tbl th { background: var(--surface-2); color: var(--text-muted); border-bottom: 1px solid var(--border); }
.crt-tbl td { padding: 8px 10px; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crt-tbl td { border-bottom: 1px solid var(--row-sep); }
.crt-dark  .crt-tbl tr:hover td { background: rgba(255,255,255,.04); }
.crt-light .crt-tbl tr:hover td { background: #f6f1e8; }
.crt-tbl td.hl { background: var(--hl-bg) !important; color: var(--hl-text); font-weight: 600; }

/* ── New row highlight ── */
.crt-dark  .crt-tbl tr.crt-row-new td { background: rgba(106,176,76,.08); border-left: 0; }
.crt-light .crt-tbl tr.crt-row-new td { background: #f0fdf4; border-left: 0; }
.crt-dark  .crt-tbl tr.crt-row-new td:first-child { border-left: 3px solid #6ab04c; }
.crt-light .crt-tbl tr.crt-row-new td:first-child { border-left: 3px solid #4a8c3f; }

/* ── Timeline ── */
.crt-tl { position: relative; padding-left: 24px; margin-bottom: 16px; }
.crt-tl::before { content: ''; position: absolute; left: 5px; top: 20px; bottom: -16px; width: 2px; }
.crt-tl::before { background: var(--border); }
.crt-tl:last-child::before { display: none; }
.crt-tl .dot { position: absolute; left: 0; top: 5px; width: 12px; height: 12px; border-radius: 50%; border: 2px solid #f59e0b; }
.crt-tl .dot { background: var(--bg); }
.crt-tl .dot.hot { background: #e05555 !important; border-color: #e05555; }
.crt-tl .dt { font-size: 11px; font-weight: 500; }
.crt-tl .dt { color: var(--text-faint); }
.crt-tl .sm { font-size: 12px; font-weight: 500; margin-top: 2px; }

/* ── Inputs ── */
.crt-inp {
  width: 100%; padding: 8px 10px; border-radius: 10px;
  font-size: 12px; font-family: inherit; box-sizing: border-box;
  outline: none; transition: border-color .2s, box-shadow .2s;
}
.crt-inp { background: var(--inp-bg); border: 1px solid var(--border); color: var(--text); }
.crt-dark  .crt-inp:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(245,158,11,.15); }
.crt-inp option { background: var(--surface); color: var(--text); }
.crt-light .crt-inp:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(217,119,6,.1); }
.crt-flt-clear {
  /* !important on box props — light-DOM panel, so C1S's own button CSS bleeds in
     and would otherwise stretch this across the whole filter field. */
  position: absolute !important; right: 5px; top: 50%; transform: translateY(-50%);
  display: none; box-sizing: border-box !important; flex: 0 0 auto !important;
  align-items: center; justify-content: center;
  width: 20px !important; min-width: 0 !important; max-width: 20px !important; height: 20px !important;
  margin: 0 !important; padding: 0 !important; border: none; border-radius: 6px;
  background: transparent; color: var(--text); opacity: .5; cursor: pointer;
  font-size: 15px; line-height: 1; transition: opacity .15s, background .15s;
}
#crt-flt:not(:placeholder-shown) ~ .crt-flt-clear { display: flex !important; } /* show once filtered */
.crt-flt-clear:hover { opacity: 1; background: var(--inp-bg); }

/* ── Switch ── */
.crt-sw { position: relative; width: 38px; height: 20px; display: inline-block; }
.crt-sw input { opacity: 0; width: 0; height: 0; }
.crt-sw .sl { position: absolute; cursor: pointer; inset: 0; border-radius: 20px; transition: .25s; }
.crt-dark  .crt-sw .sl { background: rgba(255,255,255,.1); }
.crt-light .crt-sw .sl { background: #d1d5db; }
.crt-sw .sl::before { content:''; position:absolute; height:14px; width:14px; left:3px; top:50%; transform:translateY(-50%); background:#fff; border-radius:50%; transition:.25s; }
.crt-sw input:checked + .sl { background: #f59e0b; }
.crt-sw input:checked + .sl::before { transform: translateY(-50%) translateX(18px); }
.crt-setting { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; }
.crt-setting { border-bottom: 1px solid var(--setting-sep); }
.crt-setting label { font-weight: 500; font-size: 12px; }

/* ── Misc ── */
.crt-empty { text-align: center; padding: 40px 24px; }
.crt-empty .ico { font-size: 40px; display: block; margin-bottom: 10px; }
.crt-empty .msg { font-size: 13px; font-weight: 500; }
.crt-empty .msg { color: var(--text-muted); }
.crt-empty .sub { font-size: 11px; margin-top: 6px; display: block; }
.crt-empty .sub { color: var(--text-faint); }

.crt-warn {
  border-radius: 10px; padding: 12px 14px; font-size: 11px;
  line-height: 1.6; display: flex; gap: 10px; margin-bottom: 14px;
}
.crt-dark  .crt-warn { background: rgba(245,158,11,.08); border: 1px solid rgba(245,158,11,.18); color: #fbbf24; }
.crt-light .crt-warn { background: #fffbeb; border: 1px solid #fbbf24; color: #92400e; }
.crt-warn .wico { font-size: 16px; flex-shrink: 0; line-height: 1.6; }

.crt-sh { font-size: 12px; font-weight: 700; margin: 14px 0 8px; display: flex; align-items: center; gap: 6px; }
.crt-meta { margin-top: 12px; font-size: 11px; }
.crt-meta { color: var(--text-faint); }

.crt-help-text { font-size: 12px; line-height: 1.7; font-weight: 400; }
.crt-help-text { color: var(--text-2); }
.crt-help-text b { font-weight: 700; }
.crt-help-text b { color: var(--text); }

#crt-col-wrap { position: relative; display: inline-block; }
.crt-dark  #crt-col-menu label:hover { background: rgba(255,255,255,.06); }
.crt-light #crt-col-menu label:hover { background: #f6f1e8; }

/* ── Column chips ── */
.crt-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.crt-chip {
  padding: 5px 12px; border-radius: 20px; font-size: 11px; font-weight: 600;
  cursor: pointer; transition: all .15s; user-select: none; border: 1.5px solid transparent;
}
.crt-dark .crt-chip       { background: rgba(255,255,255,.06); color: #6f695e; border-color: #332f29; }
.crt-dark .crt-chip:hover  { background: rgba(255,255,255,.1); color: #9e978b; }
.crt-dark .crt-chip.on    { background: rgba(245,158,11,.15); color: #fbbf24; border-color: rgba(245,158,11,.4); }
.crt-light .crt-chip       { background: #f6f1e8; color: #a7a096; border-color: #e2dbcb; }
.crt-light .crt-chip:hover  { background: #ebe5d9; color: #847e72; }
.crt-light .crt-chip.on    { background: #fef3c7; color: #d97706; border-color: #fbbf24; }

/* ── Expand/collapse bar ── */
.crt-xc { display: flex; gap: 6px; margin-bottom: 10px; }
.crt-xc button { font-size: 10px; padding: 4px 10px; }

/* ── Split table (shared) ── */
.crt-stbl table { width: 100%; border-collapse: collapse; font-size: 11px; }
.crt-stbl th { text-align: left; font-weight: 600; font-size: 10px; text-transform: uppercase; letter-spacing: .3px; padding: 3px 5px 5px; }
.crt-stbl td { padding: 3px 5px; }
.crt-stbl td:last-child { font-weight: 600; }
.crt-stbl th { color: var(--text-muted); border-bottom: 1px solid var(--border); }
.crt-dark  .crt-stbl td { border-bottom: 1px solid rgba(255,255,255,.04); color: #c4bdb3; }
.crt-light .crt-stbl td { border-bottom: 1px solid #ebe5d9; color: #26231d; }
.crt-split { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
.crt-split > table:first-child { border-right: 2px solid transparent; padding-right: 12px; }
.crt-split > table:last-child  { padding-left: 12px; }
.crt-split > table:first-child { border-right-color: var(--border); }
.crt-dark  .crt-split > table:last-child  { background: rgba(255,255,255,.02); border-radius: 0 8px 8px 0; }
.crt-light .crt-split > table:last-child  { background: rgba(0,0,0,.015); border-radius: 0 8px 8px 0; }

/* ── Scan disabled state ── */
.crt-btn.primary:disabled { opacity: .5; cursor: default; background: #6f695e; }

/* ── Action bar ── */
.crt-acts {
  display: flex; align-items: center; gap: 8px;
  padding: 12px 18px; flex-shrink: 0;
}
.crt-acts { border-bottom: 1px solid var(--border); }

/* ── Mini stat row ── */

/* ── Sortable table headers ── */
.crt-tbl th.sortable { cursor: pointer; user-select: none; position: relative; padding-right: 14px; }
.crt-tbl th.sortable:hover { opacity: .8; }
.crt-tbl th.sortable::after { content: '⇅'; position: absolute; right: 2px; font-size: 9px; opacity: .3; }
.crt-tbl th.sortable.asc::after  { content: '↑'; opacity: .8; }
.crt-tbl th.sortable.desc::after { content: '↓'; opacity: .8; }

/* ── Toast ── */
#crt-toast {
  position: fixed; bottom: 90px; right: 24px; z-index: 2147483647;
  padding: 12px 20px; border-radius: 12px;
  font: 600 12px/1.5 'Plus Jakarta Sans',Inter,-apple-system,sans-serif;
  box-shadow: 0 8px 32px rgba(0,0,0,.35);
  transform: translateY(20px); opacity: 0; transition: all .3s;
  max-width: 400px; pointer-events: none;
}
#crt-toast.show { transform: translateY(0); opacity: 1; }
#crt-toast.success { background: #1a4a30; color: #d1fae5; }
#crt-toast.warning { background: #5c3310; color: #fef3c7; }
#crt-toast.error   { background: #6b1a1a; color: #fee2e2; }
#crt-toast.info    { background: #1a3a4a; color: #e0f2fe; }

/* ── Trip Watch ── */
.crt-watch-item {
  display: flex; align-items: center; gap: 10px; padding: 10px 12px;
  border-radius: 10px; margin-bottom: 6px; font-size: 12px;
}
.crt-dark  .crt-watch-item { background: #262420; border: 1px solid #332f29; }
.crt-light .crt-watch-item { background: #fff; border: 1px solid #e2dbcb; }
.crt-watch-item.tracked { opacity: .5; }
.crt-dark  .crt-watch-item.tracked { background: rgba(106,176,76,.06); border-color: rgba(106,176,76,.15); }
.crt-light .crt-watch-item.tracked { background: #f6fef4; border-color: #c6e9c0; }
.crt-watch-info { flex: 1; min-width: 0; }
.crt-watch-vendor { font-weight: 600; }
.crt-watch-detail { font-size: 10px; margin-top: 2px; }
.crt-watch-detail { color: var(--text-muted); }
.crt-watch-actions { display: flex; gap: 4px; flex-shrink: 0; }
.crt-watch-actions button {
  width: 26px; height: 26px; min-width: 26px !important; max-width: 26px !important;
  border-radius: 6px; cursor: pointer; border: none; font-size: 13px;
  display: flex; align-items: center; justify-content: center;
  padding: 0 !important; transition: background .15s;
}
.crt-dark  .crt-watch-actions button { background: rgba(255,255,255,.06); color: #9e978b; }
.crt-dark  .crt-watch-actions button:hover { background: rgba(255,255,255,.12); color: #f1ece4; }
.crt-light .crt-watch-actions button { background: #f6f1e8; color: #847e72; }
.crt-light .crt-watch-actions button:hover { background: #ebe5d9; color: #26231d; }

/* ── Storage bar ── */
.crt-storage-bar { height: 6px; border-radius: 3px; overflow: hidden; margin-top: 6px; margin-bottom: 10px; }
.crt-storage-bar { background: var(--border); }
.crt-storage-fill { height: 100%; border-radius: 3px; transition: width .3s; }

/* ── Export dropdown ── */
.crt-exp-wrap { position: relative; display: inline-block; }
.crt-exp-menu { display: none; position: absolute; top: 100%; left: 0; z-index: 10; min-width: 160px; border-radius: 10px; padding: 4px; margin-top: 4px; }
.crt-exp-menu.open { display: block; }
.crt-dark  .crt-exp-menu { background: var(--surface); border: 1px solid var(--border); box-shadow: 0 8px 24px rgba(0,0,0,.3); }
.crt-light .crt-exp-menu { background: var(--surface); border: 1px solid var(--border); box-shadow: 0 8px 24px rgba(0,0,0,.08); }
.crt-exp-menu button {
  width: 100%; text-align: left; padding: 8px 12px; border: none; border-radius: 8px;
  background: none; font-size: 12px; font-weight: 500; cursor: pointer; font-family: inherit;
  min-width: 0 !important;
}
.crt-exp-menu button { color: var(--text); }
.crt-dark  .crt-exp-menu button:hover { background: #34302a; }
.crt-light .crt-exp-menu button:hover { background: #f6f1e8; }
`;
  document.head.appendChild(css);

  // ═══════════════════════════════════════════════════════════════════
  //  DATA EXTRACTION (React Fiber)
  // ═══════════════════════════════════════════════════════════════════

  /** Walk the React fiber tree from the savings container, calling visitor(props) on each node.
   *  Returns the first truthy value from visitor, or null. */
  function walkFiber(visitor) {
    const container = document.querySelector('.savings-trips-container');
    if (!container) return null;
    const fk = Object.keys(container).find((k) => k.startsWith('__reactFiber'));
    if (!fk) return null;
    let fiber = container[fk];
    while (fiber) {
      const result = visitor(fiber.memoizedProps);
      if (result) return result;
      fiber = fiber.return;
    }
    return null;
  }

  /** Fallback when router paging (loadAllTrips) got nothing: reads the trips the
   *  page itself holds, from React's fiber tree, else the route's loaderData
   *  (lifetimeSavingsRows, page 0 only). Either is usually partial; _tripsSource
   *  ('router' | 'fiber' | 'loader') lets the scan status say so. */
  let _tripsSource = 'fiber';
  function extractTrips() {
    _tripsSource = 'fiber';
    const viaFiber = walkFiber((props) =>
      props?.trips?.length > 0 && typeof props.trips[0]?.vendor === 'string'
        ? props.trips
        : null
    );
    if (viaFiber) return viaFiber;
    try {
      const rows = window.__reactRouterDataRouter?.state?.loaderData?.['routes/__app/my-rewards.lifetime-savings']?.lifetimeSavingsRows;
      if (Array.isArray(rows) && rows.length > 0 && typeof rows[0]?.vendor === 'string') {
        _tripsSource = 'loader';
        return rows;
      }
    } catch (_) {}
    return null;
  }

  /** True when the site says the rewards dashboard is in maintenance — an empty
   *  trips read during maintenance is the SITE's fault, not a real zero. */
  function siteInMaintenance() {
    try {
      const ld = window.__reactRouterDataRouter?.state?.loaderData || {};
      for (const v of Object.values(ld)) {
        const m = v && v.maintenanceStatus;
        if (m && (m.inMaintenance || m.showMaintenanceWarning)) return true;
      }
    } catch (_) {}
    return false;
  }

  /**
   * The server-rendered initialState. It used to be window.initialState; the
   * React Router 7 portal (Oct 2026) dropped that global and serves the same
   * object as the root route's loader data. Read either, newest first.
   */
  function pageInitialState() {
    const ld = window.__reactRouterDataRouter?.state?.loaderData;
    return ld?.root?.initialState || window.initialState || null;
  }

  /** Reads summary stats from the server-rendered account info. */
  // Where the balance comes from: the credit object itself in a fixed order
  // (root loader → app route → legacy global), so one source lacking it never
  // masks another that has it. `src` is the data object that supplied it —
  // balanceReadAt() dates exactly that object.
  function balanceSource() {
    const ld = window.__reactRouterDataRouter?.state?.loaderData;
    const root = ld?.root, app = ld?.['routes/__app'];
    let info = root?.initialState?.accountInteractionInfo?.currentCredit;
    if (info) return { info, src: root };
    info = app?.accountInteractionInfo?.currentCredit;
    if (info) return { info, src: app };
    info = window.initialState?.accountInteractionInfo?.currentCredit;
    return info ? { info, src: window.initialState } : { info: null, src: null };
  }
  function extractSummary() {
    const { info } = balanceSource();
    if (!info) return {};
    // A balance the site doesn't send is unknown (null), never $0.
    const dollars = (cents) => cents == null || cents === '' || isNaN(cents) ? null : cents / 100;
    return {
      transactions:       info.transactions,
      lifetimeSavingsAmt: info.lifetimeSavingsAmt,
      availableCredit:    dollars(info.credit),
      couponCredit:       dollars(info.couponCredit),
      currency:           info.currency,
    };
  }

  /**
   * Takes a complete snapshot — instant, no DOM manipulation.
   */
  // confirmedEmpty: the router sweep reached the end with no rows at all — a
  // real zero-trip account, which still gets a snapshot (and its balance).
  function takeSnapshot(pagedRows, confirmedEmpty) {
    let raw;
    if (pagedRows?.length) { raw = pagedRows; _tripsSource = 'router'; }
    else if (confirmedEmpty) { raw = []; _tripsSource = 'router'; }
    else raw = extractTrips();
    if (!raw?.length && !confirmedEmpty) return null;

    const trips = [];
    const seen = new Set();
    for (const t of raw) {
      const id = canonTripId(t);
      if (seen.has(id)) continue;
      seen.add(id);
      trips.push({
        _id:              id,
        id:               t.id || null,   // site row id — tripKey's coupon-row anchor
        orderId:          t.orderId,
        tripId:           t.tripId,
        status:           t.status,
        vendor:           t.vendor,
        domain:           t.domain,
        purchaseAmount:   t.purchaseAmount,
        rewardsAmount:    t.rewardsAmount,
        couponsSavings:   t.couponsSavings,
        orderCurrency:    t.orderCurrency   || 'USD',
        createdAt:        t.createdAt,
        payoutAt:         t.payoutAt,
        payoutGroupingName: t.payoutGroupingName,
      });
    }

    return {
      ts:      new Date().toISOString(),
      url:     location.href,
      summary: extractSummary(),
      // When the site actually sent that balance (trips are fetched fresh, the
      // balance is not), so a scan on an old page can't date it "now".
      summaryAt: new Date(balanceReadAt()).toISOString(),
      trips,
    };
  }

  // The balance comes from loader data the site replaces whenever it reloads
  // it. So the first time this script sees a data object is (about) when it
  // arrived; the one present at page load dates from the page load. A router
  // subscription (set up in init) notes new objects as they arrive.
  const balanceSeen = new WeakMap();
  function noteBalanceSource(atPageLoad) {
    const o = balanceSource().src;
    if (!o || typeof o !== 'object') return null;
    if (!balanceSeen.has(o)) balanceSeen.set(o, atPageLoad ? Math.round(performance.timeOrigin) : Date.now());
    return balanceSeen.get(o);
  }
  function balanceReadAt() {
    return noteBalanceSource(false) || Math.round(performance.timeOrigin);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  SCAN + AUTO-COMPARE
  // ═══════════════════════════════════════════════════════════════════

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Honest scan health for the collector ('ok' | 'error: …'), mirroring the
  // wallet's cos_gcw_last_scan_status. The liveness stamp (c1s_last_scan) fires
  // on EVERY exit path, so without this a failed or discarded read looks
  // identical to a clean scan and frozen trips get pushed under a fresh
  // lastSync — the silent-staleness hole the RR7 migration exposed.
  const SCAN_STATUS_KEY = 'c1s_last_scan_status';
  /**
   * The collector trusts this key. On a full origin the long error string can fail
   * to write while the fixed-size c1s_last_scan stamp still succeeds, leaving a
   * fresh timestamp beside a stale 'ok' — precisely the silent-staleness hole this
   * key exists to close. Fall back to progressively shorter values, and clear the
   * key outright rather than leave a lie behind.
   */
  const setScanStatus = (s) => {
    try { localStorage.setItem(SCAN_STATUS_KEY, s); return; } catch (_) {}
    if (s === 'ok') return;  // nothing shorter to say, and a stale error is safe
    try { localStorage.setItem(SCAN_STATUS_KEY, 'error: storage full'); return; } catch (_) {}
    try { localStorage.removeItem(SCAN_STATUS_KEY); } catch (_) {}
  };

  /** Helper: read React fiber state for trips container */
  function getFiberState() {
    const el = document.querySelector('.savings-trips-container');
    if (!el) return null;
    const fk = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
    if (!fk) return null;
    let fiber = el[fk];
    // hasMore starts NULL, meaning "no fiber carried the prop" — genuinely unknown.
    // It used to default to false, which made "prop absent / page shape changed"
    // indistinguishable from "affirmatively exhausted", and a short fallback read
    // would still score as complete, letting the ledger mark unread trips gone.
    // Callers must treat null as unknown, never as done.
    const info = { tripsLen: 0, hasMore: null };
    let sawHasMore = false;
    while (fiber) {
      const p = fiber.memoizedProps;
      if (p?.trips?.length > 0 && typeof p.trips[0]?.vendor === 'string' && !info.tripsLen) {
        info.tripsLen = p.trips.length;
      }
      if (p?.hasMore !== undefined && !sawHasMore) {
        info.hasMore = p.hasMore;
        sawHasMore = true;
      }
      fiber = fiber.return;
    }
    return info;
  }

  // Trip pagination. The Oct 2026 portal build dropped the trips list's `fetcher`
  // prop (only an onLoadMore(page, sortOrder) closure remains), so the old
  // fiber-driven pager found nothing to call and stopped at page 0 — 50 trips.
  // Ask the data router to run the route loader per page instead, the same
  // transport as the Gift Card Wallet (see its fetcherLoadPage): no navigation,
  // decoded data, captured from subscribe() because RR garbage-collects an
  // unclaimed fetcher's data almost at once.
  //
  // Probed live 2026-10-20: `?page=N` returns a 50-row WINDOW starting at row
  // 10·N, so neighbouring pages overlap by 40 rows and a short page is NOT the
  // end (a 456-trip account answers pages 41/42/43 with 46/36/26 rows). Only an
  // empty page proves the end. Walking every page and letting takeSnapshot dedup
  // is the one scheme that cannot skip rows if the window or stride changes, or
  // a new trip shifts the list mid-scan.
  //
  // Paced like a person clicking "View More": one page at a time, the same
  // `?page=N&sortOrder=desc` request the site's own button sends, with a random
  // pause between pages — never a burst of parallel requests.
  const TRIPS_ROUTE = 'routes/__app/my-rewards.lifetime-savings';
  const TRIPS_PATH  = '/my-rewards/lifetime-savings';
  const TRIPS_PAGE_TIMEOUT_MS = 12000;
  let tripsFetchSeq = 0;
  async function fetchTripsPage(pg) {
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.fetch !== 'function' || typeof dr.subscribe !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }
    const key = 'crt-trips-' + pg + '-' + Math.floor(performance.now()) + '-' + (tripsFetchSeq++);
    const hrefBefore = location.href;
    let captured;
    let unsub = null;
    let timedOut = false;
    try {
      unsub = dr.subscribe((s) => {
        const f = s.fetchers.get(key);
        if (f && f.data !== undefined && captured === undefined) captured = f.data;
      });
      // Bound the whole operation: a hung loader never settles dr.fetch().
      const started = Date.now();
      const done = (async () => {
        const p = dr.fetch(key, TRIPS_ROUTE, TRIPS_PATH + '?page=' + pg + '&sortOrder=desc');
        if (p && typeof p.then === 'function') await p;
        while (captured === undefined && Date.now() - started < TRIPS_PAGE_TIMEOUT_MS) await sleep(100);
      })();
      await Promise.race([done, sleep(TRIPS_PAGE_TIMEOUT_MS).then(() => { timedOut = true; })]);
    } catch (e) {
      return { ok: false, reason: 'error: ' + (e && e.message) };
    } finally {
      if (unsub) { try { unsub(); } catch (_) {} }
      try { dr.deleteFetcher && dr.deleteFetcher(key); } catch (_) {}
    }
    if (captured === undefined) {
      // RR follows a loader redirect (expired session) with a real navigation.
      if (location.href !== hrefBefore) return { ok: false, reason: 'redirected' };
      return { ok: false, reason: timedOut ? 'timeout' : 'nodata' };
    }
    const rows = captured && captured.lifetimeSavingsRows;
    if (!Array.isArray(rows)) return { ok: false, reason: 'shape' };
    // An empty page is the end-of-list proof, so it must not come from a site in
    // maintenance (same flags siteInMaintenance reads) — that would end the sweep
    // early and let the ledger mark every unread trip gone.
    const m = captured.maintenanceStatus;
    if (!rows.length && m && (m.inMaintenance || m.showMaintenanceWarning)) return { ok: false, reason: 'maintenance' };
    return { ok: true, rows };
  }

  /**
   * Load every trip page. Returns { rows, pages, complete, reason }: `rows` is the
   * raw concatenation (overlapping windows → many repeats; takeSnapshot dedups),
   * and `complete` is true only when an empty page proved the end of the list:
   * the page after it must be empty too (a lone empty page followed by rows is a
   * glitch, not the end).
   */
  async function loadAllTrips(onProgress) {
    // Safety stop only: at 10 new rows per page this covers ~10,000 trips.
    const MAX_PAGES = 1000;
    // ~0.5–1s between pages, like someone clicking "View More". A 456-trip account
    // (46 pages) takes ~45s; ~200 pages still fits the collector's 300s budget.
    const pause = () => sleep(500 + Math.random() * 500);
    const rows = [];
    for (let pg = 0; pg < MAX_PAGES; pg++) {
      if (pg) await pause();
      const res = await fetchTripsPage(pg);
      if (!res.ok) return { rows, pages: pg, complete: false, reason: res.reason };
      if (res.rows.length) {
        rows.push(...res.rows);
        if (onProgress) onProgress(pg + 1);
        continue;
      }
      await pause();
      const next = await fetchTripsPage(pg + 1); // confirm the end
      if (!next.ok) return { rows, pages: pg + 1, complete: false, reason: next.reason };
      if (next.rows.length) return { rows, pages: pg, complete: false, reason: 'empty page before non-empty ones' };
      return { rows, pages: pg, complete: true };
    }
    return { rows, pages: MAX_PAGES, complete: false, reason: 'page cap' };
  }

  async function scanAndSave(opts = {}) {
    const scanBtn = $('#crt-scan');
    const scanBtnHtml = scanBtn ? scanBtn.innerHTML : '';
    if (scanBtn) { scanBtn.disabled = true; scanBtn.textContent = '⏳ Loading trips…'; }

    try {
      const sweep = await loadAllTrips((n) => {
        if (scanBtn) scanBtn.textContent = `⏳ Loading… page ${n}`;
      });
      // Paged rows when we got any; otherwise whatever the page itself holds.
      const snap = takeSnapshot(sweep.rows, sweep.complete && !sweep.rows.length);
      if (!snap) {
        // Say WHY, so a failure in an unattended (collector) scan can be
        // diagnosed from the status alone: what paging hit, and what the
        // page's own data held at that moment.
        const pd = window.__reactRouterDataRouter?.state?.loaderData?.[TRIPS_ROUTE];
        const pageData = !pd ? 'no trips route data'
          : Array.isArray(pd.lifetimeSavingsRows) ? pd.lifetimeSavingsRows.length + ' rows' : 'no rows field';
        const detail = `paging: ${sweep.reason || 'no rows'} at page ${sweep.pages}; page data: ${pageData}`
          + (pd && pd.mobileSignInRequired ? '; site asks to sign in' : '')
          + `; on ${location.pathname}`;
        setScanStatus(siteInMaintenance()
          ? 'error: site maintenance — trips unreadable'
          : `error: could not read trips (${detail})`);
        toast('Could not read your trips. Wait until the page has loaded, then press Snapshot again.', 'error');
        return;
      }
      if (scanBtn) scanBtn.textContent = `⏳ Capturing ${snap.trips.length} trips…`;
      // Only a router sweep that reached an empty page is a full read. A stopped
      // sweep, or the fiber/loader fallback (page 0, plus whatever View More
      // revealed), is data but PARTIAL — unless the page itself affirmatively
      // says there is nothing more (a small account).
      const okStatus = _tripsSource === 'router'
        ? (sweep.complete ? 'ok'
          : `error: partial — trip paging stopped at page ${sweep.pages} (${sweep.reason})`)
        : (_tripsSource === 'fiber' && getFiberState()?.hasMore === false) ? 'ok'
        : `error: partial — ${_tripsSource} read only (${snap.trips.length} rows; ${sweep.reason})`;

      const snaps      = getSnaps();
      const prevStored = snaps.at(-1);
      // Materialise prev's trips NOW, into an object detached from storage.
      // Writing the ledger or the log can legitimately shed the snapshot those
      // trips live in, and if compare() still had to resolve them afterwards the
      // diff would silently vanish — losing exactly what the change log exists
      // to record. Detached, the diff is computed from memory regardless.
      const prev = prevStored
        ? { ...prevStored, trips: dedupTrips(resolveTrips(prevStored, snaps)) }
        : undefined;
      if (prev) delete prev.tripsRef;

      // Whether this read can be trusted to represent the FULL trip list. Only a
      // complete read may mark absent ledger trips as gone; a short read means
      // "didn't see them", not "they were removed".
      //
      // okStatus is 'ok' only on affirmative proof of the end: the router sweep
      // reached an empty page, or the page's own hasMore === false. A null fiber
      // state means "unknown", and treating unknown as exhausted is how a page-0
      // read would end up marking hundreds of live trips gone.
      let completeRead = okStatus === 'ok';

      // Warn if trip count dropped significantly (likely partial load)
      if (prev) {
        const prevCount = prev.trips.length;
        const newCount  = snap.trips.length;
        // Silent/programmatic snapshots (collector) must NEVER regress the trip
        // count — discard and keep the previous snapshot instead of prompting.
        // Don't stamp prev.lastChecked here: the scan was DISCARDED, not verified,
        // so marking it "✓ Verified just now" would be a lie (lastChecked is only
        // ever shown as the verified timestamp; nothing reads it for control flow).
        if (opts.silent && newCount < prevCount) {
          setScanStatus(`error: partial — read ${newCount} of ${prevCount} trips (kept previous)`);
          toast(`Nothing saved: only ${newCount} of ${prevCount} trips loaded. The snapshot before stays.`, 'warning');
          return;
        }
        const drop = prevCount - newCount;
        if (drop > 5 && newCount < prevCount * 0.95) {
          const ok = confirm(
            `⚠️ This snapshot has ${newCount} trips, but the previous had ${prevCount} (${drop} fewer).\n\n` +
            `This usually means the page didn't finish loading all trips. If you save it, the Changes tab will say that trips are gone, and later that they are new.\n\n` +
            `Save anyway?`
          );
          if (!ok) {
            setScanStatus(`error: partial — ${newCount} of ${prevCount} trips, discarded`);
            toast('Not saved. Wait until the page has loaded, then press Snapshot again.', 'warning');
            return;
          }
          // Saved on the user's say-so, but still a known-short read. The snapshot
          // and diff are theirs to keep; the ledger must NOT conclude from it that
          // the missing trips were removed.
          completeRead = false;
        }
      } else {
        // No previous snapshot to measure against — snapshots can legitimately be
        // empty while the ledger is full (Delete Snapshots, or a prune under quota
        // pressure). Without a baseline the guard above never runs, so a partial
        // read would mark hundreds of live trips `gone`. Use the ledger's own
        // count of still-present trips instead.
        // Measured against what the PREVIOUS scan actually saw, not an all-time
        // non-gone count. The all-time count latches: real removals hold it above
        // the live count, so completeRead stays false, so nothing is ever marked
        // gone, so the count never comes back down. lastSeen advances every scan,
        // making this measure self-correcting.
        const entries = Object.values(getLedger());
        const newest  = entries.reduce((m, e) => (e.lastSeen > m ? e.lastSeen : m), '');
        const seenLastScan = newest ? entries.filter((e) => e.lastSeen === newest).length : 0;
        if (seenLastScan && snap.trips.length < seenLastScan * 0.5) completeRead = false;
      }

      // Fold into the permanent ledger before the SAVE paths below. (The two
      // discard returns above are deliberately earlier: a scan we refused to
      // trust must not advance lastSeen.) The "nothing changed" path writes no
      // snapshot, but lastSeen must still advance so a trip's continued presence
      // stays on record. Only a full read may mark absent trips gone.
      persistLedger._trimmedLog = 0;
      const ledgerOk  = updateLedger(snap.trips, snap.ts, completeRead);
      const ledgerAte = persistLedger._trimmedLog || 0;

      // `prev` is detached from storage, so the diff below is unaffected by any
      // shedding updateLedger just did. Only the array we WRITE has to be fresh.
      const freshSnaps = () => getSnaps();

      // Compare with previous to determine what to store
      if (prev) {
        const diff = compare(prev, snap, snaps);
        const tripsChanged   = diff.added.length > 0 || diff.removed.length > 0 || diff.modified.length > 0;
        const summaryChanged = diff.summary.length > 0;

        if (!tripsChanged && !summaryChanged) {
          // Nothing changed — just mark verified, on the STORED object (the
          // detached copy would be thrown away). If pruning already removed it,
          // there is nothing to stamp and nothing lost.
          // "Verified" only on a COMPLETE read: a partial read that happens to
          // match proves nothing about the trips it didn't load.
          const live = freshSnaps();
          const stored = live.find((s) => s.ts === prevStored.ts);
          if (stored && completeRead) {
            stored.lastChecked = new Date().toISOString();
            stored.summaryAt = snap.summaryAt; // the balance just compared equal was read then
          }
          const verifyRes = putSnaps(live);
          // snapsOptional: the only unsaved thing here is a cosmetic lastChecked
          // stamp. Nothing was lost, so this must not mark the account untrusted.
          setScanStatus(writeStatus(okStatus, { ledgerOk, snaps: verifyRes, snapsOptional: true }));
          toast(completeRead
            ? `No changes (${snap.trips.length} trips checked)`
            : `No changes in the ${snap.trips.length} trips that loaded, but not all trips did`, completeRead ? 'info' : 'warning');
          warnIfPruned({ snaps: verifyRes, ledgerOk, ledgerAte });
          refreshUI();
          return;
        }

        const parts = diffParts(diff);

        // The LOG is written before snapshots. putLog sheds snapshots to make room
        // for changes, so writing snapshots first would hand that space straight
        // back — and leave the reported snapshot count stale. putSnaps never
        // touches the log, so this direction has no reverse interference.
        const log = getLog();
        log.push(diff);
        const logRes = putLog(log);

        // Only now decide how to store the trips, against what actually survived.
        const live = freshSnaps();
        if (!tripsChanged && summaryChanged) {
          // Only dashboard stats changed — point at prev's trip source by ts
          // (order-independent). Flatten if prev is itself a ts-keyed stats-only
          // snap; never propagate a legacy numeric ref. Requires the target to
          // still exist — putLog may have shed it — else keep trips inline.
          const refTarget = (typeof prevStored.tripsRef === 'string') ? prevStored.tripsRef : prevStored.ts;
          if (live.some((s) => s.ts === refTarget)) {
            snap.tripsRef = refTarget;
            delete snap.trips;
          }
        }

        // If the change entry itself was lost, do NOT advance the baseline. The
        // next scan must still diff against the old snapshot, or the unrecorded
        // change becomes permanently undetectable — and storage is full anyway,
        // so adding a snapshot would only make it worse.
        const snapsRes = logRes.ok ? putSnaps((live.push(snap), live)) : { dropped: 0, ok: true };

        setScanStatus(writeStatus(okStatus, { ledgerOk, log: logRes, snaps: snapsRes }));
        const tripCount = snap.trips?.length || dedupTrips(resolveTrips(snap, live)).length;
        if (snapsRes.ok && logRes.ok) toast(`Snapshot saved (${tripCount} trips) — Changes: ${parts.join(', ')}`, 'warning');
        else toast(NOT_SAVED, 'error');
        warnIfPruned({ snaps: snapsRes, log: logRes, ledgerOk, ledgerAte });
        refreshUI();
        return;
      }

      const live = freshSnaps();
      live.push(snap);
      const snapsRes = putSnaps(live);
      setScanStatus(writeStatus(okStatus, { ledgerOk, snaps: snapsRes }));
      if (snapsRes.ok) toast(`Snapshot saved with ${snap.trips.length} trips`, 'success');
      else toast(NOT_SAVED, 'error');
      warnIfPruned({ snaps: snapsRes, ledgerOk, ledgerAte });
      refreshUI();
    } catch (e) {
      setScanStatus('error: ' + ((e && e.message) || 'scan failed'));
      toast('Scan failed: ' + ((e && e.message) || e), 'error');
    } finally {
      // Signal scan completion (ANY exit path: saved / unchanged / discarded /
      // empty / "could not read") so the multi-account collector can move on
      // immediately instead of waiting out a timeout on a zero-transaction account.
      try { localStorage.setItem('c1s_last_scan', String(Date.now())); } catch (_) {}
      // Trips are fetched page by page in the background, so nothing on the
      // page is used up: the button is ready for another snapshot right away.
      if (scanBtn) { scanBtn.disabled = false; scanBtn.innerHTML = scanBtnHtml; }
    }
  }

  // ── Cross-page action: snapshot works from any COS page ──────────────
  // Trip data only exists on the lifetime-savings page. If the Snapshot
  // button is pressed elsewhere, set a one-shot flag and navigate there;
  // init() picks up the flag on arrival and runs the snapshot automatically.
  const SNAPSHOT_PATH = '/my-rewards/lifetime-savings';
  const AUTO_SNAPSHOT_FLAG = 'crt-auto-snapshot';
  const onSnapshotPage = () => location.pathname.replace(/\/+$/, '') === SNAPSHOT_PATH;

  function requestSnapshot(opts) {
    // Even when already on the page, wait for the trips list to render before
    // scanning — programmatic callers (e.g. the multi-account collector) fire this
    // right after navigation, before the data has hydrated.
    if (onSnapshotPage()) { waitForSnapshotReady(() => scanAndSave(opts)); return; }
    try { sessionStorage.setItem(AUTO_SNAPSHOT_FLAG, '1'); } catch (_) {}
    location.href = SNAPSHOT_PATH;
  }

  // Wait for the trip DATA, then run cb. The trips container is already in the
  // server HTML 1–3 s before the site's app starts (measured with a slowed CPU:
  // box at ~0.8 s, router + trip rows at ~2.5–3.9 s), so a scan started on the
  // box alone — which is what the collector's instant snapshot did — found no
  // router, no rows, and reported "could not read trips". After ~30 s, scan
  // anyway so the status records what was (not) there instead of nothing.
  function snapshotDataReady() {
    const ld = window.__reactRouterDataRouter?.state?.loaderData?.[TRIPS_ROUTE];
    return !!(ld && Array.isArray(ld.lifetimeSavingsRows));
  }
  function waitForSnapshotReady(cb, tries = 0) {
    if (document.querySelector('.savings-trips-container') && snapshotDataReady()) { cb(); return; }
    if (tries > 120) { cb(); return; }
    setTimeout(() => waitForSnapshotReady(cb, tries + 1), 250);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  COMPARE
  // ═══════════════════════════════════════════════════════════════════

  function compare(a, b, snaps = []) {
    const diff = {
      ts: new Date().toISOString(), oldTs: a.ts, newTs: b.ts,
      summary: [], added: [], removed: [], modified: [], total: 0,
    };

    // Summary
    const sKeys = new Set([...Object.keys(a.summary || {}), ...Object.keys(b.summary || {})]);
    for (const k of sKeys) {
      const ov = norm((a.summary || {})[k]);
      const nv = norm((b.summary || {})[k]);
      if (ov !== nv) diff.summary.push({ field: k, old: ov || '(absent)', new: nv || '(absent)' });
    }

    // Trips — resolve refs, re-key legacy null|null _ids
    const aTrips = resolveTrips(a, snaps);
    const bTrips = b.trips || resolveTrips(b, snaps);
    const oMap = new Map(dedupTrips(aTrips).map((t) => [t._id, t]));
    const nMap = new Map(dedupTrips(bTrips).map((t) => [t._id, t]));

    for (const [id, t] of nMap) {
      if (!oMap.has(id)) { diff.added.push(t); continue; }
      const old = oMap.get(id);
      const changes = [];
      for (const f of FIELDS) {
        if (f.computed) continue;
        if (norm(old[f.key]) !== norm(t[f.key])) {
          changes.push({ field: f.key, old: norm(old[f.key]) || '(absent)', new: norm(t[f.key]) || '(absent)' });
        }
      }
      if (changes.length) diff.modified.push({ trip: t, oldTrip: old, changes });
    }

    for (const [id, t] of oMap) {
      if (!nMap.has(id)) diff.removed.push(t);
    }

    diff.total = diff.summary.length + diff.added.length + diff.removed.length + diff.modified.length;
    return diff;
  }

  // Trips that LOST GROUND between the two most recent snapshots: a Pending/Eligible
  // trip that VANISHED (reward at risk) or flipped to a rejected status. Drives the
  // Overview warning card — turns silently-logged regressions into a visible alert.
  function findRegressions(snaps) {
    if (snaps.length < 2) return [];
    const isGood = (st) => st === 'Pending' || st === 'Eligible';
    const isBad = (st) => /ineligib|revers|cancel|deni|declin|return|reject/i.test(st || '');
    const oldTrips = dedupTrips(resolveTrips(snaps.at(-2), snaps));
    const newTrips = dedupTrips(resolveTrips(snaps.at(-1), snaps));
    const nMap = new Map(newTrips.map((t) => [t._id, t]));
    // If the newest snapshot loaded NOTABLY fewer trips (>10% drop), it's likely a
    // partial/incomplete load — suppress "vanished" (a missing trip is probably just
    // unloaded, not lost). Status regressions (trip present in BOTH) stay reliable.
    const maybePartial = newTrips.length < oldTrips.length * 0.9;
    const out = [];
    for (const t of oldTrips) {
      const cur = nMap.get(t._id);
      if (!cur) { if (!maybePartial && isGood(t.status)) out.push({ vendor: t.vendor, rewards: t.rewardsAmount, from: t.status, to: 'gone' }); }
      else if (isGood(t.status) && isBad(cur.status)) out.push({ vendor: cur.vendor, rewards: cur.rewardsAmount, from: t.status, to: cur.status });
    }
    return out;
  }

  // ═══════════════════════════════════════════════════════════════════
  //  EXPORT
  // ═══════════════════════════════════════════════════════════════════

  function dl(name, content, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const ds = () => localDS();

  // A short, filename-safe account label so exports from different profiles don't
  // collide (all 8 profiles otherwise write the same c1s-rewards-<date>.json and
  // overwrite each other in Downloads). Detect once from initialState (email
  // local-part, else name), cache it, and fall back to no tag when nothing is
  // detectable — strictly an improvement, never a regression.
  function accountTag() {
    try { const cached = localStorage.getItem('crt_account_tag'); if (cached) return cached; } catch (_) {}
    let raw = '';
    try {
      const s = pageInitialState() || {};
      const email = (s.user && s.user.email) || (s.account && s.account.email) || (s.currentUser && s.currentUser.email);
      if (typeof email === 'string' && email.includes('@')) raw = email.split('@')[0];
      else if (typeof (s.user && s.user.name) === 'string') raw = s.user.name;
    } catch (_) {}
    const tag = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '');
    if (tag) { try { localStorage.setItem('crt_account_tag', tag); } catch (_) {} }
    return tag;
  }
  const fnameStem = (base) => { const t = accountTag(); return t ? `${base}-${t}` : base; };

  function exportCSV() {
    const snaps = getSnaps();
    const s = snaps.at(-1);
    const resolved = s ? resolveTrips(s, snaps) : [];
    if (!resolved.length) return toast('There are no trips yet. Press Snapshot first.', 'warning');
    const trips = dedupTrips(resolved);
    const cols = FIELDS.map((f) => f.key);
    const hdrs = FIELDS.map((f) => f.csv || f.label); // the names in the file stay, for people who already use it
    let csv = hdrs.map((h) => `"${h}"`).join(',') + '\n';
    for (const t of trips) {
      csv += cols.map((c) => `"${String(t[c] ?? '').replace(/"/g, '""')}"`).join(',') + '\n';
    }
    dl(`${fnameStem('c1s-rewards')}-${ds()}.csv`, csv, 'text/csv');
    toast('CSV exported', 'success');
  }

  function exportJSON() {
    const snaps = getSnaps();
    const s = snaps.at(-1);
    if (!s) return toast('There are no trips yet. Press Snapshot first.', 'warning');
    const out = { ...s, trips: resolveTrips(s, snaps) };
    delete out.tripsRef;
    dl(`${fnameStem('c1s-rewards')}-${ds()}.json`, JSON.stringify(out, null, 2), 'application/json');
    toast('JSON exported', 'success');
  }

  function exportLog() {
    const log = getLog();
    if (!log.length) return toast('There are no changes yet.', 'warning');
    dl(`${fnameStem('c1s-changelog')}-${ds()}.json`, JSON.stringify(log, null, 2), 'application/json');
    toast('Changelog exported', 'success');
  }

  /** Every trip ever seen, newest activity first — the permanent record. */
  function exportLedger() {
    const led = Object.values(getLedger());
    if (!led.length) return toast('There are no trips yet. Press Snapshot first.', 'warning');
    led.sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
    dl(`${fnameStem('c1s-trip-ledger')}-${ds()}.json`, JSON.stringify(led, null, 2), 'application/json');
    toast(`Ledger exported — ${led.length} trips`, 'success');
  }

  function exportAllSnaps() {
    const snaps = getSnaps();
    if (!snaps.length) return toast('There are no snapshots yet. Press Snapshot first.', 'warning');
    // Resolve all tripsRef so export is self-contained
    const out = snaps.map((s) => {
      if (s.tripsRef !== undefined) {
        const resolved = { ...s, trips: resolveTrips(s, snaps) };
        delete resolved.tripsRef;
        return resolved;
      }
      return s;
    });
    dl(`${fnameStem('c1s-all-snapshots')}-${ds()}.json`, JSON.stringify(out, null, 2), 'application/json');
    toast('All snapshots exported', 'success');
  }

  function importSnapshots() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          let imported = [];
          // Accept either an array of snapshots or a single snapshot
          if (Array.isArray(data)) imported = data;
          else if (data.ts && (data.trips || data.tripsRef !== undefined)) imported = [data];
          else { toast('This is not a file from Export → All snapshots.', 'error'); return; }

          // Validate structure
          const valid = imported.filter((s) => s.ts && (Array.isArray(s.trips) || s.tripsRef !== undefined));
          if (!valid.length) { toast('No valid snapshots found in file.', 'error'); return; }

          const existing = getSnaps();
          const existingTs = new Set(existing.map((s) => s.ts));
          const newSnaps = valid.filter((s) => !existingTs.has(s.ts));

          if (!newSnaps.length) { toast('All snapshots already exist.', 'info'); return; }

          // ts-keyed tripsRef survives the sort (resolved by ts, not position),
          // but legacy NUMERIC positional refs break once reordered — inline
          // those trips before merging so the sort can't strand them.
          const fixLegacyRef = (s, src) => {
            if (typeof s.tripsRef !== 'number') return s;
            const out = { ...s, trips: resolveTrips(s, src) };
            delete out.tripsRef;
            return out;
          };
          const merged = [
            ...existing.map((s) => fixLegacyRef(s, existing)),
            ...newSnaps.map((s) => fixLegacyRef(s, valid)),
          ].sort((a, b) => a.ts.localeCompare(b.ts));

          // Fold imported trips into the ledger FIRST. Snapshots are a budgeted
          // cache now, so putSnaps below may immediately prune most of this
          // import away — without this the documented Export → Import restore
          // path could not actually restore the permanent record.
          // `complete: false`: an archived snapshot omitting a trip says nothing
          // about whether it was removed.
          const led = getLedger();
          let seeded = 0;
          for (const s of merged) {
            const trips = dedupTrips(resolveTrips(s, merged));
            if (trips.length) { foldIntoLedger(led, trips, s.ts, false); seeded++; }
          }
          const ledgerOk = seeded ? persistLedger(led) : true;

          // persistLedger may have shed stored snapshots, and shedding REPAIRS the
          // survivors' tripsRef (inlining or re-pointing them). `merged` holds the
          // pre-shed objects, so filtering it by surviving ts would write back
          // stale refs that no longer resolve — a survivor that read 20 trips would
          // read 0, silently breaking the compare baseline. Take the survivors from
          // storage (already repaired) and add only the imported entries.
          const toWrite = mergeForImport(getSnaps(), merged);

          const snapsRes = putSnaps(toWrite);
          refreshUI();
          if (ledgerOk) {
            toast(`Imported ${newSnaps.length} snapshot(s). Total: ${toWrite.length}`, 'success');
          } else {
            toast(`Imported ${newSnaps.length} snapshot(s), but the trip ledger could NOT be saved — storage is full.`, 'error');
          }
          warnIfPruned({ snaps: snapsRes, ledgerOk });
        } catch (e) {
          toast('Failed to parse file: ' + e.message, 'error');
        }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  // ═══════════════════════════════════════════════════════════════════
  //  TOAST
  // ═══════════════════════════════════════════════════════════════════

  function toast(msg, type = 'info') {
    let el = $('#crt-toast');
    if (!el) { el = document.createElement('div'); el.id = 'crt-toast'; document.body.appendChild(el); }
    el.className = type;
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 4000);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  BUILD UI
  // ═══════════════════════════════════════════════════════════════════

  function buildUI() {
    // Idempotent: bail if our nodes are already mounted. Lets ensureMounted()
    // re-inject after a heavy host re-render wipes us, without duplicating UI.
    if (document.getElementById('crt-toggle')) return;
    // Overlay
    const ov = document.createElement('div');
    ov.id = 'crt-ov';
    document.body.appendChild(ov);

    // Toggle
    const toggle = document.createElement('div');
    toggle.id = 'crt-toggle';
    toggle.classList.add(themeClass());
    toggle.title = 'Rewards Tracker: all your shopping trips, what they pay you, and what changed';
    toggle.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 20V10"/><path d="M18 20V4"/><path d="M6 20v-4"/>
      </svg>
      <span id="crt-badge"></span>`;
    document.body.appendChild(toggle);
    positionMyFab();
    scheduleFan();

    // Panel
    const panel = document.createElement('div');
    panel.id = 'crt-panel';
    panel.classList.add(themeClass());
    panel.style.width = getWidth() + 'px';
    panel.style.maxWidth = '96vw';

    panel.innerHTML = `
      <div id="crt-resize"></div>
      <div class="crt-hdr">
        <div class="crt-hdr-l">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/><path d="M16 8l-4 4-2-2-3 3"/><polyline points="16 12 16 8 12 8"/>
          </svg>
          <span>Rewards Tracker</span>
          <span id="crt-acct" style="display:none"></span>
        </div>
        <div class="crt-hdr-r">
          <button id="crt-theme-btn" title="Light or dark">
            <svg id="crt-ico-sun" width="12" height="12" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/>
              <line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/>
              <line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
            </svg>
            <svg id="crt-ico-moon" width="12" height="12" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
              style="display:none">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
            </svg>
          </button>
          <button id="crt-close-btn" title="Close">✕</button>
        </div>
      </div>
      <div id="crt-acct-banner" style="display:none"></div>

      <div class="crt-tabs">
        <button class="on" data-t="overview">Overview</button>
        <button data-t="changes">Changes</button>
        <button data-t="data">Data</button>
        <button data-t="settings">Settings</button>
      </div>

      <div class="crt-acts">
        <button class="crt-btn primary" id="crt-scan" title="Reads all your shopping trips and saves them with the date. The next snapshot then shows what changed" style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
          Snapshot
        </button>
        <div style="margin-left:auto;display:flex;gap:6px;align-items:center">
          <div class="crt-exp-wrap">
            <button class="crt-btn" id="crt-exp-btn" title="Save your trips, the snapshots or the change history as a file" style="display:flex;align-items:center;gap:5px;flex-shrink:0">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              Export ▾
            </button>
            <div class="crt-exp-menu" id="crt-exp-menu">
              <button data-x="csv">📄 Latest snapshot (CSV, for Excel)</button>
              <button data-x="json">{ } Latest snapshot (JSON, for programs)</button>
              <button data-x="log">📋 Change history</button>
              <button data-x="ledger">🗄️ Trip ledger (every trip ever seen)</button>
              <button data-x="all">📦 All snapshots (to bring back with Import)</button>
            </div>
          </div>
          <button class="crt-btn" id="crt-imp-btn" title="Bring back snapshots from a file that you saved with Export → All snapshots" style="display:flex;align-items:center;gap:5px;flex-shrink:0">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
            Import
          </button>
        </div>
      </div>

      <div class="crt-body">
        <div class="crt-pane on" id="pn-overview"></div>
        <div class="crt-pane" id="pn-changes"></div>
        <div class="crt-pane" id="pn-data"></div>
        <div class="crt-pane" id="pn-settings"></div>
      </div>`;

    document.body.appendChild(panel);

    // ── Wire events ──
    toggle.addEventListener('click', () => panelOpen(true));
    ov.addEventListener('click', () => panelOpen(false));
    $('#crt-close-btn').addEventListener('click', () => panelOpen(false));
    $('#crt-theme-btn').addEventListener('click', toggleTheme);
    $('#crt-scan').addEventListener('click', requestSnapshot);

    for (const btn of $$('.crt-tabs button', panel)) {
      btn.addEventListener('click', () => {
        for (const b of $$('.crt-tabs button', panel)) b.classList.remove('on');
        for (const p of $$('.crt-pane', panel)) p.classList.remove('on');
        btn.classList.add('on');
        $(`#pn-${btn.dataset.t}`).classList.add('on');
      });
    }

    const expBtn  = $('#crt-exp-btn');
    const expMenu = $('#crt-exp-menu');
    expBtn.addEventListener('click', (e) => { e.stopPropagation(); expMenu.classList.toggle('open'); });
    const expActions = { csv: exportCSV, json: exportJSON, log: exportLog, ledger: exportLedger, all: exportAllSnaps };
    for (const item of $$('.crt-exp-menu button')) {
      item.addEventListener('click', () => { expMenu.classList.remove('open'); expActions[item.dataset.x]?.(); });
    }
    $('#crt-imp-btn').addEventListener('click', importSnapshots);

    initResize();
    applyTheme();
    refreshUI();
  }

  // ── Resize ──
  // Drag state is module-level so the document-level mousemove/mouseup can be
  // attached ONCE (in wireGlobalListeners), even though the resize handle is
  // re-created every time buildUI() re-injects after a host-page DOM wipe.
  let _resizeDragging = false, _resizeStartX = 0, _resizeStartW = 0;
  function initResize() {
    const handle = $('#crt-resize');
    if (!handle) return;
    // Element-level listener: re-created with the panel each buildUI, GCs cleanly.
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const panel = $('#crt-panel');
      _resizeDragging = true; _resizeStartX = e.clientX; _resizeStartW = panel.offsetWidth;
      handle.classList.add('dragging');
      document.body.style.cursor = 'ew-resize';
      document.body.style.userSelect = 'none';
    });
  }

  // Document-level listeners that must attach EXACTLY ONCE for the page lifetime
  // (buildUI may re-run on re-injection). They look elements up live by id rather
  // than closing over a specific re-created node, so no per-rebuild leak.
  let _globalListenersWired = false;
  function wireGlobalListeners() {
    if (_globalListenersWired) return;
    _globalListenersWired = true;

    // Dismiss the export menu on any outside click.
    document.addEventListener('click', () => $('#crt-exp-menu')?.classList.remove('open'));

    // Panel resize drag.
    document.addEventListener('mousemove', (e) => {
      if (!_resizeDragging) return;
      const panel = $('#crt-panel');
      if (!panel) return;
      panel.style.width = Math.max(500, Math.min(window.innerWidth * 0.96, _resizeStartW + (_resizeStartX - e.clientX))) + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (!_resizeDragging) return;
      _resizeDragging = false;
      $('#crt-resize')?.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      const panel = $('#crt-panel');
      if (panel) putWidth(panel.offsetWidth);
    });
  }

  // ── FAB roster positioning ──
  const FAB_ROSTER = ['cos-sorter-toggle', 'crt-toggle', 'cos-rrl-fab', 'cos-gcw-fab'];
  const MY_FAB_ID  = 'crt-toggle';
  const FAB_SIZE   = 52;
  const FAB_GAP    = 12;
  const FAB_BOTTOM = 24;
  const FAB_BASE_LEFT = 24;

  function positionMyFab() {
    const myFab = document.getElementById(MY_FAB_ID);
    if (!myFab) return;
    const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
    if (myIdx < 0) return;
    // Stacked at slot 0 until we fan; once fanned, COMPACT — count only the apps
    // actually present before me, so a missing/uninstalled app leaves NO gap. We
    // fan straight to the tight slot and never shuffle left to fill a hole later.
    let slot = 0;
    if (_fanned) {
      for (let i = 0; i < myIdx; i++) {
        const el = document.getElementById(FAB_ROSTER[i]);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        slot++;
      }
    }
    const left = FAB_BASE_LEFT + slot * (FAB_SIZE + FAB_GAP);
    // Snap (no animation) the first placement of a freshly-mounted FAB so it
    // appears at its slot instead of sliding in from the CSS default.
    if (!myFab.style.left) {
      myFab.style.transition = 'none';
      myFab.style.left = left + 'px';
      void myFab.offsetWidth;
      myFab.style.transition = '';
    } else {
      myFab.style.left = left + 'px';
    }
    myFab.style.right = 'auto';
    myFab.style.bottom = FAB_BOTTOM + 'px';
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }
  const repositionDebounced = debounce(positionMyFab, 200);

  // Stack-then-fan: this button mounts at the first-from-left spot (slot 0) like
  // its siblings, then fans out to the RIGHT to its real slot once all apps are
  // loaded. This app mounts last (window.load + 800ms), so by the time it's here
  // crt-toggle exists and everyone fans together, staggered by index.
  let _fanned = false;
  function scheduleFan() {
    if (_fanned) { positionMyFab(); return; }
    const t0 = Date.now();
    const fan = () => {
      if (_fanned) return;
      const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
      setTimeout(() => { if (_fanned) return; _fanned = true; positionMyFab(); }, myIdx * 110); // spread out one by one
    };
    const poll = () => {
      if (_fanned) return;
      if (document.getElementById('crt-toggle')) { fan(); return; }                 // all apps loaded (we're the last)
      const settled = document.readyState === 'complete' && Date.now() - t0 > 1000;
      if (settled || Date.now() - t0 > 8000) { fan(); return; }
      setTimeout(poll, 80);
    };
    poll();
  }

  function closeSiblingPanels() {
    // COS Gift Card Wallet (Shadow DOM, public API)
    try { if (window.__cosGCW?.isPanelOpen?.()) window.__cosGCW.closePanel(); } catch (_) {}
    // COS Rewards Redemption List (Shadow DOM, public API)
    try { if (window.__cosRRL?.isPanelOpen?.()) window.__cosRRL.closePanel(); } catch (_) {}
    // COS Offer Sorter
    const sorterPanel = document.getElementById('cos-sorter-panel');
    if (sorterPanel && getComputedStyle(sorterPanel).display !== 'none') {
      document.getElementById('cos-sorter-toggle')?.click();
    }
  }

  function panelOpen(open) {
    const p = $('#crt-panel');
    const o = $('#crt-ov');
    if (open) { closeSiblingPanels(); p.classList.add('open'); o.classList.add('open'); refreshUI(); }
    else      { p.classList.remove('open'); o.classList.remove('open'); }
  }

  // Public panel-control API — stable interop for sibling userscripts
  // (Sorter, RRL) so they can coordinate mutually-exclusive panel state
  // and trigger a snapshot. Mirrors window.__cosRRL / window.__cosSorter.
  window.__crtTracker = {
    isPanelOpen: () => !!$('#crt-panel')?.classList.contains('open'),
    openPanel:   () => panelOpen(true),
    closePanel:  () => panelOpen(false),
    togglePanel: () => panelOpen(!$('#crt-panel')?.classList.contains('open')),
    snapshot:    (opts) => requestSnapshot(opts),
  };

  // ═══════════════════════════════════════════════════════════════════
  //  RENDERERS
  // ═══════════════════════════════════════════════════════════════════

  function refreshUI() {
    renderOverview();
    renderChanges();
    renderData();
    renderSettings();
    renderBadge();
  }

  const STATUS_COLORS = {
    Pending: '#f59e0b', Eligible: '#10b981', Ineligible: '#ef4444',
    Credited: '#22d3ee', Redeemed: '#818cf8', Paid: '#0ea5e9',
    Confirmed: '#22c55e', Adjusted: '#a78bfa', Reversed: '#f43f5e',
    Denied: '#be123c', Unknown: '#a7a096',
  };

  // ── Overview ──
  /** Build a table that splits into 2 side-by-side columns when rows > threshold.
   *  leftCols = number of leading columns that stay left-aligned (default 1). */
  function splitTable(headers, rows, threshold = 6, leftCols = 1) {
    const thAlign = (i) => i < leftCols ? '' : ' style="text-align:right"';
    const tdAlign = (i) => i < leftCols ? '' : ' style="text-align:right"';
    const headHtml = `<tr>${headers.map((h2, i) => `<th${thAlign(i)}>${h2}</th>`).join('')}</tr>`;
    const rowHtml = (r) => `<tr>${r.map((c, i) => `<td${tdAlign(i)}>${c}</td>`).join('')}</tr>`;

    if (rows.length <= threshold) {
      return `<div class="crt-stbl"><table><thead>${headHtml}</thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`;
    }

    const mid = Math.ceil(rows.length / 2);
    const left  = rows.slice(0, mid);
    const right = rows.slice(mid);

    return `<div class="crt-split crt-stbl">
      <table><thead>${headHtml}</thead><tbody>${left.map(rowHtml).join('')}</tbody></table>
      <table><thead>${headHtml}</thead><tbody>${right.map(rowHtml).join('')}</tbody></table>
    </div>`;
  }

  function renderOverview() {
    const el    = $('#pn-overview');
    const snaps = getSnaps();
    const s     = snaps.at(-1);

    if (!s) {
      // Still show Trip Watch with no snapshots — otherwise you couldn't add a
      // purchase to track BEFORE you've ever snapshotted (which is the whole point).
      el.innerHTML = emptyState('📸', 'No snapshots yet', `Press Snapshot above. It reads all your shopping trips: the purchases that Capital One Shopping saw, and what each one pays you. Every later snapshot shows what changed.`) + renderTripWatch();
      wireTripWatch();
      return;
    }

    const sm  = s.summary;
    const cur = sm.currency || 'USD';
    const opts = getOpts();
    const hideZero = true; // By Vendor & payouts always omit $0-reward rows
    const trips = dedupTrips(resolveTrips(s, snaps));

    // Aggregate stats
    let totalRewards = 0, totalSavings = 0;
    let pendingRewards = 0, pendingCount = 0, nearestPayoutIso = null;
    trips.forEach((t) => {
      if (typeof t.rewardsAmount === 'number')  totalRewards  += t.rewardsAmount;
      if (typeof t.couponsSavings === 'number') totalSavings  += t.couponsSavings;
      // "Pending" = rewards earned but not yet paid out — still counting down
      // to their payout date. C1S marks these with the literal "Pending" status.
      if (t.status === 'Pending') {
        pendingCount++;
        if (typeof t.rewardsAmount === 'number') pendingRewards += t.rewardsAmount;
        if (t.payoutAt && (!nearestPayoutIso || t.payoutAt < nearestPayoutIso)) nearestPayoutIso = t.payoutAt;
      }
    });

    // Pending sub-label: nearest upcoming payout among pending trips.
    let pendingSub = `${pendingCount} trip${pendingCount === 1 ? '' : 's'}`;
    if (nearestPayoutIso) {
      const pd = parseDateish(nearestPayoutIso), td = new Date();
      const days = Math.round(
        (new Date(pd.getFullYear(), pd.getMonth(), pd.getDate()) -
         new Date(td.getFullYear(), td.getMonth(), td.getDate())) / 86400000);
      pendingSub = days < 0 ? 'a payout is late' : `next ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days'}`;
    }

    // Regression warning — trips that lost ground since the previous snapshot
    // (a Pending/Eligible trip that vanished or flipped to a rejected status).
    let h = '';
    const regressions = findRegressions(snaps);
    if (regressions.length) {
      const lost = regressions.reduce((sum, r) => sum + (typeof r.rewards === 'number' ? r.rewards : 0), 0);
      const rows = regressions.slice(0, 8).map((r) =>
        `<li>${esc(r.vendor || 'Unknown')} — <b>${esc(r.from)} → ${esc(r.to)}</b>${typeof r.rewards === 'number' && r.rewards > 0 ? ` (${fmtMoney(r.rewards, cur)})` : ''}</li>`).join('');
      h += `<div class="crt-warn" style="margin-bottom:14px"><span class="wico">⚠️</span><div>
        <b>${regressions.length} trip${regressions.length === 1 ? '' : 's'} got worse since the last snapshot${lost > 0 ? ` · ${fmtMoney(lost, cur)} at risk` : ''}</b>
        <ul style="margin:6px 0 0;padding-left:18px;line-height:1.7">${rows}${regressions.length > 8 ? `<li>…and ${regressions.length - 8} more</li>` : ''}</ul>
      </div></div>`;
    }

    // Summary cards — snapshot-specific stats (page already shows lifetime/available).
    // One row of 4 (compact type); drops back to 2×2 via container query when the
    // panel is resized narrow (see .crt-grid.quad CSS).
    h += `<div class="crt-grid quad">
      <div class="crt-card"><div class="lb">Shopping trips</div><div class="vl">${trips.length}</div></div>
      <div class="crt-card crt-card-accent" title="Rewards of trips that are on their way: earned, but not paid to you yet"><div class="lb">On the way</div><div class="vl">${fmtMoney(pendingRewards, cur)}</div><div class="sub">${esc(pendingSub)}</div></div>
      <div class="crt-card" title="The rewards of all these trips together, paid or not"><div class="lb">All rewards</div><div class="vl">${fmtMoney(totalRewards, cur)}</div></div>
      <div class="crt-card" title="What coupons from Capital One Shopping saved you on these trips"><div class="lb">Coupon savings</div><div class="vl">${fmtMoney(totalSavings, cur)}</div></div>
    </div>`;

    // Status bar
    const statuses = {};
    trips.forEach((t) => { statuses[t.status || 'Unknown'] = (statuses[t.status || 'Unknown'] || 0) + 1; });
    const total = Math.max(trips.length, 1);
    const sorted = Object.entries(statuses).sort((a, b) => b[1] - a[1]);

    let segments = '', legend = '';
    for (const [st, n] of sorted) {
      const pct = (n / total) * 100;
      const col = STATUS_COLORS[st] || '#a7a096';
      segments += `<div style="width:${pct}%;background:${col}" title="${esc(st)}: ${n} (${pct.toFixed(1)}%)"></div>`;
      legend += `<span><span class="crt-seg-dot" style="background:${col}"></span>${esc(st)} ${n} (${pct.toFixed(1)}%)</span>`;
    }

    h += `<div class="crt-card full" style="margin-bottom:14px">
      <div class="lb" style="margin-bottom:8px">Status of your trips</div>
      <div class="crt-seg">${segments}</div>
      <div class="crt-seg-leg" style="margin-top:8px">${legend}</div>
    </div>`;

    // Vendors
    const vendors = {};
    trips.forEach((t) => {
      const v = t.vendor || 'Unknown';
      if (!vendors[v]) vendors[v] = { count: 0, rewards: 0, purchase: 0 };
      vendors[v].count++;
      if (typeof t.rewardsAmount === 'number')  vendors[v].rewards += t.rewardsAmount;
      if (typeof t.purchaseAmount === 'number') vendors[v].purchase += t.purchaseAmount;
    });
    const vEntries = Object.entries(vendors).sort((a, b) => b[1].rewards - a[1].rewards)
      .filter(([, d]) => !(hideZero && d.rewards === 0));
    if (vEntries.length) {
      const vTableRows = vEntries.map(([v, d]) => {
        const rate = d.purchase > 0 ? ((d.rewards / d.purchase) * 100).toFixed(1) + '%' : '—';
        return [esc(v), `${d.count}`, fmtMoney(d.purchase), fmtMoney(d.rewards), rate];
      });
      const vTable = splitTable(['Store', 'Trips', 'Purchased', 'Rewards', '<abbr title="Rewards ÷ what you paid" style="text-decoration:underline dotted;cursor:help">Rate</abbr>'], vTableRows);
      h += accordion('🏪', 'By store', vTable);
    }

    // Payouts — past (already-paid) dates are always hidden here; the full
    // payout history lives in the Data tab, so no toggle needed.
    const hidePaid = true;
    const now = new Date();

    // Group trips by payout DATE (always by date-only, regardless of show-time setting)
    const payoutsMap = {};
    trips.forEach((t) => {
      // Only money actually owed: Ineligible/Reversed/Paid rows keep their
      // payoutAt date but aren't expected payouts.
      if (!t.payoutAt || t.status !== 'Pending') return;
      const groupKey = fmtDateShort(t.payoutAt);
      if (!payoutsMap[groupKey]) payoutsMap[groupKey] = { count: 0, amount: 0, isoKey: t.payoutAt, vendors: new Set() };
      payoutsMap[groupKey].count++;
      if (typeof t.rewardsAmount === 'number') payoutsMap[groupKey].amount += t.rewardsAmount;
      if (t.vendor) payoutsMap[groupKey].vendors.add(t.vendor);
    });

    const pTableRows = [];
    for (const [d, v] of Object.entries(payoutsMap).sort((a, b) => a[1].isoKey.localeCompare(b[1].isoKey))) {
      if (hideZero && v.amount === 0) continue;
      // parseDateish, NOT new Date(): a date-only "2026-08-08" parses as UTC
      // midnight = the prior EVENING in US timezones, which hid today's payout
      // and labelled tomorrow's TODAY.
      const payDate = parseDateish(v.isoKey);
      const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const payLocal   = new Date(payDate.getFullYear(), payDate.getMonth(), payDate.getDate());
      if (hidePaid && payLocal < todayLocal) continue;
      const daysUntil  = Math.round((payLocal - todayLocal) / 86400000);
      // Countdown for every not-yet-paid payout (accent when due within a week).
      let soonTag = '';
      if (daysUntil >= 0) {
        const txt = daysUntil === 0 ? 'TODAY' : daysUntil === 1 ? 'TOMORROW' : 'in ' + daysUntil + 'd';
        soonTag = ` <span class="crt-cd${daysUntil <= PAYOUT_SOON_DAYS ? ' soon' : ''}">${txt}</span>`;
      }
      const vList = [...v.vendors];
      const vendorTxt = vList.length <= 2
        ? vList.map(esc).join(', ')
        : `${esc(vList[0])}, ${esc(vList[1])} <span style="opacity:.5">+${vList.length - 2}</span>`;
      pTableRows.push([esc(d) + soonTag, vendorTxt, `${v.count}`, fmtMoney(v.amount)]);
    }
    const pTable = pTableRows.length
      ? splitTable(['Date', 'Stores', 'Trips', 'Amount'], pTableRows, 6, 2)
      : '<div style="opacity:.4;font-size:12px;padding:4px 0">No upcoming payouts.</div>';
    h += `<div class="crt-ci open" style="margin-top:8px">
      <div class="crt-ci-h" onclick="this.parentElement.classList.toggle('open')">
        <span>📅 Expected payouts</span><span class="arr">▾</span>
      </div>
      <div class="crt-ci-b">
        ${pTable}
      </div>
    </div>`;

    // Recent activity (last 5 trips, expanded by default, with status)
    const recent = [...trips].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
    if (recent.length) {
      let rRows = '';
      for (const t of recent) {
        const stCol = STATUS_COLORS[t.status] || '#a7a096';
        const rate = tripVal(t, 'rate');
        const rateTxt = rate > 0 ? (rate * 100).toFixed(1) + '%' : '—';
        rRows += `<div class="crt-row" style="align-items:center;gap:8px">
          <span style="width:8px;height:8px;border-radius:50%;background:${stCol};flex-shrink:0" title="${esc(t.status || '')}"></span>
          <span style="flex:1;font-weight:500">${esc(t.vendor || '—')}</span>
          <span style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:8px;background:${stCol}22;color:${stCol}">${esc(t.status || '—')}</span>
          <span style="font-weight:600;min-width:70px;text-align:right">${fmtMoney(t.rewardsAmount)}</span>
          <span style="font-size:10px;opacity:.45;min-width:36px;text-align:right" title="Reward rate">${rateTxt}</span>
          <span style="font-size:10px;opacity:.5;min-width:80px;text-align:right">${fmtDateShort(t.createdAt)}</span>
        </div>`;
      }
      h += accordion('⚡', 'Latest trips', rRows, true, ' style="margin-top:8px"');
    }

    // Trip Watch
    h += renderTripWatch();

    const verified = s.lastChecked ? ` · ✓ Checked again, no changes: ${fmtDate(s.lastChecked)}` : '';
    h += `<div class="crt-meta">Snapshots: ${snaps.length} · Last: ${fmtDate(s.ts)} · Total rewards: ${fmtMoney(totalRewards)}${verified}</div>`;
    el.innerHTML = h;

    // Wire Trip Watch
    wireTripWatch();
  }

  // ── Trip Watch ──
  // ── Trip Watch auto-reconcile ──
  const normVendor = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Fuzzy-match an active watch item against the latest snapshot's trips: vendor
  // contains-either-way, the trip is on/after the purchase date (3-day slack), and
  // the trip's purchase amount is within 5% / $2 of a watched amount. Returns the
  // first plausible trip, or null. Answers "did my purchase actually post?".
  function matchWatchToTrips(w, trips) {
    const vkey = normVendor(w.vendor);
    if (!vkey || vkey.length < 2) return null;
    const wDate = w.date ? new Date(w.date + 'T00:00:00').getTime() : 0;
    const amounts = [w.subtotal, w.total, w.amount].filter((x) => typeof x === 'number' && x > 0);
    for (const t of trips) {
      const tv = normVendor(t.vendor);
      if (!tv || !(tv.includes(vkey) || vkey.includes(tv))) continue;
      if (wDate) { const td = new Date(t.createdAt || 0).getTime(); if (td && td < wDate - 3 * 86400000) continue; }
      if (amounts.length && typeof t.purchaseAmount === 'number' &&
          !amounts.some((a) => Math.abs(t.purchaseAmount - a) <= Math.max(2, a * 0.05))) continue;
      return t;
    }
    return null;
  }

  function renderTripWatch() {
    const items = getWatch();
    const active = items.filter((w) => !w.tracked);
    const tracked = items.filter((w) => w.tracked);
    const snaps = getSnaps();
    const latestTrips = snaps.length ? dedupTrips(resolveTrips(snaps.at(-1), snaps)) : [];

    let body = `<div style="font-size:11px;line-height:1.5;margin-bottom:8px;opacity:.7">For a purchase that does not show in your rewards yet. Add it here, and each snapshot looks for it.</div>
    <div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap">
      <input class="crt-inp" id="crt-tw-vendor" placeholder="Store" style="flex:2;min-width:100px">
      <input class="crt-inp" id="crt-tw-subtotal" placeholder="Subtotal" style="flex:1;min-width:70px" type="number" step="0.01">
      <input class="crt-inp" id="crt-tw-total" placeholder="Order total" style="flex:1;min-width:70px" type="number" step="0.01">
      <input class="crt-inp" id="crt-tw-rate" placeholder="% back" style="flex:1 0 76px" type="number" step="0.1">
      <input class="crt-inp" id="crt-tw-cashback" placeholder="$ back" style="flex:1 0 76px" type="number" step="0.01">
      <input class="crt-inp" id="crt-tw-date" type="date" title="The day you bought it" style="flex:1;min-width:100px" value="${localDS()}">
      <button class="crt-btn primary" id="crt-tw-add" style="flex-shrink:0">+ Add</button>
    </div>
    <div style="font-size:10px;margin-bottom:10px;opacity:.45">Subtotal = before tax and shipping. Rewards count from that. Order total = what you paid. Fill in <b>% back</b>, or <b>$ back</b> for a fixed amount, like $100 back when you spend $200.</div>`;

    if (!items.length) {
      body += '<div style="opacity:.4;font-size:12px;padding:4px 0">No purchase on this list yet.</div>';
    }

    for (const w of active) {
      const age = Math.floor((Date.now() - new Date(w.date + 'T00:00:00').getTime()) / 86400000);
      const ageLabel = age <= 0 ? 'Today' : age === 1 ? '1 day ago' : `${age} days ago`;
      const rateTxt = (w.rate && !w.cashback) ? `${w.rate}%` : '';
      const expectedReward = w.cashback ? fmtMoney(w.cashback) : ((w.subtotal && w.rate) ? fmtMoney(w.subtotal * w.rate / 100) : '');
      const amtParts = [];
      if (w.subtotal) amtParts.push(fmtMoney(w.subtotal) + ' subtotal');
      if (w.total) amtParts.push(fmtMoney(w.total) + ' total');
      if (!w.subtotal && !w.total && w.amount) amtParts.push(fmtMoney(w.amount));
      const details = [
        amtParts.join(' / '),
        rateTxt,
        expectedReward ? `≈ ${expectedReward} back` : '',
        fmtDateShort(w.date),
        ageLabel,
        w.notes || '',
      ].filter(Boolean).join(' · ');

      // Contacted / follow-up — inline between info and actions
      let contactRow = '';
      if (w.contacted) {
        let fuTag = '';
        if (w.followUpDate) {
          const fuLocal = new Date(w.followUpDate + 'T00:00:00');
          const todayLocal = new Date(); todayLocal.setHours(0,0,0,0);
          const fuDays = Math.round((fuLocal - todayLocal) / 86400000);
          fuTag = fuDays < 0
            ? ` <span style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:8px;background:rgba(224,85,85,.15);color:#e05555">OVERDUE ${Math.abs(fuDays)}d</span>`
            : fuDays === 0
            ? ` <span style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:8px;background:rgba(245,158,11,.15);color:#f59e0b">TODAY</span>`
            : fuDays <= FOLLOWUP_SOON_DAYS
            ? ` <span style="font-size:9px;font-weight:700;padding:1px 6px;border-radius:8px;background:rgba(245,158,11,.15);color:#fbbf24">${fuDays}d</span>`
            : '';
        }
        contactRow = `<div style="display:flex;align-items:center;gap:5px;font-size:10px;flex-shrink:0">
          <span style="opacity:.5" title="The day you wrote to Capital One Shopping about this purchase">Contacted</span>
          <input class="crt-inp" type="date" data-wa="contactdate" data-wid="${esc(w.id)}" value="${esc(w.contactedAt || '')}" style="padding:3px 5px;font-size:10px;width:auto">
          <span style="opacity:.5" title="The day you want to ask again">Ask again</span>
          <input class="crt-inp" type="date" data-wa="followup" data-wid="${esc(w.id)}" value="${esc(w.followUpDate || '')}" style="padding:3px 5px;font-size:10px;width:auto">${fuTag}
        </div>`;
      }

      // Auto-reconcile: did a snapshot trip likely match this watched purchase?
      const match = matchWatchToTrips(w, latestTrips);
      const matchRow = match ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;padding:6px 8px;border-radius:8px;background:rgba(52,211,153,.12);border:1px solid rgba(52,211,153,.30);font-size:11px;line-height:1.4">
          <span>✅ Probably this trip: <b>${esc(match.vendor)}</b> · ${esc(match.status || '—')}${typeof match.rewardsAmount === 'number' && match.rewardsAmount > 0 ? ` · <b>${fmtMoney(match.rewardsAmount)}</b> reward` : ''}</span>
          <button class="crt-btn primary" data-wa="confirm-match" data-wid="${esc(w.id)}" data-trip="${esc(match._id || tripKey(match))}" style="flex-shrink:0;padding:4px 10px;font-size:11px" title="Moves this purchase to the list “In your rewards”">Yes, that is it</button>
        </div>` : '';

      body += `<div class="crt-watch-item" data-wid="${esc(w.id)}">
        <div class="crt-watch-info">
          <div class="crt-watch-vendor">${esc(w.vendor)}</div>
          <div class="crt-watch-detail">${esc(details)}</div>
          ${matchRow}
        </div>
        ${contactRow}
        <div class="crt-watch-actions">
          <button title="${w.contacted ? 'Take the dates of your message away' : 'I wrote to Capital One Shopping about this purchase'}" data-wa="contact" data-wid="${esc(w.id)}" style="${w.contacted ? 'background:rgba(245,158,11,.15);color:#f59e0b' : ''}">✎</button>
          <button title="It is in my rewards now" data-wa="track" data-wid="${esc(w.id)}">✓</button>
          <button title="Delete" data-wa="del" data-wid="${esc(w.id)}">✕</button>
        </div>
      </div>`;
    }

    if (tracked.length) {
      body += `<div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.3px;margin:10px 0 6px;opacity:.5">In your rewards</div>`;
      for (const w of tracked) {
        body += `<div class="crt-watch-item tracked" data-wid="${esc(w.id)}">
          <div class="crt-watch-info">
            <div class="crt-watch-vendor">${esc(w.vendor)}</div>
            <div class="crt-watch-detail">${esc([w.subtotal ? fmtMoney(w.subtotal) : (w.amount ? fmtMoney(w.amount) : ''), w.cashback ? fmtMoney(w.cashback) + ' back' : (w.rate ? w.rate + '%' : ''), fmtDateShort(w.date)].filter(Boolean).join(' · '))}</div>
          </div>
          <div class="crt-watch-actions">
            <button title="Delete" data-wa="del" data-wid="${esc(w.id)}">✕</button>
          </div>
        </div>`;
      }
    }

    const count = active.length ? ` (${active.length})` : '';
    return `<div class="crt-ci open" style="margin-top:8px">
      <div class="crt-ci-h" onclick="this.parentElement.classList.toggle('open')">
        <span>👁 Purchases you wait for${count}</span><span class="arr">▾</span>
      </div>
      <div class="crt-ci-b">${body}</div>
    </div>`;
  }

  function wireTripWatch() {
    const addBtn = $('#crt-tw-add');
    if (!addBtn) return;

    addBtn.addEventListener('click', () => {
      const vendor = $('#crt-tw-vendor')?.value.trim();
      if (!vendor) return toast('Enter the name of the store.', 'error');
      const subtotal = parseFloat($('#crt-tw-subtotal')?.value) || 0;
      const total = parseFloat($('#crt-tw-total')?.value) || 0;
      const rate = parseFloat($('#crt-tw-rate')?.value) || 0;
      const cashback = parseFloat($('#crt-tw-cashback')?.value) || 0;
      const date = $('#crt-tw-date')?.value || localDS();
      const items = getWatch();
      items.push({ id: Date.now().toString(36), vendor, subtotal, total, rate, cashback, date, tracked: false });
      putWatch(items);
      renderOverview();
      toast(`Each snapshot now looks for your purchase at ${vendor}`, 'success');
    });

    for (const btn of $$('[data-wa]')) {
      btn.addEventListener(btn.tagName === 'INPUT' ? 'change' : 'click', () => {
        const items = getWatch();
        const id = btn.dataset.wid;
        const w = items.find((i) => i.id === id);
        if (!w) return;
        if (btn.dataset.wa === 'track' || btn.dataset.wa === 'confirm-match') {
          w.tracked = true; w.trackedAt = new Date().toISOString();
          if (btn.dataset.trip) w.matchedTripId = btn.dataset.trip; // record which trip it matched
        } else if (btn.dataset.wa === 'del') {
          const idx = items.findIndex((i) => i.id === id);
          if (idx >= 0) items.splice(idx, 1);
        } else if (btn.dataset.wa === 'contact') {
          w.contacted = !w.contacted;
          if (w.contacted) w.contactedAt = localDS();
          else { delete w.contactedAt; delete w.followUpDate; }
        } else if (btn.dataset.wa === 'contactdate') {
          w.contactedAt = btn.value || localDS();
        } else if (btn.dataset.wa === 'followup') {
          w.followUpDate = btn.value || '';
        }
        putWatch(items);
        renderOverview();
      });
    }
  }

  // ── Changes ──
  /** Render a single change diff entry. */
  function renderDiff(d) {
    let h = '';
    if (d.summary.length) {
      h += `<div class="crt-sh" style="color:#0ea5e9">📊 Your balance and totals</div>`;
      let sRows = '';
      for (const c of d.summary) {
        sRows += `<div class="crt-row">
          <span class="crt-fld">${esc(summaryLabel(c.field))}</span>
          <span class="crt-old">${esc(fmtSummaryVal(c.field, c.old))}</span><span class="crt-arr-sym">→</span><span class="crt-new">${esc(fmtSummaryVal(c.field, c.new))}</span>
        </div>`;
      }
      h += `<div class="crt-ci open"><div class="crt-ci-b">${sRows}</div></div>`;
    }

    const sections = [
      { items: d.added,    icon: '➕', label: 'New',      color: '#10b981', tag: 'add' },
      { items: d.removed,  icon: '➖', label: 'Removed',  color: '#ef4444', tag: 'del' },
    ];

    for (const sec of sections) {
      if (!sec.items?.length) continue;
      h += `<div class="crt-sh" style="color:${sec.color}">${sec.icon} ${sec.label} (${sec.items.length})</div>`;
      for (const t of sec.items) {
        const lbl = t.vendor || t.orderId || 'Trip';
        let rows = '';
        for (const f of FIELDS) {
          if (f.computed) continue;
          if (t[f.key] !== null && t[f.key] !== undefined) rows += `<div class="crt-row"><span class="crt-fld">${esc(f.label)}</span><span>${esc(fmtField(f.key, t[f.key]))}</span></div>`;
        }
        h += accordion(`<span class="crt-tag ${sec.tag}">${sec.tag === 'add' ? 'added' : 'removed'}</span>`, esc(lbl), rows, false);
      }
    }

    if (d.modified?.length) {
      h += `<div class="crt-sh" style="color:#f59e0b">✏️ Changed (${d.modified.length})</div>`;
      for (const m of d.modified) {
        const lbl = m.trip.vendor || m.trip.orderId || 'Trip';
        let rows = '';
        for (const c of m.changes) {
          const fl = FIELD_MAP[c.field]?.label || c.field;
          rows += `<div class="crt-row"><span class="crt-fld">${esc(fl)}</span>
            <span class="crt-old">${esc(c.old)}</span><span class="crt-arr-sym">→</span><span class="crt-new">${esc(c.new)}</span></div>`;
        }
        h += accordion(`<span class="crt-tag mod">changed</span>`, `${esc(lbl)} — ${fmtDate(m.trip.createdAt)}`, rows, false);
      }
    }
    return h;
  }

  // ONE unified timeline (the old separate History tab was ~the same log twice):
  // every change check in reverse-chron order — checks WITH diffs render as
  // expandable 🔔 accordions, no-change checks as compact ✅ ticks (toggleable),
  // with the maintenance actions (clear/export) that used to live on History.
  let changesShowTicks = true; // session-only UI preference
  function renderChanges() {
    const el  = $('#pn-changes');
    const log = getLog();

    if (!log.length) {
      el.innerHTML = emptyState('🕐', 'Nothing to compare yet', 'Each snapshot is compared with the one before. What changed shows here: new trips, a new status, other rewards.');
      return;
    }

    const withChanges = log.filter((d) => d.total > 0);
    const showTicks = changesShowTicks;

    let h = `<div class="crt-xc">
      <button class="crt-btn" id="crt-xc-all">▼ Open all</button>
      <button class="crt-btn" id="crt-xc-none">▲ Close all</button>
      <button class="crt-btn${showTicks ? '' : ' dim'}" id="crt-xc-ticks" title="Show or hide the checks that found nothing">${showTicks ? '✅ Hide “No changes”' : '✅ Show “No changes”'}</button>
    </div>`;
    h += `<div class="crt-meta" style="margin-bottom:12px">${log.length} check${log.length === 1 ? '' : 's'} · ${withChanges.length} with changes</div>`;

    for (const d of [...log].reverse()) {
      if (d.total > 0) {
        const parts = diffParts(d);
        const label = `${fmtDate(d.oldTs)} → ${fmtDate(d.newTs)}`;
        const summary = parts.join(', ');
        h += accordion('🔔', `${label} <span style="opacity:.5;font-weight:400;font-size:11px">${esc(summary)}</span>`, renderDiff(d), withChanges.at(-1) === d);
      } else if (showTicks) {
        h += `<div class="crt-tl"><div class="dot"></div>
          <div class="dt">${fmtDate(d.ts)}</div>
          <div class="sm">✅ No changes</div></div>`;
      }
    }

    h += `
      <div class="crt-warn" style="margin-top:14px"><span class="wico">⚠️</span><div>
        <b>Keep a copy:</b> these changes are saved in this browser only. They are lost if you clear the data of
        this website. <b>Export → Change history</b> saves them as a file. The COS Collector, if you use it, also keeps copies by itself.
      </div></div>
      <div style="display:flex;gap:6px;margin-top:10px">
        <button class="crt-btn danger" id="crt-clr-h">🗑 Delete all changes</button>
        <button class="crt-btn" id="crt-exp-a">📦 Export all snapshots</button>
      </div>`;

    el.innerHTML = h;

    // Wire expand/collapse + tick toggle + maintenance
    $('#crt-xc-all')?.addEventListener('click', () => {
      for (const ci of $$('#pn-changes .crt-ci')) ci.classList.add('open');
    });
    $('#crt-xc-none')?.addEventListener('click', () => {
      for (const ci of $$('#pn-changes .crt-ci')) ci.classList.remove('open');
    });
    $('#crt-xc-ticks')?.addEventListener('click', () => {
      changesShowTicks = !showTicks;
      renderChanges();
    });
    $('#crt-clr-h')?.addEventListener('click', () => {
      if (confirm('Delete the list of all changes? Your trips stay. This cannot be undone.')) { putLog([]); renderChanges(); renderBadge(); toast('List of changes deleted', 'success'); }
    });
    $('#crt-exp-a')?.addEventListener('click', exportAllSnaps);
  }

  // ── Data ──
  let dataSort = { key: null, dir: 'asc' };

  function renderData() {
    const el    = $('#pn-data');
    const snaps = getSnaps();

    if (!snaps.length) {
      el.innerHTML = emptyState('📋', 'No trips yet', 'Press Snapshot above to read your shopping trips. Then they show here as a table.');
      return;
    }

    let sel = `<select class="crt-inp" id="crt-sel" style="margin-bottom:6px">`;
    snaps.forEach((s, i) => {
      const tc = dedupTrips(resolveTrips(s, snaps)).length;
      const ref = s.tripsRef !== undefined ? ', same as before' : '';
      const verified = s.lastChecked ? ` · checked again ${fmtDate(s.lastChecked)}` : '';
      sel += `<option value="${i}" ${i === snaps.length - 1 ? 'selected' : ''}>Snapshot ${i + 1} — ${fmtDate(s.ts)} (${tc} trips${ref})${verified}</option>`;
    });
    sel += `</select>`;

    // Column chips
    const visCols = getCols();
    let chips = `<div style="margin-bottom:4px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.3px;opacity:.5">Columns to show</div><div class="crt-chips" id="crt-chips">`;
    for (const f of FIELDS) {
      const on = visCols.includes(f.key) ? ' on' : '';
      chips += `<span class="crt-chip${on}" data-col="${f.key}">${f.label}</span>`;
    }
    chips += `</div>`;

    // Filter row with eligible-only inline
    const dataOpts = getOpts();
    const filterRow = `<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">
      <span class="crt-flt-wrap" style="position:relative;flex:1;display:flex">
        <input class="crt-inp" id="crt-flt" placeholder="🔍 Search store, status or order…" style="margin:0;width:100%;padding-right:30px">
        <button type="button" class="crt-flt-clear" id="crt-flt-clear" aria-label="Clear filter" tabindex="-1">×</button>
      </span>
      <span style="display:flex;align-items:center;gap:5px;font-size:11px;font-weight:500;white-space:nowrap" title="Leaves out the trips that earn nothing">Only with rewards
        <label class="crt-sw"><input type="checkbox" id="crt-dt-elig" ${dataOpts.eligibleOnly ? 'checked' : ''}><span class="sl"></span></label></span>
    </div>`;

    el.innerHTML = sel + filterRow + chips + `<div id="crt-dtbl"></div>`;

    const reTable = () => renderTable(+$('#crt-sel').value, $('#crt-flt')?.value || '');
    renderTable(snaps.length - 1);
    $('#crt-sel').addEventListener('change', () => { dataSort = { key: null, dir: 'asc' }; reTable(); });
    $('#crt-flt').addEventListener('input', () => reTable());
    $('#crt-flt-clear')?.addEventListener('click', () => { const inp = $('#crt-flt'); inp.value = ''; reTable(); inp.focus(); });

    // Filter toggle wiring
    wireToggle('#crt-dt-elig', 'eligibleOnly', reTable);

    // Chip toggle logic
    for (const chip of $$('#crt-chips .crt-chip')) {
      chip.addEventListener('click', () => {
        chip.classList.toggle('on');
        const now = $$('#crt-chips .crt-chip.on').map((c) => c.dataset.col);
        putCols(now);
        dataSort = { key: null, dir: 'asc' };
        reTable();
      });
    }
  }

  function renderTable(idx, filter = '') {
    const snaps  = getSnaps();
    const s      = snaps[idx];
    const target = $('#crt-dtbl');

    const sTrips = resolveTrips(s, snaps);
    if (!sTrips.length) {
      target.innerHTML = '<div style="opacity:.4;padding:20px;text-align:center;font-size:12px">No trips.</div>';
      return;
    }

    const visCols   = getCols();
    const visFields = FIELDS.filter((f) => visCols.includes(f.key));
    const dataOpts  = getOpts();

    let trips = dedupTrips(sTrips);

    // Apply eligibility filter
    if (dataOpts.eligibleOnly) {
      const eligible = new Set(['Eligible', 'Credited', 'Confirmed', 'Paid', 'Redeemed', 'Pending', 'Adjusted']);
      trips = trips.filter((t) => eligible.has(t.status));
    }

    if (filter) {
      const low = filter.toLowerCase();
      // Match only the user-meaningful text fields, not raw amounts/timestamps/ids
      // (the old all-fields stringify made a digit like "5" match unrelated rows).
      const SEARCH_FIELDS = ['vendor', 'domain', 'status', 'orderId', 'payoutGroupingName'];
      trips = trips.filter((t) => SEARCH_FIELDS.some((k) => String(t[k] ?? '').toLowerCase().includes(low)));
    }

    // Sort
    if (dataSort.key) {
      const k = dataSort.key;
      const dir = dataSort.dir === 'asc' ? 1 : -1;
      trips = [...trips].sort((a, b) => {
        const av = tripVal(a, k) ?? '', bv = tripVal(b, k) ?? '';
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });
    }

    // Changed cells + new trips vs previous snapshot
    const changed = new Set();
    const newIds = new Set();
    if (idx > 0) {
      // Same canonical ids as the current rows (legacy null|null / bare-composite
      // ids re-derived without mutating the stored snapshot).
      const prevMap = new Map(dedupTrips(resolveTrips(snaps[idx - 1], snaps)).map((t) => [t._id, t]));
      for (const t of trips) {
        const old = prevMap.get(t._id);
        if (!old) { newIds.add(t._id); continue; }
        for (const f of visFields) {
          if (f.computed) continue;
          if (norm(old[f.key]) !== norm(t[f.key])) changed.add(t._id + '::' + f.key);
        }
      }
    }

    let h = `<div class="crt-tw"><table class="crt-tbl"><thead><tr>${visFields.map((f) => {
      const cls = dataSort.key === f.key ? ` sortable ${dataSort.dir}` : ' sortable';
      return `<th class="${cls}" data-sort="${f.key}">${f.label}</th>`;
    }).join('')}</tr></thead><tbody>`;

    for (const t of trips) {
      const isNew = newIds.has(t._id);
      h += `<tr${isNew ? ' class="crt-row-new"' : ''}>`;
      for (const f of visFields) {
        const cls = changed.has(t._id + '::' + f.key) ? ' class="hl"' : '';
        const raw = tripVal(t, f.key);
        const val = fmtField(f.key, raw);
        h += `<td${cls} title="${esc(String(raw ?? ''))}">${esc(val)}</td>`;
      }
      h += '</tr>';
    }

    h += '</tbody></table></div>';
    h += `<div class="crt-meta" style="margin-top:8px">${trips.length} trip(s)`;
    if (newIds.size) h += ` · <span style="color:#6ab04c;font-weight:600">🟢 ${newIds.size} new</span>`;
    if (changed.size) h += ` · <span style="color:#fbbf24;font-weight:600">${changed.size} changed cell(s)</span>`;
    h += `</div>`;
    target.innerHTML = h;

    // Wire sort headers
    for (const th of $$('#crt-dtbl th.sortable')) {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (dataSort.key === key) {
          dataSort.dir = dataSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          dataSort = { key, dir: 'asc' };
        }
        renderTable(idx, filter);
      });
    }
  }

  // ── History ──
  // ── Settings ──
  function renderSettings() {
    const el   = $('#pn-settings');
    const snaps = getSnaps();
    const logN  = getLog().length;
    const watchN = getWatch().length;
    const ledgerN = Object.keys(getLedger()).length;
    // The quota is per-ORIGIN, so the meter has to be too. Measuring only our own
    // keys is what let this sit at a green 83% while the origin was actually full:
    // the other COS scripts (sorter history runs ~450 KB) share the same budget.
    const total = originChars();
    const mine  = { snaps: store.chars(KEYS.SNAPS), log: store.chars(KEYS.LOG),
                    ledger: store.chars(KEYS.LEDGER), watch: store.chars(KEYS.WATCH) };
    const mineTotal = mine.snaps + mine.log + mine.ledger + mine.watch;
    const other = Math.max(0, total - mineTotal);
    const asKB  = (n) => (n / 1024).toFixed(1);
    const kb    = asKB(total);
    const pct   = Math.min((total / 1024 / STORAGE_QUOTA_KB) * 100, 100);
    const barColor = pct > 80 ? '#e05555' : pct > 50 ? '#fbbf24' : '#6ab04c';

    el.innerHTML = `
      <div class="crt-warn"><span class="wico">⚠️</span><div>
        <b>Your data can be lost if:</b>
        <ul style="margin:4px 0 0 16px;padding:0;line-height:1.8">
          <li>You <b>clear cookies and site data</b> in your browser settings</li>
          <li>You use a <b>different browser</b> or browser profile. Each one has its own data</li>
          <li>You browse in <b>incognito / private</b> mode. It forgets everything when the window closes</li>
          <li>Your browser is set to <b>delete site data by itself</b></li>
        </ul>
        <div style="margin-top:6px">Clearing only the <b>cache</b> deletes nothing here. <b>Export → All snapshots</b> saves a copy as a file.
        The COS Collector, if you use it, also keeps copies by itself.</div>
      </div></div>

      <div style="margin-top:4px">
        <div class="crt-sh">📦 Storage</div>
        <div style="font-size:12px;margin-bottom:4px">
          This website and all COS apps on it: <b>${kb} KB</b> of ${STORAGE_QUOTA_MB} MB (${pct.toFixed(0)}%)
        </div>
        <div class="crt-storage-bar"><div class="crt-storage-fill" style="width:${pct}%;background:${barColor}"></div></div>
        <div style="font-size:11px;line-height:1.8;margin:6px 0 8px">
          <div>🗄️ <b>Trip ledger</b> — ${ledgerN} trips · ${asKB(mine.ledger)} KB
            <span style="opacity:.5">· every trip ever seen. Never deleted by itself</span></div>
          <div>📋 <b>Changes</b> — ${logN} entries · ${asKB(mine.log)} KB
            <span style="opacity:.5">· the oldest go only if the space runs out${
              mine.log > LOG_WARN_AT ? '. <b>This is getting large, so export it</b>' : ''}</span></div>
          <div>📸 <b>Snapshots</b> — ${snaps.length} · ${asKB(mine.snaps)} KB
            <span style="opacity:.5">· the oldest are deleted by themselves</span></div>
          <div>👁 <b>Purchases you wait for</b> — ${watchN} · ${asKB(mine.watch)} KB</div>
          <div style="opacity:.5">🧩 The website itself and the other COS apps — ${asKB(other)} KB</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="crt-btn danger" id="crt-ds">🗑 Delete all snapshots</button>
          <button class="crt-btn danger" id="crt-dls">🗑 Delete the last snapshot</button>
          <button class="crt-btn danger" id="crt-da">💥 Delete everything</button>
        </div>
      </div>

      <div style="margin-top:24px">
        <div class="crt-sh">⌨️ Keyboard shortcut</div>
        <div style="font-size:12px;margin-bottom:10px">
          Press <b>Ctrl+Shift+S</b> to take a snapshot without opening this panel.
        </div>
      </div>

      <div style="margin-top:14px">
        <div class="crt-sh">🛡 Account check</div>
        <div class="crt-setting">
          <label for="crt-acct-check">Check whether this account is under review</label>
          <label class="crt-sw"><input type="checkbox" id="crt-acct-check" ${isAcctCheckOn() ? 'checked' : ''}><span class="sl"></span></label>
        </div>
        <div class="crt-help-text" style="margin-top:6px">
          Capital One Shopping can put an account under review. The answer shows at the top of this panel,
          and it is looked up at most every 6 hours. On some accounts Capital One Shopping then sends a
          <b>Magic Link</b> sign-in email. Switch this off if you get too many of those.
          The same switch also stops the Offer Sorter's check in this profile.
        </div>
      </div>

      <div style="margin-top:14px">
        <div class="crt-sh">ℹ️ How it works</div>
        <div class="crt-help-text">
          <b>Snapshot</b> — Reads every page of your trip list by itself, one page at a time with
          short pauses. A few hundred trips take about a minute. It saves the store, status, amount,
          rewards, savings, payout date and order number of each trip.<br><br>
          <b>Changes</b> — Each new snapshot is compared with the one before. What is different
          shows in the Changes tab: a new status, other rewards, trips that are gone.<br><br>
          <b>Trip ledger</b> — The list of every trip ever seen. A trip that Capital One Shopping
          later takes away stays in this list, with the date it was gone. Old snapshots are deleted by
          themselves, but the ledger and the changes stay.<br><br>
          <b>Purchases you wait for</b> — For a purchase that is not in your rewards yet. Add it
          in the Overview tab. Each snapshot looks for it and tells you when it is probably there.<br><br>
          <b>Export</b> — Saves your trips as a file, for your own records or to ask Capital One
          Shopping about a missing reward.
        </div>
      </div>`;

    $('#crt-acct-check').addEventListener('change', (e) => {
      setAcctCheck(e.target.checked); // fires ACCT_CHECK_EVENT: this script and the Sorter each re-run their check
      toast(e.target.checked ? 'Account check on' : 'Account check off, also in the Offer Sorter', 'success');
    });
    $('#crt-ds').addEventListener('click', () => {
      if (confirm('Delete all snapshots? The trip ledger and the changes stay. This cannot be undone.')) { putSnaps([]); refreshUI(); toast('Snapshots deleted', 'success'); }
    });
    $('#crt-dls').addEventListener('click', () => {
      const s = getSnaps();
      if (!s.length) return toast('No snapshots to delete.', 'warning');
      if (confirm(`Delete snapshot ${s.length} (${fmtDate(s.at(-1).ts)})? This cannot be undone.`)) {
        s.pop(); putSnaps(s); refreshUI(); toast('Last snapshot deleted', 'success');
      }
    });
    $('#crt-da').addEventListener('click', () => {
      // Spell out the ledger and change log by name: those are the permanent
      // records nothing else can rebuild, and the old generic prompt understated
      // what this button destroys.
      const ok = confirm(
        `Delete ALL data? This cannot be undone.\n\n` +
        `  • Trip ledger — ${ledgerN} trips, also those that Capital One Shopping took away\n` +
        `  • Change history — ${logN} entries\n` +
        `  • Snapshots — ${snaps.length}\n` +
        `  • Purchases you wait for — ${watchN}\n\n` +
        `A new snapshot brings back only the trips that Capital One Shopping still shows. ` +
        `The others, and the change history, are gone for good.\n\n` +
        `Export first if you want to keep them. Import can bring back a file from Export → All snapshots ` +
        `or Export → Latest snapshot (JSON). The purchases you wait for are in no file.`
      );
      if (!ok) return;
      putSnaps([]); putLog([]); putWatch([]);
      store.set(KEYS.LEDGER, {});
      refreshUI();
      toast('All data deleted', 'success');
    });
  }

  // ── Badge ──
  function renderBadge() {
    const d = getLog().at(-1);
    const badge = $('#crt-badge');
    if (!badge) return;
    if (d?.total > 0) { badge.textContent = d.total; badge.style.display = 'flex'; }
    else              { badge.style.display = 'none'; }
  }

  // ═══════════════════════════════════════════════════════════════════
  //  INIT
  // ═══════════════════════════════════════════════════════════════════

  // ── Account status ──
  // C1S's redeem page data says whether the account is under review and
  // whether a bank link is needed to redeem. The answer is shared with the
  // Sorter and the Redemption List under one localStorage key (same site), so
  // whichever app read it last fills it in for the others. When it is older
  // than 6 hours, ONE background request to that page's data refreshes it;
  // every attempt is stamped (shared too), so a failure retries at most every
  // 30 minutes and two apps never ask at the same time. And never more than
  // once per page load, across both apps (window flag — see ACCT_ASKED_FLAG).
  const ACCT_FLAGS_KEY = 'cos-account-flags';
  const ACCT_FLAGS_OLD_KEY = 'cos-sorter-account-flags';
  const ACCT_FLAGS_TRY_KEY = 'cos-account-flags-try';
  const ACCT_FLAGS_MAX_AGE = 6 * 3600 * 1000;
  const ACCT_FLAGS_RETRY = 30 * 60 * 1000;
  // ON/OFF switch for this check, SHARED with the Offer Sorter (its Settings
  // panel has the same switch): both scripts run the same request, so one
  // switch must silence both. Absent = on; the literal text 'off' = off (raw
  // text, not JSON, so both scripts read it the same way). Why anyone turns it
  // off: on some accounts the request makes C1S send a "Magic Link" sign-in
  // email, and many profiles on an always-on PC turn that into a flood.
  const ACCT_CHECK_KEY = 'cos-account-flags-check';
  // Fired on window by whichever script flips the switch (both run with
  // @grant none, so they share the page window); each script's listener
  // re-runs its own check right away. Other tabs hear it via 'storage'.
  const ACCT_CHECK_EVENT = 'cos-account-check-changed';
  function isAcctCheckOn() { try { return localStorage.getItem(ACCT_CHECK_KEY) !== 'off'; } catch (_) { return true; } }
  function setAcctCheck(on) {
    try { if (on) localStorage.removeItem(ACCT_CHECK_KEY); else localStorage.setItem(ACCT_CHECK_KEY, 'off'); } catch (_) {}
    try { window.dispatchEvent(new Event(ACCT_CHECK_EVENT)); } catch (_) {}
  }
  // One network check per page load, across BOTH scripts (a window flag; both
  // run with @grant none and share the page window). A tab left open for days
  // must not keep asking: on a gated account every ask can mean another Magic
  // Link email. Set only when a request is actually sent.
  const ACCT_ASKED_FLAG = '__cosAcctAskedThisLoad';
  function acctAskedThisLoad() { return window[ACCT_ASKED_FLAG] === true; }
  function markAcctAsked() { try { window[ACCT_ASKED_FLAG] = true; } catch (_) {} }
  function readAccountFlags() {
    for (const k of [ACCT_FLAGS_KEY, ACCT_FLAGS_OLD_KEY]) {
      try { const f = JSON.parse(localStorage.getItem(k) || 'null'); if (f && typeof f.at === 'number') return f; } catch (_) {}
    }
    return null;
  }
  function renderAccountFlags() {
    const chip = document.getElementById('crt-acct');
    const banner = document.getElementById('crt-acct-banner');
    if (!chip || !banner) return;
    if (!isAcctCheckOn()) { chip.style.display = 'none'; banner.style.display = 'none'; return; }
    const f = readAccountFlags();
    chip.style.display = '';
    if (!f) {
      chip.className = 'unknown';
      chip.textContent = 'Account not checked yet';
      chip.title = 'Capital One Shopping can put an account under review. This is looked up when you open a page, at most every 6 hours. You can switch it off in the Settings tab.';
      banner.style.display = 'none';
      return;
    }
    const when = new Date(f.at).toLocaleString();
    const old = Date.now() - f.at > 4 * ACCT_FLAGS_MAX_AGE;
    chip.className = f.underReview ? 'bad' : f.bankLinkingRequired ? 'warn' : '';
    // "Not under review" is all the flag says — not that the account has no
    // other limits or holds.
    chip.textContent = (f.underReview ? 'Under review' : f.bankLinkingRequired ? 'Bank link needed' : 'Not under review') + (old ? ' (old check)' : '');
    chip.title = 'Capital One Shopping says this about your account, checked ' + when + '. Under review: ' + (f.underReview ? 'yes' : 'no')
      + '. Bank link required to redeem: ' + (f.bankLinkingRequired ? 'yes' : 'no') + '.';
    banner.style.display = f.underReview ? '' : 'none';
    banner.textContent = f.underReview
      ? 'Capital One Shopping has this account under review (checked ' + when + '). It may hold your rewards until the review ends.'
      : '';
  }
  let acctCheckRunning = false;
  async function checkAccountFlags() {
    renderAccountFlags();
    if (!isAcctCheckOn()) return;
    const cached = readAccountFlags();
    if (acctCheckRunning || (cached && Date.now() - cached.at < ACCT_FLAGS_MAX_AGE)) return;
    // One check at a time across every tab and app on this site: a browser
    // lock (shared with the Sorter), held until the request finishes. A tab
    // that finds it taken just skips — the other one is already asking.
    if (navigator.locks && navigator.locks.request) {
      await navigator.locks.request('cos-account-flags-check', { ifAvailable: true }, (lock) => (lock ? fetchAccountFlags() : null));
    } else {
      await fetchAccountFlags();
    }
  }
  async function fetchAccountFlags() {
    if (!isAcctCheckOn()) return; // switched off (maybe in another tab) while we waited for the lock
    // Re-check inside the lock: another tab may have just refreshed it.
    const cached = readAccountFlags();
    if (acctCheckRunning || (cached && Date.now() - cached.at < ACCT_FLAGS_MAX_AGE)) { renderAccountFlags(); return; }
    let lastTry = 0;
    try { lastTry = Number(localStorage.getItem(ACCT_FLAGS_TRY_KEY)) || 0; } catch (_) {}
    if (Date.now() - lastTry < ACCT_FLAGS_RETRY) return;
    if (acctAskedThisLoad()) return; // already asked once since this page loaded (either script)
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.fetch !== 'function' || typeof dr.subscribe !== 'function') return;
    markAcctAsked();
    try { localStorage.setItem(ACCT_FLAGS_TRY_KEY, String(Date.now())); } catch (_) {}
    acctCheckRunning = true;
    const key = 'crt-acct-' + Date.now();
    let data = null, unsub = null;
    try {
      unsub = dr.subscribe((s) => { const f = s.fetchers && s.fetchers.get(key); if (f && f.data) data = f.data; });
      dr.fetch(key, 'routes/__app/my-rewards.redeem', '/my-rewards/redeem');
      const until = Date.now() + 15000;
      while (!data && Date.now() < until) await sleep(300);
    } catch (_) {
    } finally {
      if (unsub) { try { unsub(); } catch (_) {} }
      try { dr.deleteFetcher && dr.deleteFetcher(key); } catch (_) {}
      acctCheckRunning = false;
    }
    if (!data || typeof data.userUnderReview !== 'boolean') return; // unknown — keep the old answer
    try {
      localStorage.setItem(ACCT_FLAGS_KEY, JSON.stringify({
        at: Date.now(), underReview: data.userUnderReview, bankLinkingRequired: data.bankLinkingRequired === true,
      }));
    } catch (_) {}
    renderAccountFlags();
  }

  function init() {
    // Date the balance data: what's there now came with the page load; later
    // replacements are noted as they arrive.
    noteBalanceSource(true);
    try {
      const dr = window.__reactRouterDataRouter;
      if (dr && typeof dr.subscribe === 'function') dr.subscribe(() => noteBalanceSource(false));
    } catch (_) {}

    // Must precede anything that can prune: the v1.11.0 backfill reads the full
    // snapshot history, and from this point on snapshots are a trimmed cache.
    const seeded = backfillLedger();
    migrateLedgerIds(); // after the backfill (a fresh backfill is already canonical → no-op)

    buildUI();
    wireGlobalListeners(); // document-level listeners — attach once, not per buildUI

    if (seeded > 0) {
      toast(`Trip ledger created — ${seeded} trips from your snapshot history are now kept permanently.`, 'success');
    } else if (seeded < 0) {
      // Marker deliberately left unset, so this retries on the next load.
      toast('⚠️ Could not build the trip ledger — storage is full. ' +
            'Export → All snapshots for a backup, then use Delete Snapshots.', 'error');
    }

    // If we arrived here via the Snapshot button's cross-page redirect,
    // open the panel and run the snapshot once the trip data has mounted.
    try {
      if (sessionStorage.getItem(AUTO_SNAPSHOT_FLAG)) {
        sessionStorage.removeItem(AUTO_SNAPSHOT_FLAG);
        if (onSnapshotPage()) {
          panelOpen(true);
          waitForSnapshotReady(() => scanAndSave());
        }
      }
    } catch (_) {}

    // Keyboard shortcut: Ctrl+Shift+S to quick-snapshot
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey && e.shiftKey)) return;
      if (e.code !== 'KeyS' && (e.key || '').toLowerCase() !== 's') return; // layout/Caps-Lock safe
      const tgt = e.target;
      if (tgt && tgt.matches && tgt.matches('input, textarea, select, [contenteditable]')) return; // don't hijack typing
      e.preventDefault();
      requestSnapshot();
    });

    // Reactive FAB repositioning + re-mount. Body mutations can mean a sibling
    // (re)mounted OR that a heavy host re-render (e.g. the lifetime-savings data
    // load) wiped our nodes — so re-inject if needed, then re-slot.
    positionMyFab();
    setTimeout(positionMyFab, 600);
    setTimeout(positionMyFab, 2000);
    const onBodyMutation = debounce(() => { ensureMounted(); positionMyFab(); }, 200);
    new MutationObserver(onBodyMutation).observe(document.body, { childList: true });
    window.addEventListener('resize', repositionDebounced);
    setInterval(ensureMounted, 3000); // safety net for wipes the observer misses

    // Account status: now, then every 10 minutes. Mostly a cheap re-read of the
    // shared key (another app may have refreshed it); a network check only
    // happens when the answer is over 6 hours old, and at most once per page
    // load (shared with the Sorter).
    checkAccountFlags();
    setInterval(checkAccountFlags, 10 * 60 * 1000);
    // Shared account-check switch: react when it flips in this document (event
    // from either script's setAcctCheck) or in another tab (storage event).
    const onAcctCheckChanged = () => {
      checkAccountFlags();
      const cb = document.getElementById('crt-acct-check'); // keep an open Settings tab honest when the Sorter flipped it
      if (cb) cb.checked = isAcctCheckOn();
    };
    window.addEventListener(ACCT_CHECK_EVENT, onAcctCheckChanged);
    window.addEventListener('storage', (e) => { if (e.key === ACCT_CHECK_KEY) onAcctCheckChanged(); });
  }

  // Re-inject after a host-page re-render removes our nodes. buildUI() no-ops
  // when crt-toggle is still present, so this is cheap to call repeatedly.
  function ensureMounted() {
    if (!document.getElementById('crt-toggle')) { buildUI(); renderAccountFlags(); }
  }

  if (document.readyState === 'complete') setTimeout(init, 800);
  else window.addEventListener('load', () => setTimeout(init, 800));
})();
/* <<< cos-rewards-tracker.user.js */
})({ script: {"name":"C1S — Rewards Tracker","version":"1.15.2"} }, true);
  });

  start("rrl", "Redemption List", "__cosRRL", false, () => {
(function (GM_info, COS_APPS_BUNDLE) {
/* >>> cos-rewards-redemption-list.user.js 0.13.3 */
(function () {
  'use strict';
  if (window.__cosApps && typeof COS_APPS_BUNDLE === 'undefined') return; // COS Apps already runs this app

  // ────────────────────────────────────────────────────────────────────────
  // CONFIG
  // ────────────────────────────────────────────────────────────────────────
  const DEBUG = false; // flip to true for verbose scan/diagnostic console logging
  const STORAGE_KEY = 'cos_rrl_data_v5';
  const ROOT_ID = 'cos-rrl-root';
  const SCAN_DEBOUNCE_MS = 600;
  const LIST_SELECTOR = '[data-testid="gift-card-brand-list"]';
  const FALLBACK_LIST_SELECTOR = '.gift-card-brand-list';
  const findListEl = () => document.querySelector(LIST_SELECTOR) || document.querySelector(FALLBACK_LIST_SELECTOR);

  // ── Canonical brand identity — KEEP IDENTICAL across all COS scripts ──
  // A brand's key is its domain when known, else a slug of its name — the same
  // identity the dashboard's brandKey and the collector use to join a
  // brand across accounts. Domain wins, so a feed RENAME never changes the key.
  // If you edit this, update the copy in every cos-*.user.js + collector.user.js.
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const brandKey = (domain, name) => (domain ? String(domain).toLowerCase().trim() : slug(name));

  const FLAG_NEW_TTL_MS = 86_400_000;   // a brand stays flagged "new" for 24h after firstSeen
  const BACK_TTL_MS = FLAG_NEW_TTL_MS;  // "back in stock" highlight + FAB badge expire after 24h
  const REMOVED_TTL_MS = 45 * 86_400_000; // prune delisted (non-favorited) brands after 45 days
  const RESCAN_MIN_LOADER_MS = 1000;    // hold the manual-rescan loader at least this long
  const RESCAN_POLL_MS = 250;           // poll interval while waiting for the list to mount
  const RESCAN_MAX_TRIES = 60;          // give up a manual rescan after ~15s (60 × 250ms)

  // ────────────────────────────────────────────────────────────────────────
  // LOG
  // ────────────────────────────────────────────────────────────────────────
  const log  = (...a) => DEBUG && console.log('%c[COS-RRL]', 'color:#818cf8;font-weight:600', ...a);
  const warn = (...a) => DEBUG && console.warn('[COS-RRL]', ...a);
  const err  = (...a) => console.error('[COS-RRL]', ...a);

  // ────────────────────────────────────────────────────────────────────────
  // UTIL
  // ────────────────────────────────────────────────────────────────────────
  const debounce = (fn, ms) => {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  };

  const fmtTime = (ts) => {
    if (!ts) return 'never';
    const diff = Date.now() - ts;
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
    return new Date(ts).toLocaleDateString();
  };

  // Ultra-compact form for inline row display: "now", "5m", "2h", "3d", "Mar 4"
  const fmtTimeCompact = (ts) => {
    if (!ts) return '—';
    const diff = Date.now() - ts;
    if (diff < 60_000) return 'now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
    if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d`;
    return fmtSince(ts);
  };
  const fmtSince = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—');

  const escapeHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

  // ────────────────────────────────────────────────────────────────────────
  // SPA NAVIGATION
  //
  // Tampermonkey only injects userscripts on real page loads. COS is a
  // React SPA whose nav links use history.pushState, so a user who lands
  // on the homepage and clicks through to /my-rewards/redeem never
  // triggers a page load — and without the script's UI ever showing.
  //
  // Fix: match every page on capitaloneshopping.com, keep the UI hidden
  // when we're not on /my-rewards*, and listen for pushState /
  // replaceState / popstate / hashchange to show + scan on entry.
  // ────────────────────────────────────────────────────────────────────────
  const REWARDS_PATH_RE = /^\/my-rewards(\/|$)/i;
  const isOnRewardsPage = () => REWARDS_PATH_RE.test(location.pathname);

  function watchUrlChanges(callback) {
    let lastUrl = location.href;
    const check = () => {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      callback();
    };
    // Wrap history methods so SPA navigations trigger our check.
    for (const method of ['pushState', 'replaceState']) {
      const orig = history[method];
      history[method] = function () {
        const result = orig.apply(this, arguments);
        // Defer so the URL is actually updated before we read it.
        Promise.resolve().then(check);
        return result;
      };
    }
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);
  }

  // ────────────────────────────────────────────────────────────────────────
  // STATE
  // ────────────────────────────────────────────────────────────────────────
  const defaultState = () => ({
    schemaVersion: 5,
    brands: {},          // domain → BrandRecord
    favorites: [],       // [domain, …]
    meta: {
      lastScanAt: 0,
      scanCount: 0,
      lastBack: [],        // domains that returned this scan (read by badge/row/toast)
      lastFingerprint: '', // signature of the last scanned catalog
    },
    settings: {
      theme: 'auto',       // 'auto' | 'light' | 'dark'
      filter: 'all',       // 'all' | 'favorites' | 'new' | 'available' | 'unavailable' | 'removed'
      sort: 'smart',       // 'smart' | 'name' | 'recent'
      panelOpen: false,
    },
  });

  /*
    BrandRecord shape:
      domain                  string (storage key)
      brandName               string  (display name, may include ®/™)
      minRedemptionAmount     number  (kept in state, not surfaced in compact UI)
      maxValue                number|null (largest card in dollars; null = the site doesn't say)
      faceValues              number[] (the only card values sold, in dollars; [] = any amount)
      status                  'available' | 'temp_unavailable' | 'removed'
      firstSeen               ts      (when we first ever saw this domain)
      lastSeen                ts      (most recent scan in which it appeared)
      lastAvailableAt         ts      (most recent moment it was available)
      lastUnavailableAt       ts|null (most recent moment status was non-available)
      becameAvailableAt       ts|null (timestamp of latest transition INTO available)
      becameUnavailableAt     ts|null (timestamp of latest transition OUT of available)
      flagNew                 bool    (newly added since baseline scan; auto-clears after 24h)
  */

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const def = defaultState();
      return {
        ...def, ...parsed,
        brands: parsed.brands || {},
        favorites: parsed.favorites || [],
        meta: { ...def.meta, ...(parsed.meta || {}) },
        settings: { ...def.settings, ...(parsed.settings || {}) },
      };
    } catch (e) {
      err('Failed to load state, resetting:', e);
      return defaultState();
    }
  }

  function saveState(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); }
    catch (e) { err('Failed to save state:', e); }
  }

  let state = loadState();

  // ────────────────────────────────────────────────────────────────────────
  // BACKUP — export/import favorites + brand history as a JSON file.
  // Import is purely ADDITIVE: it unions favorites and fills in only brands we
  // don't already track, so restoring into a live profile never clobbers the
  // current scan's availability truth (it just seeds what's missing).
  // ────────────────────────────────────────────────────────────────────────
  function exportBackup() {
    const payload = { _app: 'cos-rewards-redemption-list', _version: 1, _exported: new Date().toISOString(), data: state };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cos-rrl-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast({ title: 'Exported', message: `${state.favorites.length} favorites · ${Object.keys(state.brands).length} brands saved` });
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        // Require our app marker — a foreign JSON that merely has a `brands` object
        // shouldn't be importable, even though the per-record guards below would
        // reject its contents anyway.
        if (!parsed || parsed._app !== 'cos-rewards-redemption-list') throw new Error('not an RRL backup');
        const incoming = parsed.data ? parsed.data : parsed;
        if (!incoming || typeof incoming.brands !== 'object' || incoming.brands === null || Array.isArray(incoming.brands)) {
          throw new Error('not an RRL backup');
        }
        let favAdded = 0, brandAdded = 0;
        const incFavs = Array.isArray(incoming.favorites) ? incoming.favorites : [];
        for (const dom of incFavs) {
          if (typeof dom === 'string' && dom && !state.favorites.includes(dom)) { state.favorites.push(dom); favAdded++; }
        }
        // Only insert WELL-FORMED records (the sort/search renderers require a
        // string brandName), and backfill the tracking fields — so an old-schema
        // or hand-edited backup can never store a record that bricks render().
        for (const [dom, rec] of Object.entries(incoming.brands)) {
          if (!dom || !rec || typeof rec !== 'object' || typeof rec.brandName !== 'string') continue;
          if (state.brands[dom]) continue; // never clobber current scan truth
          // The file can have been edited by anybody: a link is never taken from it,
          // and the status is one of ours.
          const { redeemUrl, ...safe } = rec;
          state.brands[dom] = {
            ...safe,
            domain: dom,
            status: ['temp_unavailable', 'removed'].includes(rec.status) ? rec.status : 'available',
            firstSeen: rec.firstSeen || Date.now(),
            lastSeen: rec.lastSeen || rec.firstSeen || Date.now(),
          };
          brandAdded++;
        }
        saveState(state);
        render();
        showToast({ title: 'Backup imported', message: `${favAdded} favorite${favAdded === 1 ? '' : 's'} + ${brandAdded} brand${brandAdded === 1 ? '' : 's'} added` });
      } catch (e) {
        showToast({ title: 'Import failed', message: e.message });
      }
    };
    reader.readAsText(file);
  }

  // ────────────────────────────────────────────────────────────────────────
  // EXTRACTION via React Fiber
  // ────────────────────────────────────────────────────────────────────────
  function findFiberKey(el) {
    return Object.keys(el || {}).find((k) =>
      k.startsWith('__reactFiber$') ||
      k.startsWith('__reactInternalInstance$')
    );
  }

  function looksLikeBrand(o) {
    return o && typeof o === 'object'
      && typeof o.domain === 'string'
      && typeof o.brandName === 'string'
      && 'temporarily_unavailable' in o;
  }

  function looksLikeBrandArray(v) {
    return Array.isArray(v) && v.length > 0 && looksLikeBrand(v[0]);
  }

  // The same redeem data says whether C1S has the account under review. Save
  // it under the key the Sorter and Rewards Tracker read, so they show it
  // without asking the site again.
  // Each loader result is stamped with when it ARRIVED (a router subscription
  // notes every new one; the one present at page load dates from the page
  // load), saved once, and never over a newer reading — a rescan of old data
  // in an old tab must not undo a fresher answer from another tab.
  const REDEEM_ROUTE = 'routes/__app/my-rewards.redeem';
  const redeemDataAt = new WeakMap();
  let redeemWatch = false;
  function noteRedeemData(atPageLoad) {
    const rd = window.__reactRouterDataRouter?.state?.loaderData?.[REDEEM_ROUTE];
    if (rd && typeof rd === 'object' && !redeemDataAt.has(rd)) redeemDataAt.set(rd, atPageLoad ? Math.round(performance.timeOrigin) : Date.now());
  }
  function watchRedeemData() {
    if (redeemWatch) return;
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.subscribe !== 'function') return;
    redeemWatch = true;
    noteRedeemData(true);
    try { dr.subscribe(() => noteRedeemData(false)); } catch (_) {}
  }
  watchRedeemData();
  const acctFlagsSaved = new WeakSet();
  function saveAccountFlags(rd) {
    watchRedeemData();
    if (!rd || typeof rd.userUnderReview !== 'boolean' || acctFlagsSaved.has(rd)) return;
    acctFlagsSaved.add(rd);
    // Never noted = it arrived before the watch began: the page load is the
    // oldest it can be, so use that (an older stamp can only lose).
    const at = redeemDataAt.get(rd) || Math.round(performance.timeOrigin);
    try {
      const prev = JSON.parse(localStorage.getItem('cos-account-flags') || 'null');
      if (prev && typeof prev.at === 'number' && prev.at >= at) return;
      localStorage.setItem('cos-account-flags', JSON.stringify({
        at, underReview: rd.userUnderReview, bankLinkingRequired: rd.bankLinkingRequired === true,
      }));
    } catch (_) {}
  }

  function extractBrandsFromFiber() {
    // RR7 loaderData is the authoritative source — the FULL catalog (122 brands
    // live Aug 2026, incl. entries the DOM hasn't rendered). The fiber walk
    // below stays as fallback for older builds, but it can latch a filtered
    // subset if the full array ever leaves the tree.
    try {
      const rd = window.__reactRouterDataRouter?.state?.loaderData?.[REDEEM_ROUTE];
      saveAccountFlags(rd);
      if (rd && looksLikeBrandArray(rd.brands)) return rd.brands;
    } catch (_) {}
    const listEl = findListEl();
    if (!listEl) return null;
    const fiberKey = findFiberKey(listEl);
    if (!fiberKey) return null;

    let fiber = listEl[fiberKey];
    let best = null;
    let depth = 0;
    // Walk upward through the fiber tree (.return) to find an ancestor
    // whose props or state contain the brands array.
    while (fiber && depth < 40) {
      for (const src of [fiber.memoizedProps, fiber.memoizedState]) {
        if (!src || typeof src !== 'object') continue;
        // Prefer .brands but accept any matching array
        if (looksLikeBrandArray(src.brands)) {
          if (!best || src.brands.length > best.length) best = src.brands;
        } else {
          for (const k of Object.keys(src)) {
            if (looksLikeBrandArray(src[k]) && (!best || src[k].length > best.length)) {
              best = src[k];
            }
          }
        }
      }
      fiber = fiber.return;
      depth++;
    }
    return best;
  }

  // ────────────────────────────────────────────────────────────────────────
  // RECONCILIATION
  // ────────────────────────────────────────────────────────────────────────
  function statusOf(raw) {
    return raw.temporarily_unavailable || raw.maintenance_unavailable ? 'temp_unavailable' : 'available';
  }

  // Which card amounts the brand sells: any amount up to maxValue, or only faceValues.
  function amountsOf(raw) {
    const ok = (n) => typeof n === 'number' && isFinite(n) && n > 0;
    const faces = Array.isArray(raw.faceValues) ? raw.faceValues.filter(ok) : [];
    return { maxValue: ok(raw.maxValue) ? raw.maxValue : null, faceValues: [...new Set(faces)].sort((a, b) => a - b) };
  }

  // Compact signature of a scan: every domain + its current status + card amounts.
  // Same signature across two scans = catalog is identical = no need to re-render.
  function fingerprintBrands(brandsRaw) {
    return brandsRaw
      .map((b) => {
        const a = amountsOf(b);
        return `${b.domain}:${statusOf(b) === 'available' ? 'A' : 'T'}:${b.minRedemptionAmount}:${a.maxValue}:${a.faceValues}:${b.brandName}`;
      })
      .sort()
      .join('|');
  }

  function reconcile(brandsRaw) {
    if (!brandsRaw || brandsRaw.length === 0) {
      warn('Reconcile called with empty brands list — skipping.');
      return;
    }
    // Partial-scan guard: a catalog that shrank by more than half is almost
    // certainly a filtered/partial read (category view, mid-render fiber), not
    // a mass delisting — reconciling it would mark everything else "removed".
    const knownCount = Object.keys(state.brands).length;
    if (state.meta.scanCount > 0 && knownCount >= 20 && brandsRaw.length < knownCount / 2) {
      warn(`Scan saw ${brandsRaw.length} brands vs ${knownCount} known — treating as partial, skipping reconcile.`);
      return;
    }

    // Fingerprint short-circuit: if the catalog hasn't changed since last scan,
    // skip the whole reconcile path so we don't trigger a redundant re-render.
    const fp = fingerprintBrands(brandsRaw);
    if (fp === state.meta.lastFingerprint && state.meta.scanCount > 0) {
      // Cheap timestamp refresh, no render, no flash.
      const now = Date.now();
      for (const raw of brandsRaw) {
        const b = state.brands[raw.domain];
        if (b) b.lastSeen = now;
        if (b && b.status === 'available') b.lastAvailableAt = now;
      }
      // Expire stale "back in stock" highlights so they don't linger forever
      // while the catalog is unchanging.
      state.meta.lastBack = (state.meta.lastBack || []).filter((d) => {
        const b = state.brands[d];
        return b && (now - (b.becameAvailableAt || 0)) < BACK_TTL_MS;
      });
      state.meta.lastScanAt = now;
      saveState(state);
      paintScanLabel(); // keep "Scanned …" fresh even when nothing changed
      log('Scan: catalog unchanged, skipping render');
      return;
    }
    const now = Date.now();
    const seen = new Set();
    const newDomains = [];
    const backDomains = [];
    const newTempUnavail = [];

    for (const raw of brandsRaw) {
      if (!raw?.domain) continue;
      seen.add(raw.domain);
      const newStatus = statusOf(raw);
      const existing = state.brands[raw.domain];

      if (!existing) {
        // First time we've recorded this domain. If this is also the FIRST
        // scan we've ever done (scanCount === 0), we're establishing a
        // baseline — don't flag everything as "new". Otherwise this brand
        // genuinely appeared since our last scan.
        const isBaselineScan = state.meta.scanCount === 0;
        state.brands[raw.domain] = {
          domain: raw.domain,
          brandName: raw.brandName,
          minRedemptionAmount: raw.minRedemptionAmount ?? null,
          ...amountsOf(raw),
          status: newStatus,
          firstSeen: now,
          lastSeen: now,
          lastAvailableAt: newStatus === 'available' ? now : null,
          lastUnavailableAt: newStatus === 'available' ? null : now,
          becameAvailableAt: newStatus === 'available' ? now : null,
          becameUnavailableAt: newStatus === 'available' ? null : now,
          flagNew: !isBaselineScan,
        };
        if (!isBaselineScan) newDomains.push(raw.domain);
        if (newStatus === 'temp_unavailable' && !isBaselineScan) newTempUnavail.push(raw.domain);
      } else {
        const oldStatus = existing.status;
        // refresh fields
        existing.brandName = raw.brandName || existing.brandName;
        if (raw.minRedemptionAmount != null) existing.minRedemptionAmount = raw.minRedemptionAmount;
        Object.assign(existing, amountsOf(raw));
        existing.lastSeen = now;

        if (newStatus === 'available') {
          existing.lastAvailableAt = now;
        } else {
          existing.lastUnavailableAt = now;
        }

        // transition detection
        if (oldStatus !== newStatus) {
          if (newStatus === 'available') {
            existing.becameAvailableAt = now;
            backDomains.push(raw.domain);
          } else {
            existing.becameUnavailableAt = now;
            if (newStatus === 'temp_unavailable') newTempUnavail.push(raw.domain);
          }
        }
        // Special case: was 'removed' (i.e. status=removed) and now reappears as available → also a "back"
        if (oldStatus === 'removed' && newStatus === 'available' && !backDomains.includes(raw.domain)) {
          backDomains.push(raw.domain);
          existing.becameAvailableAt = now;
        }
        existing.status = newStatus;

        // auto-clear flagNew once the brand has been around > 24h
        if (existing.flagNew && (now - existing.firstSeen > FLAG_NEW_TTL_MS)) {
          existing.flagNew = false;
        }
      }
    }

    // Anything in our history but not in this scan → removed
    const removedDomains = [];
    for (const key of Object.keys(state.brands)) {
      if (seen.has(key)) continue;
      const rec = state.brands[key];
      if (rec.status !== 'removed') {
        rec.status = 'removed';
        rec.becameUnavailableAt = now;
        rec.lastUnavailableAt = now;
        removedDomains.push(key);
      }
    }

    // Prune brands gone (status='removed') longer than the TTL and not favorited,
    // so state.brands / the cloud backup don't grow without bound over months.
    for (const key of Object.keys(state.brands)) {
      const rec = state.brands[key];
      if (rec.status === 'removed' && !state.favorites.includes(key) &&
          (now - (rec.becameUnavailableAt || rec.lastUnavailableAt || now)) > REMOVED_TTL_MS) {
        delete state.brands[key];
      }
    }

    state.meta.lastScanAt = now;
    state.meta.scanCount += 1;
    state.meta.lastBack = backDomains;
    state.meta.lastFingerprint = fp;

    saveState(state);
    log(
      `Scan #${state.meta.scanCount}: ${brandsRaw.length} brands ` +
      `(new:${newDomains.length}, back:${backDomains.length}, ` +
      `tempUnavail+:${newTempUnavail.length}, removed:${removedDomains.length})`
    );
    render();
    notifyFavoriteReturns();
  }

  const doScan = debounce(() => {
    const brands = extractBrandsFromFiber();
    if (!brands) {
      warn('No brands found in fiber — list element may not be mounted yet.');
      return;
    }
    reconcile(brands);
  }, SCAN_DEBOUNCE_MS);

  // ────────────────────────────────────────────────────────────────────────
  // UI
  // ────────────────────────────────────────────────────────────────────────
  let shadowHost, shadow, rootEl, fab, panel;
  let searchQuery = '';
  let scanning = false; // true while a manual rescan loader is showing
  let scanGen = 0;      // bumped per manual rescan so stale poll loops can bail

  // Shortcut for `panel.querySelector('[data-region="X"]')` — used in many render helpers.
  const region = (name) => panel?.querySelector(`[data-region="${name}"]`);

  // ── Scanning loader + "Scanned …" freshness ──────────────────────────
  // Update the footer's "Scanned …" label from state. Called on every scan
  // completion (including the catalog-unchanged short-circuit) so the time
  // refreshes immediately, not only on a full re-render.
  // Single writer for the footer "Scanned …" / "Scanning…" label, keyed on the
  // `scanning` flag. Called on scan completion (including the catalog-unchanged
  // short-circuit), on the scanning toggle, and from renderFooter.
  function paintScanLabel() {
    const lastEl = region('lastscan');
    if (!lastEl) return;
    if (scanning) {
      lastEl.className = 'last-scan scanning';
      lastEl.textContent = 'Scanning…';
    } else {
      lastEl.className = 'last-scan';
      lastEl.textContent = `Scanned ${fmtTime(state.meta.lastScanAt)}`;
    }
  }

  // Toggle the scanning indicator (FAB pulse + spinning refresh icon + label).
  function setScanning(on) {
    scanning = on;
    fab?.classList.toggle('scanning', on);
    panel?.querySelector('[data-action="refresh"]')?.classList.toggle('spinning', on);
    paintScanLabel();
  }

  // ── Cross-page rescan: works from any COS page ───────────────────────
  // The brand list only exists on the redeem page. From elsewhere, set a
  // one-shot flag and navigate there; init() runs the rescan on arrival.
  const REDEEM_PATH = '/my-rewards/redeem';
  const AUTO_RESCAN_FLAG = 'cos-rrl-auto-rescan';
  const onRedeemPage = () => location.pathname.replace(/\/+$/, '') === REDEEM_PATH;

  // Show the loader, wait for the list to mount, scan once, hold ≥1s.
  function rescanWhenReady() {
    const myGen = ++scanGen; // any older poll loop is now stale and must bail
    setScanning(true);
    const start = Date.now();
    const stop = () => setTimeout(() => { if (myGen === scanGen) setScanning(false); }, Math.max(0, RESCAN_MIN_LOADER_MS - (Date.now() - start)));
    const attempt = (tries) => {
      if (myGen !== scanGen) return; // a newer rescan superseded this loop
      const listEl = findListEl();
      const brands = listEl ? extractBrandsFromFiber() : null;
      if (brands && brands.length) { reconcile(brands); stop(); return; }
      if (tries > RESCAN_MAX_TRIES) { if (myGen === scanGen) setScanning(false); return; } // give up after ~15s
      setTimeout(() => attempt(tries + 1), RESCAN_POLL_MS);
    };
    attempt(0);
  }

  // Rescan button handler: redirect if off-page, otherwise rescan in place.
  function manualRescan() {
    if (!onRedeemPage()) {
      try { sessionStorage.setItem(AUTO_RESCAN_FLAG, '1'); } catch (_) {}
      location.href = REDEEM_PATH;
      return;
    }
    if (scanning) return; // already scanning in place — ignore re-clicks
    rescanWhenReady();
  }

  const CSS = /* css */ `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }

    /* ──────────────── SHARED DESIGN TOKENS ────────────────
       Unified across all three COS userscripts (Sorter, Tracker, RRL):
       identical Plus Jakarta Sans type, warm-cream light / warm-taupe
       dark neutrals, identical component primitives. The ONLY per-app
       difference is the accent identity. This script (RRL) is INDIGO;
       the Sorter is TEAL and the Tracker is AMBER.
    */
    .theme-light {
      /* neutrals (shared across all 3 apps) */
      --bg-grad-1: #FAF6F0;
      --bg-grad-2: #F4EFE6;
      --surface: #FFFFFF;
      --surface-2: #F6F1E8;
      --surface-3: #EBE5D9;
      --surface-hover: #E7E0D2;
      --border: #E2DBCB;
      --border-strong: #C7BFAD;
      --text: #26231D;
      --text-2: #555049;
      --text-3: #847E72;
      --text-muted: #A7A096;
      /* accent (per-app identity: INDIGO) */
      --accent: #4F46E5;
      --accent-hover: #4338CA;
      --accent-soft: rgba(79, 70, 229, 0.10);
      --accent-ring: rgba(79, 70, 229, 0.28);
      --grad-accent: linear-gradient(135deg, #818CF8 0%, #4F46E5 100%);
      --header-text: #FFFFFF;
      /* semantic (shared) */
      --success: #059669;
      --success-soft: rgba(5, 150, 105, 0.12);
      --warning: #D97706;
      --warning-soft: rgba(217, 119, 6, 0.14);
      --new: #2563EB;
      --new-soft: rgba(37, 99, 235, 0.12);
      --back: #0891B2;
      --back-soft: rgba(8, 145, 178, 0.14);
      --favorite: #F59E0B;
      --favorite-soft: rgba(245, 158, 11, 0.12);
      --shadow-xs: 0 1px 2px rgba(38, 35, 29, 0.06);
      --shadow-sm: 0 2px 6px rgba(38, 35, 29, 0.07);
      --shadow-md: 0 8px 24px rgba(38, 35, 29, 0.10);
      --shadow-lg: 0 24px 60px rgba(38, 35, 29, 0.18);
    }

    .theme-dark {
      /* neutrals (shared across all 3 apps) */
      --bg-grad-1: #1A1917;
      --bg-grad-2: #211F1B;
      --surface: #262420;
      --surface-2: #2F2C27;
      --surface-3: #393530;
      --surface-hover: #443F38;
      --border: #332F29;
      --border-strong: #4C463D;
      --text: #F1ECE4;
      --text-2: #D2CCC0;
      --text-3: #9E978B;
      --text-muted: #6F695E;
      /* accent (per-app identity: INDIGO) */
      --accent: #818CF8;
      --accent-hover: #A5B4FC;
      --accent-soft: rgba(129, 140, 248, 0.18);
      --accent-ring: rgba(129, 140, 248, 0.40);
      --grad-accent: linear-gradient(135deg, #818CF8 0%, #6366F1 100%);
      --header-text: #FFFFFF;
      /* semantic (shared) */
      --success: #34D399;
      --success-soft: rgba(52, 211, 153, 0.16);
      --warning: #FBBF24;
      --warning-soft: rgba(251, 191, 36, 0.18);
      --new: #38BDF8;
      --new-soft: rgba(56, 189, 248, 0.20);
      --back: #2DD4BF;
      --back-soft: rgba(45, 212, 191, 0.20);
      --favorite: #FBBF24;
      --favorite-soft: rgba(251, 191, 36, 0.14);
      --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.4);
      --shadow-sm: 0 2px 8px rgba(0, 0, 0, 0.5);
      --shadow-md: 0 10px 28px rgba(0, 0, 0, 0.55);
      --shadow-lg: 0 28px 70px rgba(0, 0, 0, 0.75);
    }

    .root {
      font-family: "Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--text);
      font-size: 14px;
      line-height: 1.4;
      -webkit-font-smoothing: antialiased;
    }

    /* ──────────────── FAB (rounded square to match siblings) ──────────────── */
    .fab {
      position: fixed;
      bottom: 24px;
      left: 24px;
      width: 52px;
      height: 52px;
      border-radius: 16px;
      background: var(--grad-accent);
      color: white;
      border: none;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(99, 102, 241, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.10) inset;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 2147483647;
      transition: transform 180ms cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 180ms ease, left 320ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .fab:hover {
      transform: translateY(-3px);
      box-shadow: 0 8px 28px rgba(99, 102, 241, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.12) inset;
    }
    .fab:active { transform: translateY(-1px); }
    .fab.scanning { animation: cos-rrl-fab-pulse 1s ease-in-out infinite; }
    @keyframes cos-rrl-fab-pulse {
      0%, 100% { box-shadow: 0 4px 20px rgba(99, 102, 241, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.10) inset; }
      50%      { box-shadow: 0 6px 30px rgba(99, 102, 241, 0.85), 0 0 0 3px var(--accent-ring) inset; }
    }
    .fab svg { width: 22px; height: 22px; }
    .fab .badge {
      position: absolute;
      top: -6px;
      right: -6px;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 10px;
      background: var(--new);
      color: white;
      font-size: 10px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 0 0 2px var(--bg-grad-1);
    }
    .fab .badge:empty { display: none; }

    /* ──────────────── PANEL ──────────────── */
    .panel {
      position: fixed;
      top: 0;
      right: 0;
      width: min(480px, 100vw);
      height: 100vh;
      background: linear-gradient(180deg, var(--bg-grad-1), var(--bg-grad-2));
      border-left: 1px solid var(--border);
      z-index: 2147483647;
      transform: translateX(100%);
      transition: transform 320ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 320ms;
      display: flex;
      flex-direction: column;
    }
    .panel.open { transform: translateX(0); box-shadow: var(--shadow-lg); } /* only while open: closed, it lies right beside the page */

    /* ──────────────── HEADER ────────────────
       Tracker-style gradient strip. Title + icon buttons live on top
       of the colored band, so they all flip to white.
    */
    .panel-header {
      padding: 14px 16px 12px;
      background: var(--grad-accent);
      position: relative;
      flex-shrink: 0;
      color: var(--header-text);
    }

    .panel-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .panel-toolbar {
      padding: 12px 16px 10px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex-shrink: 0;
    }
    .panel-title {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.01em;
      margin: 0;
      flex: 1;
      display: flex;
      align-items: baseline;
      gap: 8px;
      color: var(--header-text);
    }
    .panel-title .accent {
      color: rgba(255, 255, 255, 0.78);
      font-weight: 800;
    }
    .panel-title .count {
      font-size: 11px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.72);
      letter-spacing: 0;
    }

    .icon-btn {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.14);
      color: var(--header-text);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 140ms, border-color 140ms, transform 140ms;
      padding: 0;
    }
    .icon-btn:hover {
      background: rgba(255, 255, 255, 0.28);
      border-color: rgba(255, 255, 255, 0.22);
    }
    .icon-btn:active { transform: scale(0.94); }
    .icon-btn svg { width: 14px; height: 14px; }
    .icon-btn.spinning svg { animation: cos-rrl-spin 0.8s linear infinite; }
    @keyframes cos-rrl-spin { to { transform: rotate(360deg); } }

    /* ──────────────── SEARCH ──────────────── */
    .search {
      position: relative;
    }
    .search input {
      width: 100%;
      padding: 9px 32px 9px 34px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      font-size: 13px;
      font-weight: 500;
      outline: none;
      transition: border-color 140ms, box-shadow 140ms, background 140ms;
      font-family: inherit;
    }
    .search input::placeholder { color: var(--text-muted); font-weight: 400; }
    .search input:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-ring);
      background: var(--surface);
    }
    .search svg {
      position: absolute;
      left: 11px;
      top: 50%;
      transform: translateY(-50%);
      width: 14px;
      height: 14px;
      color: var(--text-3);
      pointer-events: none;
    }
    .search-clear {
      position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
      display: none; align-items: center; justify-content: center;
      width: 22px; height: 22px; padding: 0; border: none; border-radius: 7px;
      background: transparent; color: var(--text-muted); cursor: pointer;
      font-size: 16px; line-height: 1; transition: background 140ms, color 140ms;
    }
    /* Reveal only when the field has text (placeholder hidden) */
    .search input:not(:placeholder-shown) ~ .search-clear { display: flex; }
    .search-clear:hover { background: var(--surface-2); color: var(--text); }

    /* ──────────────── FILTER CHIPS ──────────────── */
    .filter-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding-bottom: 1px;
    }
    .filter-tab {
      padding: 4px 6px;
      border-radius: 7px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-2);
      cursor: pointer;
      white-space: nowrap;
      transition: all 150ms ease;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .filter-tab:hover {
      border-color: var(--border-strong);
      color: var(--text);
    }
    .filter-tab.active {
      background: var(--grad-accent);
      color: white;
      border-color: transparent;
      box-shadow: 0 4px 12px var(--accent-soft);
    }
    .filter-tab .count {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 9px;
      background: rgba(255, 255, 255, 0.22);
      color: white;
      min-width: 16px;
      text-align: center;
    }
    .filter-tab:not(.active) .count { background: var(--surface-2); color: var(--text-2); }

    /* ──────────────── LIST ──────────────── */
    .list {
      flex: 1;
      overflow-y: auto;
      padding: 8px 10px 12px;
      display: block;
      scrollbar-color: var(--border-strong) transparent;
      scrollbar-width: thin;
    }
    .list::-webkit-scrollbar { width: 8px; }
    .list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 4px; }
    .list::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
    .list .row + .row { margin-top: 6px; }

    /* ──────────────── ROW (compact, single-line) ──────────────── */
    .list:not(.rendered-once) .row {
      animation: fadeUp 220ms ease both;
    }
    .row {
      position: relative;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 7px 10px 7px 14px;
      min-height: 38px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      transition: transform 150ms ease, border-color 150ms ease, background 150ms ease;
    }
    .row::before {
      content: '';
      position: absolute;
      left: 0; top: 0; bottom: 0;
      width: 3px;
      border-top-left-radius: 9px;
      border-bottom-left-radius: 9px;
      background: transparent;
      transition: background 200ms ease;
    }
    .row:hover {
      transform: translateX(2px);
      border-color: var(--border-strong);
      background: var(--surface-hover);
    }

    /* status-driven left stripe + tint */
    .row.status-available::before { background: var(--success); }
    .row.status-temp_unavailable::before { background: var(--warning); }
    .row.status-temp_unavailable { background: linear-gradient(90deg, var(--warning-soft) 0%, var(--surface) 30%); }
    .row.status-removed::before { background: var(--text-muted); }
    .row.status-removed { border-style: dashed; opacity: 0.7; }
    .row.is-new::before { background: var(--new); box-shadow: 0 0 12px var(--new); }
    .row.is-new { background: linear-gradient(90deg, var(--new-soft) 0%, var(--surface) 30%); }
    .row.is-back::before { background: var(--back); box-shadow: 0 0 12px var(--back); }
    .row.is-back { background: linear-gradient(90deg, var(--back-soft) 0%, var(--surface) 30%); }

    .row .name {
      flex: 1 1 auto;
      min-width: 0;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text);
      letter-spacing: -0.005em;
      line-height: 1.3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .row.status-removed .name { text-decoration: line-through; text-decoration-thickness: 1px; }

    .row .time {
      flex: 0 0 auto;
      font-size: 11px;
      font-weight: 600;
      color: var(--text-3);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .row.status-temp_unavailable .time { color: var(--warning); }
    .row.is-new .time { color: var(--new); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    .row.is-back .time { color: var(--back); font-weight: 700; }
    .row.status-removed .time { color: var(--text-muted); }
    .row .min { flex: 0 0 auto; font-size: 10px; font-weight: 700; color: var(--text-3); background: var(--surface-2); border: 1px solid var(--border); padding: 1px 6px; border-radius: 20px; white-space: nowrap; font-variant-numeric: tabular-nums; }

    .row .fav-btn {
      flex: 0 0 auto;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--text-3);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 150ms cubic-bezier(0.34, 1.56, 0.64, 1);
      padding: 0;
    }
    .row .fav-btn:hover {
      background: var(--favorite-soft);
      color: var(--favorite);
      border-color: var(--favorite);
      transform: scale(1.1);
    }
    .row .fav-btn.is-fav {
      color: var(--favorite);
      background: var(--favorite-soft);
      border-color: var(--favorite);
    }
    .row .fav-btn svg { width: 12px; height: 12px; }

    /* ──────────────── EMPTY STATE ──────────────── */
    .empty {
      padding: 50px 24px;
      text-align: center;
      color: var(--text-3);
      font-size: 13px;
      animation: fadeUp 320ms ease both;
    }
    .empty .icon {
      width: 52px;
      height: 52px;
      margin: 0 auto 14px;
      border-radius: 14px;
      background: var(--surface-2);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-muted);
    }
    .empty .icon svg { width: 24px; height: 24px; }
    .empty strong {
      color: var(--text);
      display: block;
      font-size: 14px;
      font-weight: 700;
      margin-bottom: 6px;
      letter-spacing: -0.01em;
    }
    .empty code {
      background: var(--surface-2);
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 11px;
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      color: var(--text-2);
    }

    /* ──────────────── FOOTER ──────────────── */
    .footer {
      padding: 9px 14px;
      border-top: 1px solid var(--border);
      background: var(--surface);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      color: var(--text-3);
    }
    .stats { display: flex; gap: 10px; flex-wrap: wrap; }
    .stat {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
    }
    .stat .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      box-shadow: 0 0 6px currentColor;
    }
    .stat.avail .dot   { background: var(--success); color: var(--success); }
    .stat.temp .dot    { background: var(--warning); color: var(--warning); }
    .stat.removed .dot { background: var(--text-muted); color: var(--text-muted); }
    .stat.new .dot     { background: var(--new); color: var(--new); }
    .stat .num { color: var(--text); }

    .last-scan { color: var(--text-3); font-weight: 500; }
    .last-scan.scanning { color: var(--accent); font-weight: 700; }

    /* ──────────────── TOASTS ──────────────── */
    .toast-stack {
      position: fixed;
      bottom: 24px;
      right: 24px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      z-index: 2147483647;
      pointer-events: none;
    }
    .toast {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-left: 3px solid var(--back);
      border-radius: 10px;
      padding: 10px 14px;
      box-shadow: var(--shadow-lg);
      min-width: 240px;
      max-width: 320px;
      display: flex;
      gap: 10px;
      align-items: center;
      font-size: 13px;
      pointer-events: auto;
      animation: slideInRight 260ms cubic-bezier(0.16, 1, 0.3, 1) both;
    }
    .toast.exit { animation: slideOutRight 220ms ease both; }
    .toast.clickable { cursor: pointer; }
    .toast.clickable:hover { transform: translateX(-2px); border-left-color: var(--accent); }
    .toast .toast-icon {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--back-soft);
      color: var(--back);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .toast .toast-icon svg { width: 14px; height: 14px; }
    .toast .toast-body { flex: 1; line-height: 1.3; }
    .toast .toast-body strong { display: block; font-weight: 700; font-size: 13px; }
    .toast .toast-body span { color: var(--text-3); font-size: 11px; }

    /* ──────────────── ANIMATIONS ──────────────── */
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(4px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes slideInRight {
      from { opacity: 0; transform: translateX(20px); }
      to   { opacity: 1; transform: translateX(0); }
    }
    @keyframes slideOutRight {
      from { opacity: 1; transform: translateX(0); }
      to   { opacity: 0; transform: translateX(20px); }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }

    @media (max-width: 540px) {
      .panel { width: 100vw; }
    }
  `;



  const ICONS = {
    gift: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    starOutline: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
    moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
    auto: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 12a4 4 0 0 0 0-8"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>`,
    // Sort variants — icon shown reflects the active mode
    sortSmart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l1.6 4.4L18 8l-4.4 1.6L12 14l-1.6-4.4L6 8l4.4-1.6L12 2zM18 14l1.06 2.94L22 18l-2.94 1.06L18 22l-1.06-2.94L14 18l2.94-1.06L18 14zM6 14l.8 2.2L9 17l-2.2.8L6 20l-.8-2.2L3 17l2.2-.8L6 14z"/></svg>`,
    sortAZ: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M4 12h7M4 18h4"/><path d="M17 4v16"/><polyline points="13 16 17 20 21 16"/></svg>`,
    sortRecent: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
  };

  // Shared FAB layout protocol — all three cooperating userscripts read
  // from the SAME roster and compute their slot deterministically from it.
  // Slot 0 = leftmost. Other scripts (Sorter, Tracker) get the same roster
  // and just set their own MY_FAB_ID.
  const FAB_ROSTER = [
    'cos-sorter-toggle',   // slot 0 — COS Offer Sorter
    'crt-toggle',           // slot 1 — Capital One Rewards Tracker
    'cos-rrl-fab',          // slot 2 — this script (light-DOM anchor)
    'cos-gcw-fab',          // slot 3 — COS Gift Card Wallet
  ];
  const MY_FAB_ID = 'cos-rrl-fab';
  const FAB_SIZE = 52;
  const FAB_GAP = 12;
  const FAB_BOTTOM = 24;
  const FAB_BASE_LEFT = 24;

  // Light-DOM anchor that mirrors the Shadow-DOM FAB's bounding box, so
  // sibling userscripts can discover this FAB via `getElementById`.
  let fabAnchor;
  function ensureFabAnchor() {
    if (fabAnchor && document.body.contains(fabAnchor)) return;
    fabAnchor = document.createElement('div');
    fabAnchor.id = MY_FAB_ID;
    fabAnchor.setAttribute('aria-hidden', 'true');
    fabAnchor.style.cssText = [
      'position: fixed',
      `bottom: ${FAB_BOTTOM}px`,
      `width: ${FAB_SIZE}px`,
      `height: ${FAB_SIZE}px`,
      'pointer-events: none',
      'visibility: hidden',
      'z-index: -1',
    ].join(';');
    document.body.appendChild(fabAnchor);
  }

  function positionFab() {
    if (!fab) return;
    ensureFabAnchor();

    // Slot = number of roster entries that come before me AND are
    // currently present + rendered (non-zero rect). This gives every
    // cooperating script a deterministic position regardless of mount
    // order — no race conditions, no musical chairs.
    const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
    // Stacked at slot 0 until we fan; once fanned, COMPACT — count only the apps
    // actually present before me, so a missing/uninstalled app leaves NO gap. We
    // fan straight to the tight slot and never shuffle left to fill a hole later.
    let slot = 0;
    if (_fanned) {
      for (let i = 0; i < myIdx; i++) {
        const el = document.getElementById(FAB_ROSTER[i]);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        slot++;
      }
    }
    const newLeft = FAB_BASE_LEFT + slot * (FAB_SIZE + FAB_GAP);
    // Snap (no animation) the first placement of a freshly-mounted FAB so it
    // appears at its slot instead of sliding in from the CSS default.
    if (!fab.style.left) {
      fab.style.transition = 'none';
      fab.style.left = newLeft + 'px';
      void fab.offsetWidth;
      fab.style.transition = '';
    } else {
      fab.style.left = newLeft + 'px';
    }
    fab.style.right = 'auto';
    fab.style.bottom = FAB_BOTTOM + 'px';
    fabAnchor.style.left = newLeft + 'px';
  }

  const positionFabDebounced = debounce(positionFab, 200);

  // Stack-then-fan: every app's button mounts at the first-from-left spot (slot 0).
  // Once the Tracker (the last sibling to mount — it waits for window.load + 800ms)
  // is present we know they're all loaded, so each button fans out to the RIGHT to
  // its real slot, staggered by index → they spread one by one. A fallback covers
  // the Tracker not being installed; a re-mount after the fan goes straight to slot.
  let _fanned = false;
  function scheduleFan() {
    if (_fanned) { positionFab(); return; }
    const t0 = Date.now();
    const fan = () => {
      if (_fanned) return;
      const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
      setTimeout(() => { if (_fanned) return; _fanned = true; positionFab(); }, myIdx * 110); // spread out one by one
    };
    const poll = () => {
      if (_fanned) return;
      if (document.getElementById('crt-toggle')) { fan(); return; }                 // Tracker present → all apps loaded
      const settled = document.readyState === 'complete' && Date.now() - t0 > 1000;  // page loaded, no Tracker → fan anyway
      if (settled || Date.now() - t0 > 8000) { fan(); return; }                      // absolute safety cap
      setTimeout(poll, 80);
    };
    poll();
  }

  function applyTheme() {
    if (!rootEl) return;
    let mode = state.settings.theme;
    if (mode === 'auto') {
      mode = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    rootEl.classList.remove('theme-light', 'theme-dark');
    rootEl.classList.add(mode === 'dark' ? 'theme-dark' : 'theme-light');
    // sync theme button icon
    const btn = panel?.querySelector('[data-action="theme"]');
    if (btn) {
      const setting = state.settings.theme;
      const iconKey = setting === 'auto' ? 'auto' : (setting === 'dark' ? 'moon' : 'sun');
      btn.innerHTML = ICONS[iconKey];
      btn.title = `Colors: ${{ auto: 'like your computer', light: 'light', dark: 'dark' }[setting] || setting}. Click to change`;
    }
  }

  function buildUI() {
    // Rebuild if we were never built OR our host was ripped out of the DOM.
    // Heavy host pages (notably /my-rewards/lifetime-savings during its data
    // load) re-render large subtrees and remove our injected nodes; the old
    // `if (shadowHost) return` guard then early-returned forever and the FAB
    // stayed gone. Checking document.body.contains lets us re-mount.
    if (shadowHost && document.body.contains(shadowHost)) return;
    shadowHost = document.createElement('div');
    shadowHost.id = ROOT_ID;
    shadowHost.style.cssText = 'all: initial; position: fixed; z-index: 2147483647;';
    document.body.appendChild(shadowHost);
    shadow = shadowHost.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    rootEl = document.createElement('div');
    rootEl.className = 'root';
    shadow.appendChild(rootEl);

    fab = document.createElement('button');
    fab.className = 'fab';
    fab.title = 'Redemption List: the gift cards you can get with your rewards';
    fab.innerHTML = `${ICONS.gift}<span class="badge"></span>`;
    fab.addEventListener('click', () => togglePanel());
    rootEl.appendChild(fab);
    scheduleFan();

    panel = document.createElement('aside');
    panel.className = 'panel';
    panel.innerHTML = `
      <header class="panel-header">
        <div class="panel-title-row">
          <h2 class="panel-title">
            <span class="accent">Redemption</span> List
            <span class="count" data-region="title-count"></span>
          </h2>
          <button class="icon-btn" data-action="theme" title="Light or dark">${ICONS.sun}</button>
          <button class="icon-btn" data-action="sort" title="Change the order">${ICONS.sortSmart}</button>
          <button class="icon-btn" data-action="export" title="Save your favorites and the history of this list as a file">${ICONS.download}</button>
          <button class="icon-btn" data-action="import" title="Bring back a saved file">${ICONS.upload}</button>
          <button class="icon-btn" data-action="refresh" title="Read the list again. This opens the gift card page first, if you are somewhere else">${ICONS.refresh}</button>
          <button class="icon-btn" data-action="close" title="Close">${ICONS.close}</button>
        </div>
      </header>
      <div class="panel-toolbar">
        <div class="search">
          ${ICONS.search}
          <input type="text" placeholder="Search gift cards…" data-input="search" />
          <button type="button" class="search-clear" data-action="clear-search" aria-label="Clear search" tabindex="-1">×</button>
        </div>
        <div class="filter-row" data-region="filters"></div>
      </div>
      <div class="list" data-region="list"></div>
      <footer class="footer">
        <div class="stats" data-region="stats"></div>
        <span class="last-scan" data-region="lastscan">—</span>
      </footer>
      <div class="toast-stack" data-region="toasts"></div>
      <input type="file" accept="application/json" data-input="importfile" style="display:none" />
    `;
    rootEl.appendChild(panel);

    panel.querySelector('[data-action="close"]').addEventListener('click', () => togglePanel(false));
    panel.querySelector('[data-action="theme"]').addEventListener('click', cycleTheme);
    panel.querySelector('[data-action="sort"]').addEventListener('click', cycleSort);
    panel.querySelector('[data-action="refresh"]').addEventListener('click', manualRescan);
    panel.querySelector('[data-action="export"]').addEventListener('click', exportBackup);
    panel.querySelector('[data-action="import"]').addEventListener('click', () => panel.querySelector('[data-input="importfile"]').click());
    panel.querySelector('[data-input="importfile"]').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) importBackup(f); e.target.value = ''; });
    panel.querySelector('[data-input="search"]').addEventListener('input', (e) => {
      searchQuery = e.target.value.toLowerCase().trim();
      renderList();
    });
    panel.querySelector('[data-action="clear-search"]').addEventListener('click', () => {
      const inp = panel.querySelector('[data-input="search"]');
      inp.value = ''; searchQuery = ''; renderList(); inp.focus();
    });

    applyTheme();
    syncSortButton();
    if (state.settings.panelOpen) togglePanel(true);
  }

  // Close sibling userscript panels (Sorter, Tracker) if either is open.
  // We use each panel's own close affordance rather than mutating internal
  // state — that way close animations / state cleanup work the way those
  // scripts expect. Safe to call when either script isn't installed.
  function closeOtherPanels() {
    // Prefer each sibling's public API for a clean close; fall back to DOM
    // affordances if that script is an older version without the API.
    try {
      if (window.__cosGCW?.isPanelOpen?.()) window.__cosGCW.closePanel();
    } catch (_) {}
    try {
      if (window.__cosSorter?.isPanelOpen?.()) {
        window.__cosSorter.closePanel();
      } else {
        const sorterPanel = document.getElementById('cos-sorter-panel');
        if (sorterPanel && getComputedStyle(sorterPanel).display !== 'none') {
          document.getElementById('cos-sorter-toggle')?.click();
        }
      }
    } catch (_) {}
    try {
      if (window.__crtTracker?.isPanelOpen?.()) {
        window.__crtTracker.closePanel();
      } else {
        const trackerPanel = document.getElementById('crt-panel');
        if (trackerPanel?.classList.contains('open')) {
          document.getElementById('crt-close-btn')?.click();
        }
      }
    } catch (_) {}
  }

  function togglePanel(open) {
    if (!panel) return;
    const isOpen = open ?? !panel.classList.contains('open');
    if (isOpen) closeOtherPanels();
    panel.classList.toggle('open', isOpen);
    state.settings.panelOpen = isOpen;
    saveState(state);
    if (isOpen) render();
  }

  function cycleTheme() {
    const order = ['auto', 'light', 'dark'];
    const cur = order.indexOf(state.settings.theme);
    state.settings.theme = order[(cur + 1) % order.length];
    saveState(state);
    applyTheme();
  }

  function render() {
    if (!panel) return;
    renderHeader();
    renderFilters();
    renderList();
    renderFooter();
    renderFabBadge();
  }

  function renderHeader() {
    const all = Object.values(state.brands);
    const avail = all.filter((b) => b.status === 'available').length;
    const total = all.length;
    const countEl = region('title-count');
    if (countEl) {
      countEl.textContent = total > 0 ? `${avail} of ${total}` : '';
    }
    const searchInput = panel?.querySelector('[data-input="search"]');
    if (searchInput && !searchQuery) {
      searchInput.setAttribute('placeholder', total > 0 ? `Search ${total} gift cards…` : 'Search gift cards…');
    }
  }

  function renderFabBadge() {
    if (!fab) return;
    const badge = fab.querySelector('.badge');
    const now = Date.now();
    // Union (by domain) of "new" brands and favorite-returns, so a brand that is
    // BOTH isn't double-counted — the badge equals distinct actionable brands.
    const actionable = new Set();
    for (const b of Object.values(state.brands)) if (isNewBrand(b)) actionable.add(b.domain);
    for (const d of (state.meta.lastBack || [])) {
      if (!state.favorites.includes(d)) continue;
      const b = state.brands[d];
      if (b && b.status === 'available' && (now - (b.becameAvailableAt || 0)) < BACK_TTL_MS) actionable.add(d);
    }
    badge.textContent = actionable.size > 0 ? String(actionable.size) : '';
  }

  function renderFilters() {
    const target = region('filters');
    const all = Object.values(state.brands);
    const counts = {
      all: all.length,
      favorites: all.filter((b) => state.favorites.includes(b.domain)).length,
      new: all.filter((b) => isNewBrand(b)).length,
      available: all.filter((b) => b.status === 'available').length,
      unavailable: all.filter((b) => b.status === 'temp_unavailable').length,
      removed: all.filter((b) => b.status === 'removed').length,
    };
    const tabs = [
      ['all',         'All',       null],
      ['favorites',   'Favorites', 'The gift cards you starred'],
      ['new',         'New',       'Added in the last 24 hours'],
      ['available',   'Available', 'You can get these now'],
      ['unavailable', 'Out',       'In the list, but you can’t get them right now'],
      ['removed',     'Removed',   'No longer in the list of Capital One Shopping'],
    ];
    target.innerHTML = tabs.map(([k, label, tooltip]) => {
      const isActive = state.settings.filter === k;
      const n = counts[k];
      // Show the count when it's non-zero OR when the tab is the active
      // filter (so the user can see "0" results in their current view).
      const showCount = n > 0 || isActive;
      return `<button class="filter-tab ${isActive ? 'active' : ''}" data-filter="${k}"${tooltip ? ` title="${escapeHtml(tooltip)}"` : ''}>
        ${escapeHtml(label)}${showCount ? `<span class="count">${n}</span>` : ''}
      </button>`;
    }).join('');
    target.querySelectorAll('[data-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        state.settings.filter = el.dataset.filter;
        saveState(state);
        renderFilters();
        renderList();
      });
    });
  }

  // A brand counts as "new" only while it's both freshly-flagged AND available.
  const isNewBrand = (b) => b.flagNew && b.status === 'available';

  function brandPassesFilter(b) {
    const f = state.settings.filter;
    if (f === 'favorites') return state.favorites.includes(b.domain);
    if (f === 'new') return isNewBrand(b);
    if (f === 'available') return b.status === 'available';
    if (f === 'unavailable') return b.status === 'temp_unavailable';
    if (f === 'removed') return b.status === 'removed';
    return true;
  }

  function brandPassesSearch(b) {
    if (!searchQuery) return true;
    return b.brandName.toLowerCase().includes(searchQuery)
        || b.domain.toLowerCase().includes(searchQuery);
  }

  // ────────────────────────────────────────────────────────────────────────
  // SORTING
  // ────────────────────────────────────────────────────────────────────────
  // Order in this array IS the cycle order; cycleSort advances one step.
  const SORT_MODES = [
    { key: 'smart',  label: 'favorites first, then what you can get now', icon: 'sortSmart'  },
    { key: 'name',   label: 'A → Z',   icon: 'sortAZ'     },
    { key: 'recent', label: 'newest first', icon: 'sortRecent' },
  ];

  function cycleSort() {
    const cur = SORT_MODES.findIndex((m) => m.key === state.settings.sort);
    const next = SORT_MODES[(cur + 1) % SORT_MODES.length];
    state.settings.sort = next.key;
    saveState(state);
    syncSortButton();
    renderList();
  }

  // Mirrors current sort mode into the header button (icon + title).
  function syncSortButton() {
    const btn = panel?.querySelector('[data-action="sort"]');
    if (!btn) return;
    const mode = SORT_MODES.find((m) => m.key === state.settings.sort) || SORT_MODES[0];
    btn.innerHTML = ICONS[mode.icon];
    btn.title = `Order: ${mode.label}. Click to change`;
  }

  function sortBrands(arr) {
    const mode = state.settings.sort || 'smart';
    const favSet = new Set(state.favorites);

    if (mode === 'name') {
      // Pure alphabetical, ignoring favorites/status.
      return arr.slice().sort((a, b) => a.brandName.localeCompare(b.brandName));
    }

    if (mode === 'recent') {
      // Newest first by firstSeen. Ties broken alphabetically.
      return arr.slice().sort((a, b) => {
        if (b.firstSeen !== a.firstSeen) return b.firstSeen - a.firstSeen;
        return a.brandName.localeCompare(b.brandName);
      });
    }

    // Default: smart sort — favorites → status → new → name.
    const statusRank = { available: 0, temp_unavailable: 1, removed: 2 };
    return arr.slice().sort((a, b) => {
      const af = favSet.has(a.domain) ? 0 : 1;
      const bf = favSet.has(b.domain) ? 0 : 1;
      if (af !== bf) return af - bf;
      if (statusRank[a.status] !== statusRank[b.status]) {
        return statusRank[a.status] - statusRank[b.status];
      }
      if (!!a.flagNew !== !!b.flagNew) return a.flagNew ? -1 : 1;
      return a.brandName.localeCompare(b.brandName);
    });
  }

  function renderList() {
    const container = region('list');
    const matching = Object.values(state.brands).filter(brandPassesFilter).filter(brandPassesSearch);
    const sorted = sortBrands(matching);

    if (sorted.length === 0) {
      const noBrands = Object.keys(state.brands).length === 0;
      container.innerHTML = `<div class="empty">
        <div class="icon">${ICONS.inbox}</div>
        <strong>${noBrands ? 'No gift cards read yet' : 'Nothing found'}</strong>
        ${noBrands
          ? `This list shows which gift cards you can get with your rewards. Press ↻ above: it opens the page with the gift cards and reads it.`
          : `Clear the search, or choose All.`}
      </div>`;
      return;
    }

    container.innerHTML = sorted.map(rowHtml).join('');
    // After the first render, lock animations off so favorite toggles, theme
    // switches, and subsequent scans never visibly flash. Set on the next
    // frame so the first render's animation actually plays.
    if (!container.classList.contains('rendered-once')) {
      requestAnimationFrame(() => container.classList.add('rendered-once'));
    }
    container.querySelectorAll('[data-fav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFavorite(el.dataset.fav);
      });
    });
    container.querySelectorAll('[data-open]').forEach((el) => {
      el.addEventListener('click', () => {
        const b = state.brands[el.dataset.open];
        if (!b) return;
        if (b.status === 'available') window.open(redeemUrlOf(b.domain), '_blank', 'noopener,noreferrer');
        if (b.flagNew) { b.flagNew = false; saveState(state); render(); }
      });
    });
  }

  function redeemUrlOf(domain) {
    return '/gift-card-checkout/' + encodeURIComponent(domain);
  }

  function rowHtml(b) {
    const isFav = state.favorites.includes(b.domain);
    const isNew  = isNewBrand(b);
    const isBack = (state.meta.lastBack || []).includes(b.domain)
      && b.status === 'available'
      && (Date.now() - (b.becameAvailableAt || 0)) < BACK_TTL_MS;
    const classes = [
      'row',
      `status-${b.status}`,
      isNew && 'is-new',
      isBack && 'is-back',
    ].filter(Boolean).join(' ');

    // Single inline label after the brand name
    let timeText, timeTip = '';
    if (isNew) {
      timeText = 'new';
      timeTip = 'This gift card came into the list in the last 24 hours';
    } else if (isBack) {
      timeText = `back ${fmtTimeCompact(b.becameAvailableAt)}`;
      timeTip = 'It was out, and you can get it again since ' + fmtSince(b.becameAvailableAt);
    } else if (b.status === 'available') {
      // When THIS script first saw the brand — not when C1S added it, and not a restock.
      timeText = 'since ' + fmtSince(b.firstSeen);
      timeTip = 'In this list since ' + fmtSince(b.firstSeen) + '. Capital One Shopping may have had it before that.';
    } else if (b.status === 'temp_unavailable') {
      timeText = `out ${fmtTimeCompact(b.becameUnavailableAt || b.lastUnavailableAt)}`;
      timeTip = 'You cannot get this gift card right now. Out since ' + fmtSince(b.becameUnavailableAt || b.lastUnavailableAt);
    } else if (b.status === 'removed') {
      timeText = `gone ${fmtTimeCompact(b.lastAvailableAt)}`;
      timeTip = 'Capital One Shopping no longer lists this gift card. Last there on ' + fmtSince(b.lastAvailableAt);
    }

    return `
      <div class="${escapeHtml(classes)}" data-open="${escapeHtml(b.domain)}"${b.status === 'available' ? ' title="Click to open this gift card"' : ''}>
        <span class="name">${escapeHtml(b.brandName)}</span>
        ${b.minRedemptionAmount != null ? `<span class="min" title="You need at least this much in rewards to get one">$${escapeHtml(String(b.minRedemptionAmount))} min</span>` : ''}
        <span class="time"${timeTip ? ` title="${escapeHtml(timeTip)}"` : ''}>${escapeHtml(timeText || '')}</span>
        <button class="fav-btn ${isFav ? 'is-fav' : ''}" data-fav="${escapeHtml(b.domain)}" title="${isFav ? 'Remove from your favorites' : 'Add to your favorites. You get a notice when it is back'}" aria-label="${isFav ? 'Remove from your favorites' : 'Add to your favorites'}: ${escapeHtml(b.brandName)}">
          ${ICONS.starOutline}
        </button>
      </div>
    `;
  }

  function toggleFavorite(domain) {
    const i = state.favorites.indexOf(domain);
    if (i >= 0) state.favorites.splice(i, 1);
    else state.favorites.push(domain);
    saveState(state);
    render();
  }

  // Track which favorite-return toasts have been shown this session so we
  // don't spam the user if reconcile re-runs.
  const toastsShown = new Set();

  function showToast(opts) {
    if (!panel) return;
    const stack = region('toasts');
    if (!stack) return;
    const toast = document.createElement('div');
    toast.className = 'toast' + (opts.redeemUrl ? ' clickable' : '');
    toast.innerHTML = `
      <div class="toast-icon">${ICONS.check}</div>
      <div class="toast-body">
        <strong>${escapeHtml(opts.title || 'Update')}</strong>
        <span>${escapeHtml(opts.message || '')}</span>
      </div>
    `;
    // Make the back-in-stock toast actually do what its copy says — open redeem.
    if (opts.redeemUrl) toast.addEventListener('click', () => window.open(opts.redeemUrl, '_blank', 'noopener,noreferrer'));
    stack.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('exit');
      setTimeout(() => toast.remove(), 240);
    }, opts.duration || 5500);
  }

  function notifyFavoriteReturns() {
    const back = state.meta.lastBack || [];
    for (const domain of back) {
      if (!state.favorites.includes(domain)) continue;
      if (toastsShown.has(domain)) continue;
      const b = state.brands[domain];
      if (!b) continue;
      toastsShown.add(domain);
      showToast({
        title: `${b.brandName} is back`,
        message: b.minRedemptionAmount != null
          ? `From $${b.minRedemptionAmount}. Click to open it`
          : 'Click to open it',
        redeemUrl: redeemUrlOf(domain),
      });
    }
  }

  function renderFooter() {
    const stats = region('stats');
    const all = Object.values(state.brands);
    const avail = all.filter((b) => b.status === 'available').length;
    const temp  = all.filter((b) => b.status === 'temp_unavailable').length;
    const gone  = all.filter((b) => b.status === 'removed').length;
    const fresh = all.filter((b) => isNewBrand(b)).length;
    stats.innerHTML = `
      <span class="stat avail" title="You can get these now"><span class="dot"></span><span class="num">${avail} available</span></span>
      ${temp ? `<span class="stat temp" title="In the list, but you can’t get them right now"><span class="dot"></span><span class="num">${temp} out</span></span>` : ''}
      ${gone ? `<span class="stat removed" title="No longer in the list of Capital One Shopping"><span class="dot"></span><span class="num">${gone} removed</span></span>` : ''}
      ${fresh ? `<span class="stat new" title="Added in the last 24 hours"><span class="dot"></span><span class="num">${fresh} new</span></span>` : ''}
    `;
    paintScanLabel();
  }

  // ────────────────────────────────────────────────────────────────────────
  // INITIAL MOUNT — wait once for the list to appear, scan, then stop watching
  // ────────────────────────────────────────────────────────────────────────
  let mountObserver = null;
  let mountTimeoutId = null;

  function scanWhenListMounts() {
    // Try immediately — on a hard refresh the list may already be in the DOM.
    if (tryScanNow()) return;

    // Disconnect any previous observer (e.g. from a prior SPA navigation
    // into the rewards page that hasn't fired yet).
    if (mountObserver) mountObserver.disconnect();
    if (mountTimeoutId) clearTimeout(mountTimeoutId);

    // Capture our own observer reference. A later scanWhenListMounts() may
    // replace mountObserver while this one's debounced callback is still
    // pending; without the identity guard, the stale callback would disconnect
    // the NEW observer (worse than a redundant scan).
    const myObs = new MutationObserver(debounce(() => {
      if (mountObserver !== myObs) return; // superseded by a newer mount-wait
      if (tryScanNow()) {
        myObs.disconnect();
        mountObserver = null;
        if (mountTimeoutId) { clearTimeout(mountTimeoutId); mountTimeoutId = null; }
      }
    }, 200));
    mountObserver = myObs;
    myObs.observe(document.body, { childList: true, subtree: true });

    // Safety net: give up after 20s of waiting.
    mountTimeoutId = setTimeout(() => {
      if (mountObserver === myObs) { myObs.disconnect(); mountObserver = null; }
      mountTimeoutId = null;
    }, 20000);
  }

  function tryScanNow() {
    const listEl = findListEl();
    if (!listEl) return false;
    const brands = extractBrandsFromFiber();
    if (!brands || brands.length === 0) return false;
    reconcile(brands);
    return true;
  }

  // ────────────────────────────────────────────────────────────────────────
  // INIT
  // ────────────────────────────────────────────────────────────────────────
  function handleUrlChange() {
    // The FAB shows on every COS page, so re-slot it on every route change —
    // sibling FABs (Sorter, Tracker) may mount or unmount as the user moves
    // between pages. We only re-scan on the rewards page, where the list lives.
    positionFab();
    if (isOnRewardsPage()) {
      scanWhenListMounts();
    }
  }

  // Re-mount if a heavy host-page re-render removed our nodes. buildUI() and
  // ensureFabAnchor() both no-op when we're still attached, so this is cheap
  // to call on every body mutation / on a slow interval.
  function ensureMounted() {
    const detached = !shadowHost || !document.body.contains(shadowHost);
    buildUI();
    if (detached) positionFab();
  }

  function init() {
    log(`v0.10.0 initializing on ${location.pathname}`);
    buildUI();

    // SPA-aware navigation: COS uses history.pushState to move between
    // routes, so we listen for URL changes and scan when entering rewards.
    watchUrlChanges(handleUrlChange);

    // Arrived via the Rescan button's cross-page redirect? Open the panel and
    // run the rescan (with loader) once the brand list mounts.
    let autoRescan = false;
    try {
      if (sessionStorage.getItem(AUTO_RESCAN_FLAG)) {
        sessionStorage.removeItem(AUTO_RESCAN_FLAG);
        autoRescan = onRedeemPage();
      }
    } catch (_) {}

    if (autoRescan) {
      togglePanel(true);
      rescanWhenReady();
    } else if (isOnRewardsPage()) {
      scanWhenListMounts();
    }

    // Position FAB beside other COS userscripts (Sorter, Tracker).
    // Sibling scripts may mount before or after us, so we re-run on body
    // mutations and on viewport resize.
    positionFab();
    setTimeout(positionFab, 600);
    setTimeout(positionFab, 2000);
    // Body mutations can mean siblings (re)mounted OR that a host re-render
    // wiped our nodes — so re-mount if needed, then re-slot.
    const onBodyMutation = debounce(() => { ensureMounted(); positionFab(); }, 200);
    const positionObs = new MutationObserver(onBodyMutation);
    positionObs.observe(document.body, { childList: true });
    window.addEventListener('resize', positionFabDebounced);
    // Safety net for wipes the observer might miss (e.g. a full body replace).
    setInterval(ensureMounted, 3000);

    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ────────────────────────────────────────────────────────────────────────
  // DIAGNOSTICS
  // ────────────────────────────────────────────────────────────────────────
  window.__cosRRL = {
    state: () => state,
    brands: () => Object.values(state.brands),
    // Mount-aware: on the redeem page (where the Collector calls this right after
    // navigating) poll for the React list to mount before scanning, so a slow
    // mount no longer silently loses the scan and staler the cloud snapshot.
    forceRescan: () => { if (onRedeemPage()) rescanWhenReady(); else doScan(); },
    dumpUnavailable: () => Object.values(state.brands).filter((b) => b.status === 'temp_unavailable'),
    dumpNew: () => Object.values(state.brands).filter((b) => b.flagNew),
    dumpRemoved: () => Object.values(state.brands).filter((b) => b.status === 'removed'),

    // Public panel-control API — stable interop for sibling userscripts
    // that want to coordinate mutually-exclusive panel state.
    isPanelOpen: () => !!panel?.classList.contains('open'),
    openPanel: () => togglePanel(true),
    closePanel: () => togglePanel(false),
    togglePanel: () => togglePanel(),

    // Preview helpers — modify in-memory state only, NOT persisted.
    // The next real scan will revert these. Useful for testing visual treatments.
    previewState: (domain, status) => {
      const b = state.brands[domain];
      if (!b) { console.warn(`[COS-RRL] Unknown domain: ${domain}. Try: __cosRRL.brands().slice(0,5).map(b=>b.domain)`); return; }
      if (!['available', 'temp_unavailable', 'removed'].includes(status)) {
        console.warn(`[COS-RRL] status must be one of: available, temp_unavailable, removed`); return;
      }
      b.status = status;
      if (status !== 'available') b.becameUnavailableAt = Date.now();
      render();
      console.log(`[COS-RRL] Previewing ${domain} as ${status}. Next real scan will overwrite this.`);
    },
    previewFavoriteBack: (domain) => {
      const b = state.brands[domain];
      if (!b) { console.warn(`[COS-RRL] Unknown domain`); return; }
      if (!state.favorites.includes(domain)) state.favorites.push(domain);
      state.meta.lastBack = [domain];
      b.status = 'available';
      b.becameAvailableAt = Date.now();
      toastsShown.delete(domain);
      render();
      notifyFavoriteReturns();
    },
    previewNew: (domain) => {
      const b = state.brands[domain];
      if (!b) { console.warn(`[COS-RRL] Unknown domain`); return; }
      b.flagNew = true;
      render();
    },

    reset: () => {
      if (confirm('Reset all COS-RRL data? Favorites and history will be lost.')) {
        localStorage.removeItem(STORAGE_KEY);
        state = defaultState();
        toastsShown.clear();
        render();
        log('Reset.');
      }
    },
  };
  log('Diagnostics: window.__cosRRL — { state, brands, forceRescan, reset, isPanelOpen, openPanel, closePanel, togglePanel, dumpUnavailable, dumpNew, dumpRemoved, previewState, previewFavoriteBack, previewNew }');
})();
/* <<< cos-rewards-redemption-list.user.js */
})({ script: {"name":"C1S — Rewards Redemption List","version":"0.13.3"} }, true);
  });

  start("wallet", "Gift Card Wallet", "__cosGCW", false, () => {
(function (GM_info, COS_APPS_BUNDLE) {
/* >>> cos-gift-card-wallet.user.js 1.8.4 */
(function () {
  'use strict';
  if (window.__cosApps && typeof COS_APPS_BUNDLE === 'undefined') return; // COS Apps already runs this app

  // ────────────────────────────────────────────────────────────────────────
  // CONFIG
  // ────────────────────────────────────────────────────────────────────────
  const DEBUG = true;
  const STORAGE_KEY = 'cos_gcw_data_v1';      // canonical app state (read by the collector)
  const LAST_SCAN_KEY = 'cos_gcw_last_scan';  // collector "scan done" signal
  const SCAN_STATUS_KEY = 'cos_gcw_last_scan_status'; // 'ok' | 'error: …' — read by the collector to flag partial
  const ROOT_ID = 'cos-gcw-root';

  // The gift-card purchase history lives on this route. We read its LOADER DATA
  // rather than the DOM — no scraping, no collision with the page's own React
  // tree. Under RR7 that means asking the data router's fetcher API to run the
  // loader for us (see fetcherLoadPage); the pre-RR7 JSON data request
  // (?_data=<routeId>) is kept as a fallback. Both work from ANY COS page once
  // you're logged in.
  const PAGE_PATH = '/account-settings/gift-card-purchases';
  const ROUTE_ID = 'routes/__app/account-settings/__account-settings/gift-card-purchases';
  const PAGE_SIZE = 10;     // C1S returns 10 purchases per page
  const MAX_PAGES = 60;     // safety cap (600 purchases) so a bad param can't loop forever

  // Auto-scan budget. A landing scan is CHEAP by design: it reads page 1 and, if
  // the site's total and page-1 head both match the last complete walk, stops
  // there (1 request instead of `total/10`). So we can afford to check on every
  // visit and still show a card you redeemed a minute ago — the interval below is
  // only an anti-thrash floor for rapid SPA re-entry, not a staleness window.
  // The Refresh button and the collector's forceRescan() always do a full walk.
  const AUTO_SCAN_MIN_INTERVAL_MS = 60 * 1000;             // 1min — anti-thrash only
  // A quick check can't see a change that leaves both the total and page 1 alone
  // (e.g. an old card's status flipping on page 6), so force a complete walk this
  // often regardless.
  const FULL_RESCAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;      // 24h

  // ────────────────────────────────────────────────────────────────────────
  // LOG
  // ────────────────────────────────────────────────────────────────────────
  const log  = (...a) => DEBUG && console.log('%c[COS-GCW]', 'color:#e879f9;font-weight:600', ...a);
  const warn = (...a) => DEBUG && console.warn('[COS-GCW]', ...a);
  const err  = (...a) => console.error('[COS-GCW]', ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ── Canonical brand identity — KEEP IDENTICAL across all COS scripts ──
  // A brand's key is its domain when known, else a slug of its name — the same
  // identity the dashboard's brandKey and the collector use to join a
  // brand across accounts. Domain wins, so a feed RENAME never changes the key.
  // If you edit this, update the copy in every cos-*.user.js + collector.user.js.
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const brandKey = (domain, name) => (domain ? String(domain).toLowerCase().trim() : slug(name));

  // ────────────────────────────────────────────────────────────────────────
  // UTIL
  // ────────────────────────────────────────────────────────────────────────
  const debounce = (fn, ms) => {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  };

  const escapeHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

  // Only ever emit http/https URLs into the DOM (brand art + favicon). Anything
  // else (javascript:, data:, …) is dropped.
  const safeHttpUrl = (u) => {
    try { const x = new URL(u, location.origin); return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : ''; }
    catch (_) { return ''; }
  };

  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const fmtMoney = (n, cur = 'USD') => {
    const v = Number(n) || 0;
    try { return v.toLocaleString(undefined, { style: 'currency', currency: cur || 'USD' }); }
    catch (_) { return '$' + v.toFixed(2); }
  };
  // Compact money for dense chips: "$1.2k", "$340", "$12.50". Only abbreviates
  // for USD (where the '$' prefix is correct); any other currency falls back to
  // the full currency-aware fmtMoney rather than mislabeling it "$".
  const fmtMoneyShort = (n, cur = 'USD') => {
    const v = Number(n) || 0;
    if ((cur || 'USD') === 'USD' && Math.abs(v) >= 1000) return '$' + (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + 'k';
    return fmtMoney(v, cur);
  };
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  // ────────────────────────────────────────────────────────────────────────
  // SPA NAVIGATION — COS is a Remix SPA; wrap history so route changes notify us.
  // ────────────────────────────────────────────────────────────────────────
  const onPurchasesPage = () => location.pathname.replace(/\/+$/, '') === PAGE_PATH;

  function watchUrlChanges(callback) {
    let lastUrl = location.href;
    const check = () => {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      callback();
    };
    for (const method of ['pushState', 'replaceState']) {
      const orig = history[method];
      history[method] = function () {
        const result = orig.apply(this, arguments);
        Promise.resolve().then(check);
        return result;
      };
    }
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);
  }

  // ────────────────────────────────────────────────────────────────────────
  // STATE
  // ────────────────────────────────────────────────────────────────────────
  const defaultState = () => ({
    schemaVersion: 1,
    cards: {},   // id (uuid) → CardRecord
    // lastSiteTotal / lastHeadFp / lastFullScanAt are the quick-check baseline:
    // what the SITE reported the last time we walked every page successfully.
    // (meta.total is our own card count, which never shrinks — a card that drops
    // off the site is kept — so it can't be compared against the site's total.)
    meta: {
      lastScanAt: 0, scanCount: 0, total: 0, lastFingerprint: '',
      lastFullScanAt: 0, lastSiteTotal: -1, lastHeadFp: '',
    },
    settings: {
      theme: 'auto',    // 'auto' | 'light' | 'dark'
      filter: 'all',    // 'all' | 'unused' | 'partial' | 'used' | 'archived'
      sort: 'recent',   // 'recent' | 'brand' | 'remaining' | 'face'
      panelOpen: false,
    },
  });

  /*
    CardRecord shape — three zones so a rescan never clobbers your edits:

      ── scraped (refreshed every scan; purchases are immutable history) ──
      id            string uuid        — C1S primary key, our identity
      brand         string             — brand_name
      domain        string             — merchant domain (favicon / brand art)
      faceValue     number (dollars)   — amount/100 (C1S stores cents)
      currency      string             — 'USD'
      purchasedAt   string ISO         — created_at
      orderId       string             — order_id (the UI "Order Number")
      statusSrc     string             — fulfillment status (usually "complete")
      image         string             — brand art URL (from image_urls)
      firstSeen     ts
      lastSeen      ts

      NOTE: card_number / card_pin / security_code / redemption_url / meta /
      rewardsToken are deliberately NEVER read or stored — they're bearer
      secrets and this app is a balance tracker, not a code vault.

      ── user-owned (survives every rescan) ──
      user: {
        remaining   number (dollars)   — canonical spendable balance; seeded to faceValue
        note        string
        spends      [{ ts, amount, desc }] — audit trail (desc = optional "what for"); logging one decrements `remaining`
        archived    bool               — hide from normal views
        updatedAt   ts
      }
  */

  function freshUser(faceValue, now) {
    return { remaining: round2(faceValue), note: '', spends: [], archived: false, updatedAt: now };
  }

  // Rebuild a card from an explicit allowlist — scraped fields + the user zone,
  // NOTHING else. Guards both loadState and importBackup: a legacy or
  // hand-edited backup (or a pre-allowlist store) could otherwise smuggle
  // bearer secrets (card_number, PIN, security_code, redemption_url) into
  // state, which the collector then uploads verbatim.
  function sanitizeCard(id, c, now) {
    const u = (c && c.user) || {};
    return {
      id: String(c.id || id),
      brand: c.brand || 'Gift card',
      domain: c.domain || '',
      faceValue: round2(c.faceValue),
      currency: c.currency || 'USD',
      purchasedAt: c.purchasedAt || '',
      orderId: c.orderId || '',
      statusSrc: c.statusSrc || '',
      image: c.image ? safeHttpUrl(c.image) : '',
      firstSeen: c.firstSeen || now,
      lastSeen: c.lastSeen || now,
      user: {
        remaining: typeof u.remaining === 'number' ? u.remaining : round2(c.faceValue),
        note: String(u.note || ''),
        spends: (Array.isArray(u.spends) ? u.spends : []).map((s) => {
          const e = { ts: (s && s.ts) || 0, amount: round2(s && s.amount) };
          if (s && s.desc) e.desc = String(s.desc).slice(0, 60);
          return e;
        }),
        archived: !!u.archived,
        updatedAt: u.updatedAt || 0,
      },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const def = defaultState();
      const cards = {};
      const now = Date.now();
      for (const [id, c] of Object.entries(parsed.cards || {})) {
        if (!c) continue;
        cards[id] = sanitizeCard(id, c, now);
      }
      return {
        ...def, ...parsed,
        cards,
        meta: { ...def.meta, ...(parsed.meta || {}) },
        settings: { ...def.settings, ...(parsed.settings || {}) },
      };
    } catch (e) {
      err('Failed to load state, resetting:', e);
      return defaultState();
    }
  }

  // Returns false when the write fails (e.g. quota) so callers that report scan
  // health can refuse to claim "ok" over a state that never actually persisted.
  function saveState(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); return true; }
    catch (e) { err('Failed to save state:', e); return false; }
  }

  let state = loadState();

  function stampScanSignal() {
    try { localStorage.setItem(LAST_SCAN_KEY, String(Date.now())); } catch (_) {}
  }

  // Spendable status derived purely from remaining vs face — no stored flag to
  // drift out of sync. ~half-a-cent tolerance avoids float noise.
  function cardState(c) {
    const face = Number(c.faceValue) || 0;
    const rem = Number(c.user?.remaining) || 0;
    if (rem <= 0.005) return 'used';
    if (rem < face - 0.005) return 'partial';
    return 'unused';
  }

  // ────────────────────────────────────────────────────────────────────────
  // EXTRACTION — read the Remix loader JSON, strip every sensitive field.
  // ────────────────────────────────────────────────────────────────────────
  const currentRouteData = () => {
    // Aug 2026: the site migrated Remix → React Router 7; loader data moved to
    // __reactRouterDataRouter.state.loaderData (same route id). Old global kept
    // as a fallback for any straggler Remix build.
    try {
      return window.__reactRouterDataRouter?.state?.loaderData?.[ROUTE_ID]
        || window.__remixContext?.state?.loaderData?.[ROUTE_ID] || null;
    }
    catch (_) { return null; }
  };

  // Pick a small-but-crisp brand image from the size-keyed image_urls object.
  function pickImage(imageUrls) {
    if (!imageUrls || typeof imageUrls !== 'object') return '';
    const prefer = ['130w-326ppi', '200w-326ppi', '80w-326ppi', '278w-326ppi', '300w-326ppi'];
    for (const k of prefer) if (imageUrls[k]) return safeHttpUrl(imageUrls[k]);
    const first = Object.values(imageUrls).find((v) => typeof v === 'string');
    return first ? safeHttpUrl(first) : '';
  }

  // Map ONE raw purchase → scraped card fields. Sensitive fields are never copied.
  function mapRawCard(raw) {
    if (!raw || !raw.id) return null;
    return {
      id: String(raw.id),
      brand: raw.brand_name || raw.strict_brand_name || raw.name || raw.domain || 'Gift card',
      domain: raw.domain || '',
      faceValue: round2((Number(raw.amount) || 0) / 100), // C1S amounts are in cents
      currency: raw.currency || 'USD',
      purchasedAt: raw.created_at || raw.updated_at || '',
      orderId: raw.order_id || '',
      statusSrc: raw.status || '',
      image: pickImage(raw.image_urls),
    };
  }

  // The site's reported total, or null when it isn't a usable count. `typeof x
  // === 'number'` is not enough — NaN and negatives pass it, and a bogus total
  // that sneaks through decides both when pagination stops and whether a scan
  // may claim it read everything.
  const siteTotal = (v, fallback) =>
    (Number.isInteger(v) && v >= 0) ? v : (Number.isInteger(fallback) && fallback >= 0 ? fallback : 0);

  // Catalog signature. Purchases are near-immutable, but `status` DOES change
  // (a card can be fulfilled later), so it rides the fingerprint too — id-only
  // would take reconcile's "nothing changed" shortcut and leave statusSrc stale
  // forever. Sorted: a pure reorder is not a change.
  const fingerprint = (rawItems) =>
    (rawItems || []).filter((r) => r && r.id)
      .map((r) => String(r.id) + ':' + String(r.status || ''))
      .sort().join('|');

  // Page-1 signature for the quick check. Deliberately NOT sorted and includes
  // status: any insertion, removal, reorder or status flip in the newest 10
  // purchases forces the full walk. Cheap to be strict here — a false "changed"
  // costs one extra scan, a false "unchanged" costs correctness.
  const headFingerprint = (rawItems) =>
    (rawItems || []).map((r) => (r ? String(r.id) + ':' + String(r.status || '') : '')).join('|');

  // Can a landing scan stop after page 1? Only when the site agrees with the last
  // walk that read EVERY page and persisted it.
  function canQuickSkip(total, headFp) {
    const m = state.meta;
    return m.scanCount > 0
      && m.lastFullScanAt > 0
      && Date.now() - m.lastFullScanAt < FULL_RESCAN_MAX_AGE_MS
      && m.lastSiteTotal === total
      && !!m.lastHeadFp && m.lastHeadFp === headFp;
  }

  // ────────────────────────────────────────────────────────────────────────
  // FETCH — pull every page of purchases via the Remix data endpoint.
  // ────────────────────────────────────────────────────────────────────────
  async function fetchPage(page) {
    const url = `${PAGE_PATH}?_data=${encodeURIComponent(ROUTE_ID)}&page=${page}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();                    // throws on non-JSON (e.g. a login redirect)
    const data = json && json.purchases ? json : (json[ROUTE_ID] || json);
    const p = data && data.purchases;
    if (!p || !Array.isArray(p.items)) throw new Error('unexpected shape');
    return { items: p.items, total: siteTotal(p.total, p.items.length) };
  }

  // RR7 pagination, preferred transport: the data router's OWN fetcher API. This
  // is what useFetcher() is built on — it runs the route loader for an arbitrary
  // href (RR issues GET <path>.data?page=N&_routes=<routeId> under the hood) and
  // hands back the DECODED loader data, so we neither navigate nor parse the
  // turbo-stream wire format ourselves. Verified 2026-08-09 against the live site:
  // works from ANY page (not just the purchases route) and location never moves.
  //
  // The one catch: RR garbage-collects an unclaimed fetcher's data almost
  // immediately (no component is subscribed to our key), so reading getFetcher()
  // after the await returns nothing. We capture the payload from the subscribe
  // callback the moment it lands instead.
  // Failure is TYPED, not just null: only 'unavailable' (this build has no
  // fetcher API at all) may escalate to the visible router walk. A timeout, a
  // login redirect or a malformed payload must NOT — those are transient or
  // authentication problems, and answering them by hijacking the page you're
  // reading makes a bad situation worse.
  const FETCHER_PAGE_TIMEOUT_MS = 12000;
  let fetcherSeq = 0;
  async function fetcherLoadPage(pg) {
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.fetch !== 'function' || typeof dr.subscribe !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }
    const key = 'cos-gcw-' + pg + '-' + Math.floor(performance.now()) + '-' + (fetcherSeq++);
    const hrefBefore = location.href;
    let captured;
    let unsub = null;
    let timedOut = false;
    try {
      unsub = dr.subscribe((s) => {
        const f = s.fetchers.get(key);
        if (f && f.data !== undefined && captured === undefined) captured = f.data;
      });
      // Bound the WHOLE operation, not just the post-await poll: dr.fetch()
      // returns a promise that a hung loader never settles, which would strand
      // the scan (and its spinner) forever.
      const started = Date.now();
      const done = (async () => {
        const p = dr.fetch(key, ROUTE_ID, PAGE_PATH + '?page=' + pg);
        if (p && typeof p.then === 'function') await p;
        // The payload can land on the same tick the fetcher goes idle, so poll
        // briefly for the subscribe callback to fire.
        while (captured === undefined && Date.now() - started < FETCHER_PAGE_TIMEOUT_MS) await sleep(100);
      })();
      await Promise.race([done, sleep(FETCHER_PAGE_TIMEOUT_MS).then(() => { timedOut = true; })]);
    } catch (e) {
      warn('fetcher page', pg, 'failed:', e && e.message);
      return { ok: false, reason: 'error', message: e && e.message };
    } finally {
      if (unsub) { try { unsub(); } catch (_) {} }
      // deleteFetcher also aborts the in-flight request's controller, so this
      // doubles as the timeout's cleanup.
      try { dr.deleteFetcher && dr.deleteFetcher(key); } catch (_) {}
    }
    if (captured === undefined) {
      // RR follows a loader redirect with a REAL navigation, so an expired
      // session shows up here as "no data, and the page moved".
      if (location.href !== hrefBefore) return { ok: false, reason: 'redirected' };
      return { ok: false, reason: timedOut ? 'timeout' : 'nodata' };
    }
    const pu = captured && captured.purchases;
    if (!pu || !Array.isArray(pu.items)) return { ok: false, reason: 'shape' };
    return { ok: true, items: pu.items, total: siteTotal(pu.total, pu.items.length) };
  }

  // LAST-RESORT pagination: drive the site's OWN router to ?page=N and read the
  // refreshed loaderData. Only usable on the purchases page itself — navigate()
  // would SPA-redirect any other page — and it visibly flips the page you're
  // reading, so it runs only when the fetcher AND ?_data= transports are both gone.
  // Returns null when the router isn't available (old build) so callers fall back.
  let routerPagingActive = false; // suppresses the URL-watcher while WE navigate
  // A router-driven walk owns the visible page, so the moment YOU touch it — click
  // a pagination link, hit Back — we bail out and leave the page where you put it.
  // A partial read is honest (and flagged); fighting you for the router is not.
  let walkAborted = false;
  let walkExpectedHref = '';   // the URL our last navigate() asked for
  let walkGuards = null;

  function installWalkGuards() {
    const abort = (why) => {
      if (walkAborted) return;
      walkAborted = true;
      warn('page walk aborted —', why);
    };
    // isTrusted filters out the collector's synthetic clicks: an automated sync
    // should still complete its walk.
    const onClick = (e) => { if (e.isTrusted && e.target !== shadowHost) abort('you clicked the page'); };
    const onPop = (e) => { if (e.isTrusted !== false) abort('history navigation'); };
    document.addEventListener('pointerdown', onClick, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop);
    walkGuards = () => {
      document.removeEventListener('pointerdown', onClick, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPop);
      walkGuards = null;
    };
    return abort;
  }
  function removeWalkGuards() { if (walkGuards) walkGuards(); }

  // Also catches a navigation that reached the router without a trusted event of
  // ours (the URL moved somewhere we didn't ask for). Called from handleUrlChange.
  function noteForeignNav() {
    if (!routerPagingActive || walkAborted) return;
    if (walkExpectedHref && location.href !== walkExpectedHref) {
      walkAborted = true;
      warn('page walk aborted — page moved to', location.href);
    }
  }

  async function routerNavPage(pg) {
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.navigate !== 'function' || !onPurchasesPage() || walkAborted) return null;
    const target = PAGE_PATH + '?page=' + pg;
    walkExpectedHref = new URL(target, location.origin).href;
    try { await dr.navigate(target, { replace: true }); } catch (_) { return null; }
    for (let i = 0; i < 24 && dr.state.navigation.state !== 'idle' && !walkAborted; i++) await sleep(250);
    if (walkAborted) return null;
    const p = currentRouteData()?.purchases;
    return p && Array.isArray(p.items) ? { items: p.items, total: siteTotal(p.total, p.items.length) } : null;
  }
  // Put the page back where the walk found it — the ?page= you were reading, not
  // page 1. `search` is the location.search captured before the first hop.
  async function routerNavReset(search) {
    const dr = window.__reactRouterDataRouter;
    if (!dr || typeof dr.navigate !== 'function' || !onPurchasesPage()) return;
    const target = PAGE_PATH + (search || '');
    walkExpectedHref = new URL(target, location.origin).href;
    try { await dr.navigate(target, { replace: true }); } catch (_) {}
  }

  // Walk pages, dedupe by id. Stops early if a page adds nothing new (so a
  // page-param that's silently ignored degrades to "page 1 only" instead of looping).
  // With { quick: true } it also stops after page 1 when the site's total AND
  // page-1 head both match the last complete walk — see canQuickSkip.
  async function fetchAllPurchases(opts) {
    const quick = !!(opts && opts.quick);
    const byId = new Map();
    routerPagingActive = true;
    walkAborted = false;
    walkExpectedHref = '';
    const startSearch = onPurchasesPage() ? location.search : '';  // the page YOU were on
    try {
      // Transport ladder, cheapest and least intrusive first:
      //   'fetcher'   — router fetcher, no navigation, any page (RR7)
      //   'dataparam' — ?_data= JSON (pre-RR7 builds)
      //   'router'    — visible ?page=N walk (last resort; hijacks the page)
      let first = null, transport = null;

      const f1 = await fetcherLoadPage(1);
      if (f1.ok) { first = f1; transport = 'fetcher'; }

      if (!first) {
        try {
          first = await fetchPage(1);
          transport = 'dataparam';
        } catch (e) {
          // An expired session (the loader redirected us) is never worth chasing
          // with more navigation — that just moves the page again for nothing.
          if (f1.reason === 'redirected') {
            throw new Error('session redirect during fetch; ?_data= also failed (' + e.message + ')');
          }
          // Otherwise the visible walk is still allowed, but its cost decides how
          // far we'll go: paging in place on the page you're already reading is
          // recoverable (and abortable). NAVIGATING you here from somewhere else
          // is not something a transient timeout should earn — that escalation
          // stays reserved for a build with no fetcher API at all.
          const transientFetcherFailure = !!f1.reason && f1.reason !== 'unavailable';
          // Every path out of here paginates by navigating, so arm the abort
          // guards now. The silent transports above never reach this block and
          // must not be interruptible by a stray click.
          installWalkGuards();
          // If the tab is already sitting on
          // ?page=N (N>1), the in-page loader data is NOT page 1 — walk to page 1
          // explicitly, else that one page would masquerade as the whole list.
          const onPageParam = Number(new URLSearchParams(location.search).get('page') || '1');
          const rd = onPageParam === 1 ? currentRouteData() : null; // SSR'd page-1 data, if we're on the page
          if (rd?.purchases?.items?.length) {
            first = { items: rd.purchases.items, total: siteTotal(rd.purchases.total, rd.purchases.items.length) };
            transport = 'router';
            warn('page-1 fetch failed (' + e.message + '); using in-page loader data + router paging');
          } else if (transientFetcherFailure && !onPurchasesPage()) {
            // Only the escalation that would NAVIGATE you here from another route
            // is off-limits after a transient failure. Paging in place — below —
            // is still fair game: you are already on this page, and the guards let
            // you take it back at any point.
            throw new Error('fetcher ' + f1.reason + '; ?_data= also failed (' + e.message + ')');
          } else {
            // Either we're on the purchases page (walk in place — this also covers
            // sitting on ?page=N, or a genuinely empty page-1) or no silent
            // transport exists at all, in which case jump here via the SPA router
            // (mirrors the RRL's "rescan jumps to the redeem page" behavior) and
            // walk pages in place. We stay on the page afterward.
            const dr = window.__reactRouterDataRouter;
            if (!onPurchasesPage() && dr && typeof dr.navigate === 'function') {
              try { await dr.navigate(PAGE_PATH); } catch (_) {}
              for (let i = 0; i < 24 && dr.state.navigation.state !== 'idle'; i++) await sleep(250);
              _wasOnPurchases = onPurchasesPage(); // keep the URL-watcher's transition tracker honest
            }
            first = await routerNavPage(1);
            if (first) transport = 'router';
            else throw e;
          }
        }
      }
      const viaRouter = transport === 'router';
      log('paging via', transport);

      const total = first.total;
      const headFp = headFingerprint(first.items);
      for (const it of first.items) if (it && it.id) byId.set(it.id, it);

      // Nothing moved since the last complete walk — one request, done.
      if (quick && canQuickSkip(total, headFp)) {
        log('quick check: unchanged (total', total + ', head matches) — skipping', Math.ceil(total / PAGE_SIZE) - 1, 'more pages');
        if (viaRouter && !walkAborted) await routerNavReset(startSearch);
        // walkAborted, not false: the reset above can be interrupted, and the
        // caller may re-enter for a full walk — which would otherwise clear the
        // flag and page the router right back over the top of you.
        return { items: [...byId.values()], total, headFp, aborted: walkAborted, unchanged: true, complete: true };
      }

      // Past the quick-skip gate: this scan is a full walk now, whatever started
      // it, so a forced scan arriving mid-flight can just wait for THIS one
      // instead of re-walking the whole list behind it.
      inFlightWasQuick = false;

      const pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(total / PAGE_SIZE)));
      // Walked to the end of the list on our own terms — as opposed to breaking
      // out on a failed page, an abort, or the MAX_PAGES cap. Only a walk that
      // ends `drained` may claim it read everything.
      let drained = (pages === 1);   // a one-page list is already drained by page 1
      let lastCount = first.items.length;
      let pg = 2;
      for (; pg <= pages && !walkAborted; pg++) {
        let r;
        try {
          const res = transport === 'fetcher' ? await fetcherLoadPage(pg)
            : transport === 'dataparam' ? await fetchPage(pg)
            : await routerNavPage(pg);
          r = (transport === 'fetcher') ? (res.ok ? res : null) : res;
          if (transport === 'fetcher' && !res.ok) warn('page', pg, 'failed:', res.reason);
        }
        catch (e) { warn('page', pg, 'failed:', e.message); break; }
        if (!r) { if (!walkAborted) warn('page', pg, 'unavailable — stopping walk'); break; }
        let added = 0;
        for (const it of r.items) if (it && it.id && !byId.has(it.id)) { byId.set(it.id, it); added++; }
        lastCount = r.items.length;
        // Only a SHORT page proves we reached the end. A full page that repeats
        // what we already have means the page param was ignored — we have no idea
        // what's past it, so stop walking but don't call the list drained.
        if (r.items.length < PAGE_SIZE) { drained = true; break; }
        if (added === 0) { warn('page', pg, 'repeated known ids — page param ignored?'); break; }
        if (pg === pages) drained = true;   // reached the end the total predicted
      }
      if (walkAborted) drained = false;

      // The site's `total` decided where to stop, so don't let it be the only
      // witness that we stopped in the right place: if the last page we read was
      // FULL, the list may run past what total claimed. One extra probe settles
      // it — and normally costs nothing, since the last page is usually short.
      if (drained && !walkAborted && lastCount >= PAGE_SIZE) {
        if (pages >= MAX_PAGES) {
          // Out of walk budget on a full page: there is no way to prove this is
          // the end, so don't claim it is.
          warn('hit the', MAX_PAGES, 'page cap on a full page — not claiming a complete read');
          drained = false;
        } else try {
          const res = transport === 'fetcher' ? await fetcherLoadPage(pages + 1)
            : transport === 'dataparam' ? await fetchPage(pages + 1)
            : await routerNavPage(pages + 1);
          const extra = (transport === 'fetcher') ? (res.ok ? res : null) : res;
          if (!extra) {
            // The probe is the only evidence the list ends where total says. No
            // probe, no proof.
            warn('end-of-list probe unavailable — not claiming a complete read');
            drained = false;
          } else if (extra.items.length === 0) {
            // The one answer that actually proves the list ends here.
          } else {
            let added = 0;
            for (const it of extra.items) if (it && it.id && !byId.has(it.id)) { byId.set(it.id, it); added++; }
            // Anything else is unproven: new ids mean total under-reported the
            // list, and ids we already have mean the page param was ignored and
            // the probe told us nothing. Either way we don't know where the end
            // is, so don't claim to.
            warn('end-of-list probe returned', extra.items.length, 'items (' + added,
              'new) instead of an empty page — not claiming a complete read');
            drained = false;
          }
        } catch (e) { warn('end-of-list probe failed:', e.message); drained = false; }
      }

      // Only snap the URL back if we finished on our own terms. Once you've taken
      // over the page, a "reset" would be one more nav yanking you off it.
      if (viaRouter && !walkAborted) await routerNavReset(startSearch);
      const items = [...byId.values()];
      return {
        items, total, headFp, aborted: walkAborted, unchanged: false,
        // Exact, not `>=`: a set that disagrees with the site's own count in
        // EITHER direction is not a verified-complete read.
        complete: drained && !walkAborted && items.length === total,
      };
    } finally {
      removeWalkGuards();
      routerPagingActive = false;
      walkExpectedHref = '';
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // RECONCILE — merge scraped fields, NEVER touch the user{} zone.
  // ────────────────────────────────────────────────────────────────────────
  // Returns false when nothing could be persisted (empty scrape or a failed
  // localStorage write) so doScan can record an honest scan status.
  // `baseline` ({ total, headFp }) is passed only by a walk that verified it read
  // the complete list; it is written inside this function's single save.
  function reconcile(rawItems, baseline) {
    const items = rawItems || [];
    const now = Date.now();

    // A walk that could NOT verify it read everything must also retire the old
    // baseline. Leaving it in place lets the next landing scan quick-skip against
    // a total this walk just found reason to doubt, and publish 'ok' over it.
    const applyBaseline = () => {
      if (baseline) {
        state.meta.lastFullScanAt = now;
        state.meta.lastSiteTotal = baseline.total;
        state.meta.lastHeadFp = baseline.headFp || '';
      } else {
        state.meta.lastFullScanAt = 0;
        state.meta.lastSiteTotal = -1;
        state.meta.lastHeadFp = '';
      }
    };

    // An empty scrape is normally a failure signature, and merging it would be
    // the one way to lose data — so refuse. But an empty list a walk VERIFIED
    // (baseline present: it read to a proven end) is just an account with no
    // gift cards yet, and refusing that forever would report an error on a
    // perfectly healthy profile. Retained cards are kept either way.
    if (items.length === 0 && !baseline) {
      warn('Reconcile with empty list — skipping (won\'t wipe).');
      // Retire the baseline anyway, and persist that: bailing out with it intact
      // would let the very next landing scan quick-skip to 'ok'.
      applyBaseline();
      saveState(state);
      return false;
    }

    const fp = fingerprint(items);

    // Unchanged catalog: just refresh timestamps. The fingerprint covers every
    // mutable scraped field, so an identical one means there is nothing to merge.
    // User edits are independent and already persisted.
    if (fp === state.meta.lastFingerprint && state.meta.scanCount > 0) {
      state.meta.lastScanAt = now;
      applyBaseline();
      const ok = saveState(state);
      paintScanLabel();
      if (panel?.classList.contains('open')) render();
      log('Scan: purchases unchanged');
      return ok;
    }

    let added = 0;
    for (const raw of items) {
      const scr = mapRawCard(raw);
      if (!scr) continue;
      const ex = state.cards[scr.id];
      if (!ex) {
        state.cards[scr.id] = { ...scr, firstSeen: now, lastSeen: now, user: freshUser(scr.faceValue, now) };
        added++;
      } else {
        // Refresh scraped fields only; the user{} zone is untouched.
        ex.brand = scr.brand;
        ex.domain = scr.domain;
        ex.faceValue = scr.faceValue;
        ex.currency = scr.currency;
        ex.purchasedAt = scr.purchasedAt;
        ex.orderId = scr.orderId;
        ex.statusSrc = scr.statusSrc;
        if (scr.image) ex.image = scr.image;
        ex.lastSeen = now;
        if (!ex.user) ex.user = freshUser(scr.faceValue, now);
      }
    }
    // Cards already in state but absent from this scan are KEPT, never deleted —
    // your balances/notes are precious and a used-up card may drop off the page.

    state.meta.lastScanAt = now;
    state.meta.scanCount += 1;
    state.meta.total = Object.keys(state.cards).length;
    state.meta.lastFingerprint = fp;
    // The quick-check baseline rides THIS save. Written separately it could fail
    // on its own (quota) after the status key already claimed 'ok', leaving the
    // next landing scan trusting a baseline that never persisted.
    applyBaseline();
    const ok = saveState(state);
    log(`Scan #${state.meta.scanCount}: ${items.length} purchases (new:${added}, total:${state.meta.total})`);
    if (panel) render();
    return ok;
  }

  // ────────────────────────────────────────────────────────────────────────
  // SCAN
  // ────────────────────────────────────────────────────────────────────────
  let scanInFlight = false;
  let inFlightScan = null;   // promise for the scan currently running
  let inFlightWasQuick = false;
  let forceQueued = 0;       // forced scans waiting for a quick scan to get out of the way
  let scanGeneration = 0;    // invalidates a finished scan's delayed spinner-clear
  let stampedGeneration = -1; // one done-signal per scan, however many callers waited
  let lastScanAborted = false; // did the scan that just finished get interrupted?
  // One stamp per scan generation: several forced callers can wake from the same
  // scan, and the collector treats each stamp as a completed sync.
  function stampScanOnce(generation) {
    if (stampedGeneration === generation) return;
    stampedGeneration = generation;
    stampScanSignal();
  }
  // auto:true = triggered by landing on the page (throttled). The Refresh button
  // and forceRescan() call doScan() with no options and always run.
  async function doScan(opts) {
    const auto = !!(opts && opts.auto);
    if (scanInFlight) {
      // A forced scan must not be swallowed by a landing scan that happens to be
      // running: the collector waits on the done-signal and would otherwise
      // accept a cheap quick check as if it were the full sync it asked for.
      if (auto || !inFlightWasQuick) return inFlightScan;
      // Hold the done-signal until the full walk we're about to run has finished.
      // Without this the quick scan stamps first and the collector — which polls
      // the stamp, not our promise — advances on the cheap check's result.
      const waitedGeneration = scanGeneration;
      forceQueued++;
      try { await inFlightScan; } catch (_) {} finally { forceQueued--; }
      // A newer scan started while we waited (another forced caller got here
      // first). It owns the done-signal — stamping now would fire mid-walk.
      if (scanGeneration !== waitedGeneration) return inFlightScan;
      // The scan we waited on converted to a full walk — that IS what we wanted,
      // and it deferred its stamp on our behalf, so fire it now (once, however
      // many of us woke up).
      if (!inFlightWasQuick) { stampScanOnce(waitedGeneration); return inFlightScan; }
      // It was interrupted. Re-entering would start a fresh walk with the abort
      // flag cleared and take the page back off you.
      if (lastScanAborted) { stampScanOnce(waitedGeneration); return inFlightScan; }
      if (scanInFlight) return inFlightScan;   // something else grabbed the slot
    }
    // Re-read persisted state first: another tab may have recorded a spend or
    // note since this tab loaded, and reconcile writes the WHOLE object back —
    // without this refresh a stale tab's scan would erase those edits. It also
    // makes the throttle below honor a sibling tab's recent scan.
    state = loadState();
    if (auto && state.meta.scanCount > 0 && state.meta.lastScanAt
        && Date.now() - state.meta.lastScanAt < AUTO_SCAN_MIN_INTERVAL_MS) {
      const mins = Math.round((Date.now() - state.meta.lastScanAt) / 60000);
      log(`Auto-scan skipped — last sync ${mins}m ago. Hit Refresh to sync now.`);
      paintScanLabel();
      return;
    }
    scanInFlight = true;
    inFlightWasQuick = auto;
    setScanning(true);
    const start = Date.now();
    const myGeneration = ++scanGeneration;
    lastScanAborted = false;
    inFlightScan = (async () => {
    try {
      let res = await fetchAllPurchases({ quick: auto });
      lastScanAborted = !!res.aborted;

      // Quick check said nothing moved. The stored card set is already the
      // complete one from the last full walk, so DON'T reconcile — feeding it
      // this 10-item page would overwrite lastFingerprint with a partial
      // signature. Just record that we looked, re-reading first so a spend a
      // sibling tab logged during the check isn't rolled back by this write.
      if (res.unchanged) {
        state = loadState();
        // The skip was decided against the state we held BEFORE the request. If
        // storage moved underneath us in the meantime — another tab rescanned,
        // reset, or restored a backup — that decision is void and we owe the
        // full walk.
        if (res.aborted) {
          // You took the page back mid-check. Don't re-enter — that would start a
          // fresh walk with the abort flag cleared and fight you for it.
          try {
            localStorage.setItem(SCAN_STATUS_KEY, 'error: partial — check interrupted');
          } catch (_) {}
          paintScanLabel();
          return;
        }
        if (!canQuickSkip(res.total, res.headFp)) {
          log('quick check invalidated by a concurrent write — walking every page');
          res = await fetchAllPurchases({ quick: false });
          lastScanAborted = !!res.aborted;
        } else {
          state.meta.lastScanAt = Date.now();
          const ok = saveState(state);
          try {
            localStorage.setItem(SCAN_STATUS_KEY,
              ok ? 'ok' : 'error: nothing persisted (storage write failed)');
          } catch (_) {}
          paintScanLabel();
          if (panel?.classList.contains('open')) render();
          return;
        }
      }

      const { items, total, headFp, aborted, complete } = res;
      // Narrow the window in which a sibling tab's edit could be rolled back by
      // this whole-object write: re-read right before the merge, not just before
      // the network walk.
      state = loadState();
      // Only a walk that verifiably read EVERY page may become the quick-check
      // baseline; anything less and the next landing scan must walk again rather
      // than trust a total it never fully verified. The baseline is handed to
      // reconcile so it lands in the SAME localStorage write as the cards.
      const saved = reconcile(items, complete ? { total, headFp } : null);
      // Honest health note for the collector: only 'ok' when we read the full
      // list AND actually persisted it. An unverified end-of-list, a short read
      // (failed later pages, or a walk you interrupted) or a failed localStorage
      // write means the store must treat this as partial.
      const status = saved === false ? 'error: nothing persisted (empty scan or storage write failed)'
        : aborted ? `error: partial — walk interrupted, read ${items.length} of ${total} purchases`
        : !complete ? `error: partial — read ${items.length} of ${total} purchases`
        : 'ok';
      try { localStorage.setItem(SCAN_STATUS_KEY, status); } catch (_) {}
    } catch (e) {
      warn('scan failed:', e.message, '— open', PAGE_PATH, 'and retry if this persists');
      // Stamp still fires below (collector liveness), but record the failure so
      // the collector can flag this snapshot partial instead of trusting frozen
      // data — the silent-staleness hole the Remix→RR7 migration exposed.
      try { localStorage.setItem(SCAN_STATUS_KEY, 'error: ' + (e && e.message || 'scan failed')); } catch (_) {}
      // Retire the quick-check baseline too: a failed scan is exactly when the
      // next landing scan must NOT be allowed to skip straight to 'ok'.
      try {
        state = loadState();
        state.meta.lastFullScanAt = 0;
        state.meta.lastSiteTotal = -1;
        state.meta.lastHeadFp = '';
        saveState(state);
      } catch (_) {}
    } finally {
      // Stamp the collector's done-signal on EVERY scan attempt — success,
      // unchanged, empty, or thrown — so a zero-card or errored profile never
      // makes the collector wait out its full 30s timeout (matches the sibling
      // apps, which stamp on every exit path). Clear scanInFlight synchronously
      // (not in the delayed timeout) so a forceRescan right after can't be
      // swallowed while the signal has already fired.
      // ...unless a forced scan is queued behind this one. Stamping now would let
      // the collector read THIS result and move on while the full walk it asked
      // for hasn't started; the queued scan stamps when it's done.
      if (forceQueued === 0) stampScanOnce(myGeneration);
      scanInFlight = false;
      const hold = Math.max(0, 500 - (Date.now() - start)); // keep the spinner visible ≥0.5s
      setTimeout(() => {
        if (myGeneration !== scanGeneration) return;  // a newer scan owns the spinner now
        setScanning(false);
        paintScanLabel();
      }, hold);
    }
    })();
    return inFlightScan;
  }
  const doAutoScanDebounced = debounce(() => doScan({ auto: true }), 400);

  // ────────────────────────────────────────────────────────────────────────
  // USER ACTIONS (mutate the user{} zone, persist, re-render)
  // ────────────────────────────────────────────────────────────────────────
  function withCard(id, fn) {
    const c = state.cards[id];
    if (!c) return;
    if (!c.user) c.user = freshUser(c.faceValue, Date.now());
    fn(c);
    c.user.updatedAt = Date.now();
    saveState(state);
  }

  function setRemaining(id, value) {
    withCard(id, (c) => {
      const face = Number(c.faceValue) || 0;
      c.user.remaining = Math.min(face, Math.max(0, round2(value)));
    });
    render();
  }
  // Mark used = spend whatever's left, logged as a dated ledger entry (so the spend
  // log shows WHEN it was used) and reversible — deleting that entry restores it.
  function markUsed(id)   { withCard(id, (c) => { const rem = round2(Number(c.user.remaining) || 0); if (rem > 0) { c.user.spends.unshift({ ts: Date.now(), amount: rem, desc: 'Marked used' }); c.user.remaining = 0; } }); render(); }
  function resetFull(id)  { withCard(id, (c) => { c.user.remaining = round2(c.faceValue); }); render(); }
  function toggleArchive(id) { withCard(id, (c) => { c.user.archived = !c.user.archived; }); render(); }

  function logSpend(id, amount, desc) {
    const amt = round2(amount);
    if (!(amt > 0)) return;
    const label = String(desc || '').trim().slice(0, 60); // optional "what for"
    withCard(id, (c) => {
      // A card can't spend more than its balance — record the amount ACTUALLY
      // drawn from this card (capped at remaining). This keeps the ledger exactly
      // reversible: removeSpend credits back the same figure, so remaining never
      // drifts from face − Σ(ledger).
      const applied = Math.min(amt, Number(c.user.remaining) || 0);
      if (!(applied > 0)) return; // already empty — nothing to log
      c.user.remaining = round2(c.user.remaining - applied);
      const entry = { ts: Date.now(), amount: applied };
      if (label) entry.desc = label;
      c.user.spends.unshift(entry);
    });
    render();
  }
  function removeSpend(id, idx) {
    withCard(id, (c) => {
      const s = c.user.spends[idx];
      if (!s) return;
      c.user.spends.splice(idx, 1);
      // Undo the deduction so remaining stays consistent (capped at face).
      c.user.remaining = Math.min(Number(c.faceValue) || 0, round2(c.user.remaining + (Number(s.amount) || 0)));
    });
    render();
  }
  function setNote(id, note) {
    withCard(id, (c) => { c.user.note = String(note || ''); });
    // No re-render: don't yank focus from the textarea mid-type.
  }

  // ────────────────────────────────────────────────────────────────────────
  // BACKUP — export/import the whole wallet as JSON (balances + notes + ledger).
  // ────────────────────────────────────────────────────────────────────────
  function exportBackup() {
    const payload = { _app: 'cos-gift-card-wallet', _version: 1, _exported: new Date().toISOString(), data: state };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cos-gift-card-wallet-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast({ title: 'Exported', message: `${Object.keys(state.cards).length} cards saved to file` });
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const incoming = parsed && parsed.data ? parsed.data : parsed;
        if (!incoming || typeof incoming.cards !== 'object') throw new Error('not a wallet backup');
        // Merge: incoming user-edits win; scraped fields refresh on next scan.
        // Every card goes through the sanitizeCard allowlist so an edited or
        // legacy backup can't smuggle secret fields into state.
        let merged = 0;
        const now = Date.now();
        for (const [id, c] of Object.entries(incoming.cards)) {
          if (!c) continue;
          const mergedCard = sanitizeCard(id, { ...(state.cards[id] || {}), ...c }, now);
          if (!mergedCard.user.updatedAt) mergedCard.user.updatedAt = now;
          state.cards[id] = mergedCard;
          merged++;
        }
        state.meta.total = Object.keys(state.cards).length;
        saveState(state);
        render();
        showToast({ title: 'Imported', message: `${merged} cards merged` });
      } catch (e) {
        showToast({ title: 'Import failed', message: e.message });
      }
    };
    reader.readAsText(file);
  }

  // ════════════════════════════════════════════════════════════════════════
  //  UI
  // ════════════════════════════════════════════════════════════════════════
  let shadowHost, shadow, rootEl, fab, panel;
  let searchQuery = '';
  let scanning = false;
  const expandedIds = new Set();    // which card rows are expanded (survives re-render)
  let menuOpen = false;

  const region = (name) => panel?.querySelector(`[data-region="${name}"]`);

  function paintScanLabel() {
    const lastEl = region('lastscan');
    if (!lastEl) return;
    if (scanning) { lastEl.className = 'last-scan scanning'; lastEl.textContent = 'Scanning…'; return; }
    const ts = state.meta.lastScanAt;
    lastEl.className = 'last-scan';
    lastEl.textContent = ts ? `Read ${fmtAgo(ts)}` : 'Not read yet';
  }
  function setScanning(on) {
    scanning = on;
    fab?.classList.toggle('scanning', on);
    panel?.querySelector('[data-action="refresh"]')?.classList.toggle('spinning', on);
    paintScanLabel();
  }
  const fmtAgo = (ts) => {
    if (!ts) return 'never';
    const d = Date.now() - ts;
    if (d < 60000) return 'just now';
    if (d < 3600000) return Math.floor(d / 60000) + 'm ago';
    if (d < 86400000) return Math.floor(d / 3600000) + 'h ago';
    if (d < 7 * 86400000) return Math.floor(d / 86400000) + 'd ago';
    return new Date(ts).toLocaleDateString();
  };

  const CSS = /* css */ `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }

    /* ──────────────── SHARED DESIGN TOKENS ────────────────
       Same Plus Jakarta Sans + warm neutrals as the Sorter (teal), Tracker
       (amber) and Redemption List (indigo). This app — Gift Card Wallet — is
       FUCHSIA. Only the accent identity differs between the four apps.
    */
    .theme-light {
      --bg-grad-1: #FAF6F0; --bg-grad-2: #F4EFE6;
      --surface: #FFFFFF; --surface-2: #F6F1E8; --surface-3: #EBE5D9; --surface-hover: #E7E0D2;
      --border: #E2DBCB; --border-strong: #C7BFAD;
      --text: #26231D; --text-2: #555049; --text-3: #847E72; --text-muted: #A7A096;
      /* accent (per-app identity: FUCHSIA) */
      --accent: #C026D3; --accent-hover: #A21CAF;
      --accent-soft: rgba(192, 38, 211, 0.10); --accent-ring: rgba(192, 38, 211, 0.28);
      --grad-accent: linear-gradient(135deg, #E879F9 0%, #C026D3 100%);
      --header-text: #FFFFFF;
      /* semantic (shared) */
      --success: #059669; --success-soft: rgba(5, 150, 105, 0.12);
      --warning: #D97706; --warning-soft: rgba(217, 119, 6, 0.14);
      --used: #847E72; --used-soft: rgba(132, 126, 114, 0.12);
      --shadow-xs: 0 1px 2px rgba(38,35,29,0.06); --shadow-sm: 0 2px 6px rgba(38,35,29,0.07);
      --shadow-md: 0 8px 24px rgba(38,35,29,0.10); --shadow-lg: 0 24px 60px rgba(38,35,29,0.18);
    }
    .theme-dark {
      --bg-grad-1: #1A1917; --bg-grad-2: #211F1B;
      --surface: #262420; --surface-2: #2F2C27; --surface-3: #393530; --surface-hover: #443F38;
      --border: #332F29; --border-strong: #4C463D;
      --text: #F1ECE4; --text-2: #D2CCC0; --text-3: #9E978B; --text-muted: #6F695E;
      /* accent (per-app identity: FUCHSIA) */
      --accent: #E879F9; --accent-hover: #F0ABFC;
      --accent-soft: rgba(232, 121, 249, 0.18); --accent-ring: rgba(232, 121, 249, 0.40);
      --grad-accent: linear-gradient(135deg, #E879F9 0%, #C026D3 100%);
      --header-text: #FFFFFF;
      /* semantic (shared) */
      --success: #34D399; --success-soft: rgba(52, 211, 153, 0.16);
      --warning: #FBBF24; --warning-soft: rgba(251, 191, 36, 0.18);
      --used: #9E978B; --used-soft: rgba(158, 151, 139, 0.14);
      --shadow-xs: 0 1px 2px rgba(0,0,0,0.4); --shadow-sm: 0 2px 8px rgba(0,0,0,0.5);
      --shadow-md: 0 10px 28px rgba(0,0,0,0.55); --shadow-lg: 0 28px 70px rgba(0,0,0,0.75);
    }

    .root {
      font-family: "Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--text); font-size: 14px; line-height: 1.4; -webkit-font-smoothing: antialiased;
    }

    /* ──────────────── FAB ──────────────── */
    .fab {
      position: fixed; bottom: 24px; left: 24px; width: 52px; height: 52px; border-radius: 16px;
      background: var(--grad-accent); color: white; border: none; cursor: pointer;
      box-shadow: 0 4px 20px rgba(192,38,211,0.45), 0 0 0 1px rgba(255,255,255,0.10) inset;
      display: flex; align-items: center; justify-content: center; z-index: 2147483647;
      transition: transform 180ms cubic-bezier(0.34,1.56,0.64,1), box-shadow 180ms ease, left 320ms cubic-bezier(0.16,1,0.3,1);
    }
    .fab:hover { transform: translateY(-3px); box-shadow: 0 8px 28px rgba(192,38,211,0.55), 0 0 0 1px rgba(255,255,255,0.12) inset; }
    .fab:active { transform: translateY(-1px); }
    .fab.scanning { animation: cos-gcw-pulse 1s ease-in-out infinite; }
    @keyframes cos-gcw-pulse {
      0%,100% { box-shadow: 0 4px 20px rgba(192,38,211,0.45), 0 0 0 1px rgba(255,255,255,0.10) inset; }
      50%     { box-shadow: 0 6px 30px rgba(232,121,249,0.85), 0 0 0 3px var(--accent-ring) inset; }
    }
    .fab svg { width: 22px; height: 22px; }
    .fab .badge {
      position: absolute; top: -6px; right: -6px; min-width: 20px; height: 20px; padding: 0 6px;
      border-radius: 10px; background: var(--accent); color: white; font-size: 10px; font-weight: 700;
      display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 2px var(--bg-grad-1);
    }
    .fab .badge:empty { display: none; }

    /* ──────────────── PANEL ──────────────── */
    .panel {
      position: fixed; top: 0; right: 0; width: min(480px, 100vw); height: 100vh;
      background: linear-gradient(180deg, var(--bg-grad-1), var(--bg-grad-2));
      border-left: 1px solid var(--border); z-index: 2147483647;
      transform: translateX(100%); transition: transform 320ms cubic-bezier(0.16,1,0.3,1), box-shadow 320ms;
      display: flex; flex-direction: column;
    }
    .panel.open { transform: translateX(0); box-shadow: var(--shadow-lg); } /* only while open: closed, it lies right beside the page */

    .panel-header { padding: 14px 16px 12px; background: var(--grad-accent); position: relative; flex-shrink: 0; color: var(--header-text); }
    .panel-title-row { display: flex; align-items: center; gap: 6px; }
    .panel-title { font-size: 15px; font-weight: 700; letter-spacing: 0.01em; margin: 0; flex: 1; display: flex; align-items: baseline; gap: 8px; color: var(--header-text); }
    .panel-title .accent { color: rgba(255,255,255,0.78); font-weight: 800; }
    .panel-title .count { font-size: 11px; font-weight: 600; color: rgba(255,255,255,0.72); }

    .icon-btn {
      width: 28px; height: 28px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14);
      background: rgba(255,255,255,0.14); color: var(--header-text); cursor: pointer;
      display: flex; align-items: center; justify-content: center; padding: 0;
      transition: background 140ms, border-color 140ms, transform 140ms;
    }
    .icon-btn:hover { background: rgba(255,255,255,0.28); border-color: rgba(255,255,255,0.22); }
    .icon-btn:active { transform: scale(0.94); }
    .icon-btn svg { width: 14px; height: 14px; }
    .icon-btn.spinning svg { animation: cos-gcw-spin 0.8s linear infinite; }
    @keyframes cos-gcw-spin { to { transform: rotate(360deg); } }

    /* ──────────────── BACKUP MENU ──────────────── */
    .menu-wrap { position: relative; }
    .menu {
      position: absolute; top: 34px; right: 0; min-width: 168px; background: var(--surface);
      border: 1px solid var(--border); border-radius: 10px; box-shadow: var(--shadow-lg);
      padding: 5px; z-index: 30; display: none; flex-direction: column; gap: 1px;
    }
    .menu.open { display: flex; animation: fadeUp 140ms ease both; }
    .menu button {
      display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px 10px; border: none;
      background: transparent; color: var(--text); font-size: 12.5px; font-weight: 600; font-family: inherit;
      cursor: pointer; border-radius: 7px; text-align: left;
    }
    .menu button:hover { background: var(--surface-2); }
    .menu button.danger { color: #e5484d; }
    .menu button svg { width: 14px; height: 14px; flex-shrink: 0; color: var(--text-3); }
    .menu button.danger svg { color: #e5484d; }
    .menu .sep { height: 1px; background: var(--border); margin: 3px 2px; }

    /* ──────────────── TOOLBAR ──────────────── */
    .panel-toolbar { padding: 12px 16px 10px; background: var(--surface); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; flex-shrink: 0; }
    .search { position: relative; }
    .search input {
      width: 100%; padding: 9px 32px 9px 34px; border-radius: 10px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text); font-size: 13px; font-weight: 500; outline: none;
      transition: border-color 140ms, box-shadow 140ms, background 140ms; font-family: inherit;
    }
    .search input::placeholder { color: var(--text-muted); font-weight: 400; }
    .search input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); background: var(--surface); }
    .search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); width: 14px; height: 14px; color: var(--text-3); pointer-events: none; }
    .search-clear { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: none; border-radius: 7px; background: transparent; color: var(--text-muted); cursor: pointer; font-size: 16px; line-height: 1; transition: background 140ms, color 140ms; }
    .search input:not(:placeholder-shown) ~ .search-clear { display: flex; } /* reveal once the field has text */
    .search-clear:hover { background: var(--surface-2); color: var(--text); }

    .filter-row { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; padding-bottom: 1px; }
    .filter-row::-webkit-scrollbar { display: none; }
    .filter-tab {
      padding: 4px 8px; border-radius: 7px; font-size: 11px; font-weight: 600; border: 1px solid var(--border);
      background: var(--surface); color: var(--text-2); cursor: pointer; white-space: nowrap;
      transition: all 150ms ease; display: flex; align-items: center; gap: 4px;
    }
    .filter-tab:hover { border-color: var(--border-strong); color: var(--text); }
    .filter-tab.active { background: var(--grad-accent); color: white; border-color: transparent; box-shadow: 0 4px 12px var(--accent-soft); }
    .filter-tab .count { font-size: 9.5px; font-weight: 700; padding: 1px 5px; border-radius: 9px; background: rgba(255,255,255,0.22); color: white; min-width: 16px; text-align: center; }
    .filter-tab:not(.active) .count { background: var(--surface-3); color: var(--text-3); }

    /* ──────────────── TOTALS BAR ──────────────── */
    .totals {
      flex-shrink: 0; padding: 11px 16px; background: var(--surface);
      border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 14px;
    }
    .totals .headline { display: flex; flex-direction: column; line-height: 1.1; }
    .totals .headline .big { font-size: 22px; font-weight: 800; color: var(--accent); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
    .totals .headline .lbl { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-3); margin-top: 2px; }
    .totals .breakdown { margin-left: auto; display: flex; flex-direction: column; gap: 3px; text-align: right; }
    .totals .breakdown .b-row { font-size: 11px; font-weight: 600; color: var(--text-2); font-variant-numeric: tabular-nums; }
    .totals .breakdown .b-row b { color: var(--text); font-weight: 800; }

    /* ──────────────── LIST ──────────────── */
    .list { flex: 1; overflow-y: auto; padding: 8px 10px 12px; display: block; scrollbar-color: var(--border-strong) transparent; scrollbar-width: thin; }
    .list::-webkit-scrollbar { width: 8px; }
    .list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 4px; }
    .list .card + .card { margin-top: 6px; }
    .list:not(.rendered-once) .card { animation: fadeUp 220ms ease both; }

    /* ──────────────── CARD ──────────────── */
    .card { position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; transition: border-color 150ms ease; }
    .card::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: transparent; transition: background 200ms ease; }
    .card.state-unused::before  { background: var(--success); }
    .card.state-partial::before { background: var(--warning); }
    .card.state-used::before    { background: var(--used); }
    .card.archived { opacity: 0.6; border-style: dashed; }
    .card:hover { border-color: var(--border-strong); }

    .card-main { display: flex; align-items: center; gap: 10px; padding: 8px 10px 8px 13px; cursor: pointer; min-width: 0; }
    .thumb {
      flex: 0 0 auto; width: 34px; height: 34px; border-radius: 8px; background: var(--surface-2);
      border: 1px solid var(--border); display: flex; align-items: center; justify-content: center;
      overflow: hidden; font-size: 13px; font-weight: 800; color: var(--text-3);
    }
    .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .id-col { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .id-col .brand { font-size: 13.5px; font-weight: 700; color: var(--text); letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .id-col .sub { font-size: 10.5px; font-weight: 600; color: var(--text-3); font-variant-numeric: tabular-nums; }

    .rem-col { flex: 0 0 auto; display: flex; align-items: center; gap: 3px; }
    .rem-col .cur { font-size: 12px; font-weight: 700; color: var(--text-3); }
    .rem-input {
      width: 64px; padding: 5px 6px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface-2);
      color: var(--text); font-size: 13px; font-weight: 700; text-align: right; outline: none; font-family: inherit;
      font-variant-numeric: tabular-nums; transition: border-color 140ms, box-shadow 140ms;
    }
    .rem-input { appearance: textfield; -moz-appearance: textfield; }
    .rem-input::-webkit-inner-spin-button { display: none; } /* they cover the end of $100.00 */
    .rem-input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); background: var(--surface); }

    .pill { flex: 0 0 auto; font-size: 9.5px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; padding: 3px 7px; border-radius: 20px; white-space: nowrap; }
    .pill.state-unused  { background: var(--success-soft); color: var(--success); }
    .pill.state-partial { background: var(--warning-soft); color: var(--warning); }
    .pill.state-used    { background: var(--used-soft); color: var(--used); }

    .chev { flex: 0 0 auto; width: 18px; height: 18px; color: var(--text-3); transition: transform 200ms ease; }
    .card.expanded .chev { transform: rotate(180deg); }

    /* ──────────────── CARD DETAIL (expanded) ──────────────── */
    .detail { display: none; padding: 0 12px 12px 13px; border-top: 1px solid var(--border); margin-top: -1px; }
    .card.expanded .detail { display: block; animation: fadeUp 180ms ease both; }
    .detail-actions { display: flex; gap: 6px; flex-wrap: wrap; padding: 11px 0 9px; }
    .act-btn {
      display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 8px;
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text-2); font-size: 11.5px;
      font-weight: 700; font-family: inherit; cursor: pointer; transition: all 140ms ease;
    }
    .act-btn:hover { border-color: var(--border-strong); color: var(--text); background: var(--surface-hover); }
    .act-btn svg { width: 12px; height: 12px; }
    .act-btn.primary { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
    .act-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .act-btn:disabled:hover { border-color: var(--border); color: var(--text-2); background: var(--surface-2); }
    /* Archive is a different kind of action than the balance ones — set it apart:
       pushed to the right and a slightly different shade (but keep the archived "primary" look). */
    .act-btn[data-act="archive"] { margin-left: auto; }
    .act-btn[data-act="archive"]:not(.primary) { background: var(--surface); border-color: var(--border-strong); }

    .detail-sec { margin-top: 8px; }
    .detail-sec .sec-lbl { font-size: 10px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-3); margin-bottom: 5px; }

    .spend-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 12px; font-variant-numeric: tabular-nums; }
    .spend-row .s-amt { font-weight: 800; color: var(--text); min-width: 56px; }
    .spend-row .s-for { flex: 1; min-width: 0; color: var(--text); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .spend-row .s-date { color: var(--text-3); font-size: 11px; flex: 0 0 auto; }
    .spend-row .s-del { width: 18px; height: 18px; border: none; background: transparent; color: var(--text-muted); cursor: pointer; border-radius: 5px; display: flex; align-items: center; justify-content: center; padding: 0; }
    .spend-row .s-del:hover { color: #e5484d; background: var(--surface-2); }
    .spend-row .s-del svg { width: 12px; height: 12px; }
    .spend-empty { font-size: 11.5px; color: var(--text-muted); font-style: italic; padding: 2px 0 4px; }

    .spend-add { display: flex; gap: 6px; margin-top: 6px; }
    .spend-add input {
      flex: 1; min-width: 0; padding: 6px 9px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text); font-size: 12.5px; font-weight: 600; outline: none; font-family: inherit;
    }
    .spend-add input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
    .spend-add input.s-amt-in { flex: 0 0 84px; }
    .spend-add button {
      flex: 0 0 auto; padding: 6px 12px; border-radius: 8px; border: none; background: var(--grad-accent);
      color: white; font-size: 12px; font-weight: 700; font-family: inherit; cursor: pointer;
    }
    .spend-add button:active { transform: scale(0.97); }
    .spend-add input:disabled, .spend-add button:disabled { opacity: 0.45; cursor: not-allowed; }

    .note-input {
      width: 100%; min-height: 38px; resize: vertical; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text); font-size: 12.5px; font-weight: 500; outline: none;
      font-family: inherit; line-height: 1.4;
    }
    .note-input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); background: var(--surface); }

    .meta-line { margin-top: 9px; font-size: 10.5px; color: var(--text-muted); font-weight: 600; display: flex; gap: 10px; flex-wrap: wrap; }

    /* ──────────────── EMPTY ──────────────── */
    .empty { padding: 50px 24px; text-align: center; color: var(--text-3); font-size: 13px; animation: fadeUp 320ms ease both; }
    .empty .icon { width: 52px; height: 52px; margin: 0 auto 14px; border-radius: 14px; background: var(--surface-2); display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
    .empty .icon svg { width: 24px; height: 24px; }
    .empty strong { color: var(--text); display: block; font-size: 14px; font-weight: 700; margin-bottom: 6px; }
    .empty code { background: var(--surface-2); padding: 1px 6px; border-radius: 5px; font-size: 11px; font-family: ui-monospace, "SF Mono", Menlo, monospace; color: var(--text-2); }

    /* ──────────────── FOOTER ──────────────── */
    .footer { padding: 9px 14px; border-top: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--text-3); }
    .stats { display: flex; gap: 10px; flex-wrap: wrap; }
    .stat { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; }
    .stat .dot { width: 6px; height: 6px; border-radius: 50%; box-shadow: 0 0 6px currentColor; }
    .stat.unused .dot  { background: var(--success); color: var(--success); }
    .stat.partial .dot { background: var(--warning); color: var(--warning); }
    .stat.used .dot    { background: var(--used); color: var(--used); }
    .stat .num { color: var(--text); }
    .last-scan { color: var(--text-3); font-weight: 500; }
    .last-scan.scanning { color: var(--accent); font-weight: 700; }

    /* ──────────────── TOASTS ──────────────── */
    .toast-stack { position: fixed; bottom: 24px; right: 24px; display: flex; flex-direction: column; gap: 8px; z-index: 2147483647; pointer-events: none; }
    .toast { background: var(--surface); color: var(--text); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 10px; padding: 10px 14px; box-shadow: var(--shadow-lg); min-width: 220px; max-width: 320px; display: flex; gap: 10px; align-items: center; font-size: 13px; pointer-events: auto; animation: slideInRight 260ms cubic-bezier(0.16,1,0.3,1) both; }
    .toast.exit { animation: slideOutRight 220ms ease both; }
    .toast .toast-icon { width: 28px; height: 28px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .toast .toast-icon svg { width: 14px; height: 14px; }
    .toast .toast-body { flex: 1; line-height: 1.3; }
    .toast .toast-body strong { display: block; font-weight: 700; font-size: 13px; }
    .toast .toast-body span { color: var(--text-3); font-size: 11px; }

    @keyframes fadeUp { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes slideInRight { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }
    @keyframes slideOutRight { from { opacity: 1; transform: translateX(0); } to { opacity: 0; transform: translateX(20px); } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
    @media (max-width: 540px) { .panel { width: 100vw; } }
  `;

  const ICONS = {
    wallet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"/><path d="M21 12a2 2 0 0 0-2-2h-4a2 2 0 0 0 0 4h4a2 2 0 0 0 2-2z"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
    moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
    auto: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 12a4 4 0 0 0 0-8"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`,
    menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>`,
    chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    archive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>`,
    sortRecent: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
    sortAZ: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M4 12h7M4 18h4"/><path d="M17 4v16"/><polyline points="13 16 17 20 21 16"/></svg>`,
    sortMoney: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
    sortValue: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="20" x2="7" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="17" y1="20" x2="17" y2="14"/></svg>`,
  };

  // ── Shared FAB roster (all four cooperating userscripts read the SAME list) ──
  const FAB_ROSTER = [
    'cos-sorter-toggle', // slot 0 — Offer Sorter
    'crt-toggle',        // slot 1 — Rewards Tracker
    'cos-rrl-fab',       // slot 2 — Redemption List
    'cos-gcw-fab',       // slot 3 — this script (Gift Card Wallet)
  ];
  const MY_FAB_ID = 'cos-gcw-fab';
  const FAB_SIZE = 52, FAB_GAP = 12, FAB_BOTTOM = 24, FAB_BASE_LEFT = 24;

  let fabAnchor;
  function ensureFabAnchor() {
    if (fabAnchor && document.body.contains(fabAnchor)) return;
    fabAnchor = document.createElement('div');
    fabAnchor.id = MY_FAB_ID;
    fabAnchor.setAttribute('aria-hidden', 'true');
    fabAnchor.style.cssText = ['position: fixed', `bottom: ${FAB_BOTTOM}px`, `width: ${FAB_SIZE}px`, `height: ${FAB_SIZE}px`, 'pointer-events: none', 'visibility: hidden', 'z-index: -1'].join(';');
    document.body.appendChild(fabAnchor);
  }
  function positionFab() {
    if (!fab) return;
    ensureFabAnchor();
    const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
    // Stacked at slot 0 until we fan; once fanned, COMPACT — count only the apps
    // actually present before me, so a missing/uninstalled app leaves NO gap. We
    // fan straight to the tight slot and never shuffle left to fill a hole later.
    let slot = 0;
    if (_fanned) {
      for (let i = 0; i < myIdx; i++) {
        const el = document.getElementById(FAB_ROSTER[i]);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        slot++;
      }
    }
    const newLeft = FAB_BASE_LEFT + slot * (FAB_SIZE + FAB_GAP);
    // Snap (no animation) the first placement of a freshly-mounted FAB (incl.
    // after a re-mount, when style.left is empty again) so it appears at its spot
    // instead of sliding in from left:24; animate genuine moves after.
    if (!fab.style.left) {
      fab.style.transition = 'none';
      fab.style.left = newLeft + 'px';
      void fab.offsetWidth;          // flush the layout, then restore the stylesheet transition
      fab.style.transition = '';
    } else {
      fab.style.left = newLeft + 'px';
    }
    fab.style.right = 'auto';
    fab.style.bottom = FAB_BOTTOM + 'px';
    fabAnchor.style.left = newLeft + 'px';
  }
  const positionFabDebounced = debounce(positionFab, 200);

  // Stack-then-fan: every app's button mounts at the first-from-left spot (slot 0).
  // Once the Tracker (the last sibling to mount — it waits for window.load + 800ms)
  // is present we know they're all loaded, so each button fans out to the RIGHT to
  // its real slot, staggered by index → they spread one by one. A fallback covers
  // the Tracker not being installed; a re-mount after the fan goes straight to slot.
  let _fanned = false;
  function scheduleFan() {
    if (_fanned) { positionFab(); return; }
    const t0 = Date.now();
    const fan = () => {
      if (_fanned) return;
      const myIdx = FAB_ROSTER.indexOf(MY_FAB_ID);
      setTimeout(() => { if (_fanned) return; _fanned = true; positionFab(); }, myIdx * 110); // spread out one by one
    };
    const poll = () => {
      if (_fanned) return;
      if (document.getElementById('crt-toggle')) { fan(); return; }                 // Tracker present → all apps loaded
      const settled = document.readyState === 'complete' && Date.now() - t0 > 1000;  // page loaded, no Tracker → fan anyway
      if (settled || Date.now() - t0 > 8000) { fan(); return; }                      // absolute safety cap
      setTimeout(poll, 80);
    };
    poll();
  }

  function applyTheme() {
    if (!rootEl) return;
    let mode = state.settings.theme;
    if (mode === 'auto') mode = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    rootEl.classList.remove('theme-light', 'theme-dark');
    rootEl.classList.add(mode === 'dark' ? 'theme-dark' : 'theme-light');
    const btn = panel?.querySelector('[data-action="theme"]');
    if (btn) {
      const setting = state.settings.theme;
      btn.innerHTML = ICONS[setting === 'auto' ? 'auto' : (setting === 'dark' ? 'moon' : 'sun')];
      btn.title = `Colors: ${{ auto: 'like your computer', light: 'light', dark: 'dark' }[setting] || setting}. Click to change`;
    }
  }

  function buildUI() {
    if (shadowHost && document.body.contains(shadowHost)) return;
    shadowHost = document.createElement('div');
    shadowHost.id = ROOT_ID;
    shadowHost.style.cssText = 'all: initial; position: fixed; z-index: 2147483647;';
    document.body.appendChild(shadowHost);
    shadow = shadowHost.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    rootEl = document.createElement('div');
    rootEl.className = 'root';
    shadow.appendChild(rootEl);

    fab = document.createElement('button');
    fab.className = 'fab';
    fab.title = 'Gift Card Wallet: the gift cards you have, and what is left on each one';
    fab.innerHTML = `${ICONS.wallet}<span class="badge"></span>`;
    fab.addEventListener('click', () => togglePanel());
    rootEl.appendChild(fab);
    scheduleFan();

    panel = document.createElement('aside');
    panel.className = 'panel';
    panel.innerHTML = `
      <header class="panel-header">
        <div class="panel-title-row">
          <h2 class="panel-title"><span class="accent">Gift Card</span> Wallet <span class="count" data-region="title-count"></span></h2>
          <button class="icon-btn" data-action="theme" title="Light or dark">${ICONS.sun}</button>
          <button class="icon-btn" data-action="sort" title="Change the order">${ICONS.sortRecent}</button>
          <button class="icon-btn" data-action="refresh" title="Read your gift cards from Capital One Shopping again. The amounts you typed in stay">${ICONS.refresh}</button>
          <div class="menu-wrap">
            <button class="icon-btn" data-action="menu" title="Save as a file, bring a file back, or change all cards at once">${ICONS.menu}</button>
            <div class="menu" data-region="menu">
              <button data-menu="export">${ICONS.download} Save as a file</button>
              <button data-menu="import">${ICONS.upload} Bring back a file</button>
              <div class="sep"></div>
              <button data-menu="allused">${ICONS.check} Mark all as used</button>
              <button data-menu="allfull">${ICONS.refresh} Reset all to full</button>
              <div class="sep"></div>
              <button data-menu="archiveused" title="Archived cards show only under Archived">${ICONS.archive} Archive all used</button>
              <button data-menu="allarchive">${ICONS.archive} Archive all</button>
              <button data-menu="allunarchive">${ICONS.inbox} Unarchive all</button>
              <div class="sep"></div>
              <button class="danger" data-menu="reset">${ICONS.trash} Reset wallet</button>
            </div>
          </div>
          <button class="icon-btn" data-action="close" title="Close">${ICONS.close}</button>
        </div>
      </header>
      <div class="panel-toolbar">
        <div class="search">${ICONS.search}<input type="text" placeholder="Search gift cards…" data-input="search" /><button type="button" class="search-clear" data-action="clear-search" aria-label="Clear search" tabindex="-1">×</button></div>
        <div class="filter-row" data-region="filters"></div>
      </div>
      <div class="totals" data-region="totals"></div>
      <div class="list" data-region="list"></div>
      <footer class="footer"><div class="stats" data-region="stats"></div><span class="last-scan" data-region="lastscan">—</span></footer>
      <div class="toast-stack" data-region="toasts"></div>
      <input type="file" accept="application/json" data-input="importfile" style="display:none" />
    `;
    rootEl.appendChild(panel);

    panel.querySelector('[data-action="close"]').addEventListener('click', () => togglePanel(false));
    panel.querySelector('[data-action="theme"]').addEventListener('click', cycleTheme);
    panel.querySelector('[data-action="sort"]').addEventListener('click', cycleSort);
    panel.querySelector('[data-action="refresh"]').addEventListener('click', () => doScan());
    panel.querySelector('[data-action="menu"]').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
    panel.querySelector('[data-input="search"]').addEventListener('input', (e) => { searchQuery = e.target.value.toLowerCase().trim(); renderList(); });
    panel.querySelector('[data-action="clear-search"]').addEventListener('click', () => { const inp = panel.querySelector('[data-input="search"]'); inp.value = ''; searchQuery = ''; renderList(); inp.focus(); });

    panel.querySelector('[data-menu="export"]').addEventListener('click', () => { closeMenu(); exportBackup(); });
    panel.querySelector('[data-menu="import"]').addEventListener('click', () => { closeMenu(); panel.querySelector('[data-input="importfile"]').click(); });
    panel.querySelector('[data-menu="allused"]').addEventListener('click', () => { closeMenu(); bulkSet(true); });
    panel.querySelector('[data-menu="allfull"]').addEventListener('click', () => { closeMenu(); bulkSet(false); });
    panel.querySelector('[data-menu="allarchive"]').addEventListener('click', () => { closeMenu(); bulkArchive(true); });
    panel.querySelector('[data-menu="allunarchive"]').addEventListener('click', () => { closeMenu(); bulkArchive(false); });
    panel.querySelector('[data-menu="archiveused"]').addEventListener('click', () => { closeMenu(); archiveAllUsed(); });
    panel.querySelector('[data-menu="reset"]').addEventListener('click', () => { closeMenu(); doReset(); });
    panel.querySelector('[data-input="importfile"]').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) importBackup(f); e.target.value = ''; });
    // Click anywhere else closes the backup menu.
    rootEl.addEventListener('click', () => { if (menuOpen) closeMenu(); });

    applyTheme();
    syncSortButton();
    if (state.settings.panelOpen) togglePanel(true);
  }

  function toggleMenu() { menuOpen = !menuOpen; region('menu')?.classList.toggle('open', menuOpen); }
  function closeMenu() { menuOpen = false; region('menu')?.classList.remove('open'); }

  function doReset() {
    if (!confirm('Reset the Gift Card Wallet? Your balances, notes and spend logs will be lost. (Your actual gift cards are unaffected.)')) return;
    localStorage.removeItem(STORAGE_KEY);
    state = defaultState();
    expandedIds.clear();
    saveState(state);
    render();
    showToast({ title: 'Wallet reset', message: 'Press ↻ to read your gift cards again' });
  }

  // Bulk: set every card in the CURRENT view (filter + search) to used ($0) or
  // back to full face value. Scoped to the visible set, so you can target a
  // subset by filtering/searching first — or hit it on the "All" view to do every
  // card at once (e.g. "all 64 are used").
  function visibleCardList() {
    return Object.values(state.cards).filter(cardPassesFilter).filter(cardPassesSearch);
  }
  function bulkSet(toUsed) {
    const cards = visibleCardList();
    if (!cards.length) { showToast({ title: 'Nothing to update', message: 'No cards in the current view' }); return; }
    const verb = toUsed ? 'used ($0)' : 'full';
    if (!confirm(`Mark ${cards.length} card${cards.length === 1 ? '' : 's'} as ${verb}? You can change any card afterward.`)) return;
    const now = Date.now();
    for (const c of cards) {
      if (!c.user) c.user = freshUser(c.faceValue, now);
      if (toUsed) {
        // Log the leftover as a dated ledger entry too, like the single "Mark used".
        const rem = round2(Number(c.user.remaining) || 0);
        if (rem > 0) c.user.spends.unshift({ ts: now, amount: rem, desc: 'Marked used' });
        c.user.remaining = 0;
      } else {
        c.user.remaining = round2(c.faceValue);
      }
      c.user.updatedAt = now;
    }
    saveState(state);
    render();
    showToast({ title: toUsed ? 'Marked all used' : 'Reset all to full', message: `${cards.length} cards updated` });
  }

  // Archive only the fully-spent ("used") cards — a one-click cleanup that clears
  // out cards with no balance left, respecting the current search.
  function archiveAllUsed() {
    const cards = Object.values(state.cards).filter(cardPassesSearch).filter((c) => !(c.user && c.user.archived) && cardState(c) === 'used');
    if (!cards.length) { showToast({ title: 'Nothing to archive', message: 'No used cards' }); return; }
    if (!confirm(`Archive ${cards.length} used (fully-spent) card${cards.length === 1 ? '' : 's'}? You can unarchive anytime.`)) return;
    const now = Date.now();
    for (const c of cards) { c.user.archived = true; c.user.updatedAt = now; }
    saveState(state);
    render();
    showToast({ title: 'Archived used', message: `${cards.length} card${cards.length === 1 ? '' : 's'} archived` });
  }

  // Bulk archive / unarchive every card matching the current search (ignores the
  // status/Archived tab, so "Archive all" always means everything — or everything
  // that matches what you've typed in search). Archived cards drop out of the
  // normal views into the Archived tab.
  function bulkArchive(toArchived) {
    const cards = Object.values(state.cards).filter(cardPassesSearch).filter((c) => !!(c.user && c.user.archived) !== toArchived);
    if (!cards.length) { showToast({ title: 'Nothing to update', message: toArchived ? 'No active cards' : 'No archived cards' }); return; }
    if (!confirm(`${toArchived ? 'Archive' : 'Unarchive'} ${cards.length} card${cards.length === 1 ? '' : 's'}?`)) return;
    const now = Date.now();
    for (const c of cards) { if (!c.user) c.user = freshUser(c.faceValue, now); c.user.archived = toArchived; c.user.updatedAt = now; }
    saveState(state);
    render();
    showToast({ title: toArchived ? 'Archived all' : 'Unarchived all', message: `${cards.length} cards updated` });
  }

  // Close sibling userscript panels (Sorter, Tracker, RRL) when we open.
  function closeOtherPanels() {
    const sibs = [
      ['__cosSorter', 'cos-sorter-panel', 'cos-sorter-toggle'],
      ['__crtTracker', 'crt-panel', 'crt-close-btn'],
      ['__cosRRL', null, null],
    ];
    for (const [api] of sibs) {
      try { if (window[api]?.isPanelOpen?.()) { window[api].closePanel(); } } catch (_) {}
    }
    // DOM fallbacks for older sibling versions without the public API.
    try {
      const sp = document.getElementById('cos-sorter-panel');
      if (sp && !window.__cosSorter && getComputedStyle(sp).display !== 'none') document.getElementById('cos-sorter-toggle')?.click();
    } catch (_) {}
    try {
      const tp = document.getElementById('crt-panel');
      if (tp && !window.__crtTracker && tp.classList.contains('open')) document.getElementById('crt-close-btn')?.click();
    } catch (_) {}
  }

  // Self-defensive mutual exclusion: even if an OLDER sibling build doesn't know
  // to close us when it opens, we close ourselves the moment any sibling panel is
  // open — so only one panel is ever visible. Uses each sibling's public API
  // (instant, no animation lag), which all current builds expose.
  let siblingWatch = null, panelOpenedAt = 0;
  function siblingPanelOpen() {
    try { if (window.__cosSorter?.isPanelOpen?.()) return true; } catch (_) {}
    try { if (window.__crtTracker?.isPanelOpen?.()) return true; } catch (_) {}
    try { if (window.__cosRRL?.isPanelOpen?.()) return true; } catch (_) {}
    return false;
  }
  function startSiblingWatch() {
    stopSiblingWatch();
    siblingWatch = setInterval(() => {
      if (!panel?.classList.contains('open')) { stopSiblingWatch(); return; }
      if (Date.now() - panelOpenedAt < 400) return; // let our own closeOtherPanels settle first
      if (siblingPanelOpen()) togglePanel(false);
    }, 250);
  }
  function stopSiblingWatch() { if (siblingWatch) { clearInterval(siblingWatch); siblingWatch = null; } }

  function togglePanel(open) {
    if (!panel) return;
    const isOpen = open ?? !panel.classList.contains('open');
    if (isOpen) { closeOtherPanels(); panelOpenedAt = Date.now(); }
    else closeMenu();
    panel.classList.toggle('open', isOpen);
    state.settings.panelOpen = isOpen;
    saveState(state);
    if (isOpen) { render(); startSiblingWatch(); }
    else stopSiblingWatch();
  }

  function cycleTheme() {
    const order = ['auto', 'light', 'dark'];
    state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
    saveState(state);
    applyTheme();
  }

  // ── Sorting ──
  const SORT_MODES = [
    { key: 'recent',    label: 'newest first',     icon: 'sortRecent' },
    { key: 'brand',     label: 'A → Z',      icon: 'sortAZ' },
    { key: 'remaining', label: 'most money left first',  icon: 'sortMoney' },
    { key: 'face',      label: 'highest value first',    icon: 'sortValue' },
  ];
  function cycleSort() {
    const cur = SORT_MODES.findIndex((m) => m.key === state.settings.sort);
    state.settings.sort = SORT_MODES[(cur + 1) % SORT_MODES.length].key;
    saveState(state);
    syncSortButton();
    renderList();
  }
  function syncSortButton() {
    const btn = panel?.querySelector('[data-action="sort"]');
    if (!btn) return;
    const mode = SORT_MODES.find((m) => m.key === state.settings.sort) || SORT_MODES[0];
    btn.innerHTML = ICONS[mode.icon];
    btn.title = `Order: ${mode.label}. Click to change`;
  }
  function sortCards(arr) {
    const mode = state.settings.sort || 'recent';
    const a = arr.slice();
    if (mode === 'brand') return a.sort((x, y) => x.brand.localeCompare(y.brand));
    if (mode === 'remaining') return a.sort((x, y) => (y.user.remaining - x.user.remaining) || x.brand.localeCompare(y.brand));
    if (mode === 'face') return a.sort((x, y) => (y.faceValue - x.faceValue) || x.brand.localeCompare(y.brand));
    // recent: newest purchase first
    return a.sort((x, y) => new Date(y.purchasedAt || 0) - new Date(x.purchasedAt || 0));
  }

  function cardPassesFilter(c) {
    const f = state.settings.filter;
    if (f === 'archived') return c.user.archived === true;
    if (c.user.archived) return false;        // archived hidden everywhere except the Archived tab
    if (f === 'all') return true;
    return cardState(c) === f;                // 'unused' | 'partial' | 'used'
  }
  function cardPassesSearch(c) {
    if (!searchQuery) return true;
    return c.brand.toLowerCase().includes(searchQuery)
        || (c.domain || '').toLowerCase().includes(searchQuery)
        || (c.orderId || '').toLowerCase().includes(searchQuery)   // search by C1S order number
        || (c.user.note || '').toLowerCase().includes(searchQuery);
  }

  // ── Render ──
  function render() {
    if (!panel) return;
    renderHeader();
    renderFilters();
    renderTotals();
    renderList();
    renderFooter();
    renderFabBadge();
  }

  function renderHeader() {
    const total = Object.keys(state.cards).length;
    const countEl = region('title-count');
    if (countEl) countEl.textContent = total > 0 ? `${total} card${total === 1 ? '' : 's'}` : '';
  }

  function renderFabBadge() {
    if (!fab) return;
    // Badge = count of cards with money still on them (unused + partial), not archived.
    const liveCards = Object.values(state.cards).filter((c) => !c.user.archived && cardState(c) !== 'used');
    const live = liveCards.length;
    const badge = fab.querySelector('.badge');
    if (badge) badge.textContent = live > 0 ? String(live) : '';
    // Tooltip = total remaining + a per-brand breakdown ("Amazon — 3 cards, $145 left"),
    // so you can read your balances without opening the panel.
    if (live === 0) { fab.title = 'Gift Card Wallet: the gift cards you have, and what is left on each one'; return; }
    const totalLeft = liveCards.reduce((s, c) => s + (Number(c.user.remaining) || 0), 0);
    const byBrand = {};
    for (const c of liveCards) {
      const b = c.brand || 'Unknown';
      if (!byBrand[b]) byBrand[b] = { n: 0, left: 0 };
      byBrand[b].n += 1;
      byBrand[b].left += Number(c.user.remaining) || 0;
    }
    const lines = Object.entries(byBrand)
      .sort((a, b) => b[1].left - a[1].left)
      .map(([b, v]) => `${b} — ${v.n} card${v.n === 1 ? '' : 's'}, ${fmtMoney(v.left)} left`);
    const shown = lines.slice(0, 8);
    const more = lines.length - shown.length;
    if (more > 0) shown.push(`+${more} more brand${more === 1 ? '' : 's'}`);
    fab.title = `Gift Card Wallet · ${fmtMoney(totalLeft)} left across ${live} card${live === 1 ? '' : 's'}\n${shown.join('\n')}`;
  }

  function renderFilters() {
    const target = region('filters');
    if (!target) return;
    const live = Object.values(state.cards).filter((c) => !c.user.archived);
    const counts = {
      all: live.length,
      unused: live.filter((c) => cardState(c) === 'unused').length,
      partial: live.filter((c) => cardState(c) === 'partial').length,
      used: live.filter((c) => cardState(c) === 'used').length,
      archived: Object.values(state.cards).filter((c) => c.user.archived).length,
    };
    const tabs = [['all', 'All'], ['unused', 'Unused'], ['partial', 'Partly used'], ['used', 'Used'], ['archived', 'Archived']];
    target.innerHTML = tabs.map(([k, label]) => {
      const active = state.settings.filter === k;
      const n = counts[k];
      const show = n > 0 || active;
      return `<button class="filter-tab ${active ? 'active' : ''}" data-filter="${k}">${escapeHtml(label)}${show ? `<span class="count">${n}</span>` : ''}</button>`;
    }).join('');
    target.querySelectorAll('[data-filter]').forEach((el) => {
      el.addEventListener('click', () => { state.settings.filter = el.dataset.filter; saveState(state); renderFilters(); renderTotals(); renderList(); });
    });
  }

  function renderTotals() {
    const target = region('totals');
    if (!target) return;
    const live = Object.values(state.cards).filter((c) => !c.user.archived);
    if (live.length === 0) { target.style.display = 'none'; return; }
    target.style.display = 'flex';
    const face = live.reduce((s, c) => s + (Number(c.faceValue) || 0), 0);
    const remaining = live.reduce((s, c) => s + (Number(c.user.remaining) || 0), 0);
    const usedCount = live.filter((c) => cardState(c) === 'used').length;
    target.innerHTML = `
      <div class="headline"><span class="big">${escapeHtml(fmtMoney(remaining))}</span><span class="lbl" title="Capital One Shopping does not know what you spent. So type in the new amount of a card, or log what you spent">left, as far as you logged it</span></div>
      <div class="breakdown">
        <div class="b-row"><b>${escapeHtml(fmtMoneyShort(face))}</b> when new · ${live.length} card${live.length === 1 ? '' : 's'}</div>
        <div class="b-row">${usedCount} used · ${escapeHtml(fmtMoneyShort(face - remaining))} spent</div>
      </div>`;
  }

  function brandInitials(brand) {
    return String(brand || '?').trim().slice(0, 2).toUpperCase();
  }
  const faviconUrl = (domain) => domain ? `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(domain)}` : '';
  // Emits an <img> whose fallback chain (brand art → favicon → remove) is wired
  // in JS via addEventListener — never an inline onerror handler, so an exotic
  // URL can't break out into a script context. `src`/`data-fallback` are
  // attribute-escaped; both also passed through safeHttpUrl upstream.
  function thumbHtml(c) {
    const fav = faviconUrl(c.domain);
    if (c.image) return `<img src="${escapeHtml(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"${fav ? ` data-fallback="${escapeHtml(fav)}"` : ''} />`;
    if (fav) return `<img src="${escapeHtml(fav)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
    return escapeHtml(brandInitials(c.brand));
  }

  function renderList() {
    const container = region('list');
    if (!container) return;
    const matching = Object.values(state.cards).filter(cardPassesFilter).filter(cardPassesSearch);
    const sorted = sortCards(matching);

    if (sorted.length === 0) {
      const none = Object.keys(state.cards).length === 0;
      container.innerHTML = `<div class="empty"><div class="icon">${ICONS.inbox}</div>
        <strong>${none ? 'No gift cards here yet' : 'Nothing found'}</strong>
        ${none ? `This list shows the gift cards you got with your rewards, and what is left on each one. Press ↻ above to read them.<br><br>Capital One Shopping does not know what you spent. So type in the new amount of a card, or log what you spent.` : 'Clear the search, or choose All.'}</div>`;
      return;
    }

    container.innerHTML = sorted.map(cardHtml).join('');
    if (!container.classList.contains('rendered-once')) requestAnimationFrame(() => container.classList.add('rendered-once'));
    wireCardEvents(container);
  }

  function cardHtml(c) {
    const st = cardState(c);
    const expanded = expandedIds.has(c.id);
    const cls = ['card', `state-${st}`, c.user.archived && 'archived', expanded && 'expanded'].filter(Boolean).join(' ');
    const label = st === 'unused' ? 'Unused' : st === 'partial' ? 'Partly used' : 'Used';
    const cur = c.currency || 'USD';
    return `
      <div class="${cls}" data-id="${escapeHtml(c.id)}">
        <div class="card-main" data-toggle="${escapeHtml(c.id)}">
          <div class="thumb">${thumbHtml(c)}</div>
          <div class="id-col">
            <span class="brand">${escapeHtml(c.brand)}</span>
            <span class="sub">${escapeHtml(fmtMoney(c.faceValue, cur))} · ${escapeHtml(fmtDate(c.purchasedAt))}</span>
          </div>
          <div class="rem-col">
            <span class="cur">$</span>
            <input class="rem-input" type="number" step="0.01" min="0" max="${Number(c.faceValue) || 0}"
                   value="${(Number(c.user.remaining) || 0).toFixed(2)}" data-rem="${escapeHtml(c.id)}" title="What is left on this card. Type the new amount after you spent some"
                   aria-label="Remaining balance for ${escapeHtml(c.brand)}" />
          </div>
          <span class="pill state-${st}">${label}</span>
          <span class="chev" title="What you spent, and a note">${ICONS.chevron}</span>
        </div>
        ${expanded ? detailHtml(c) : ''}
      </div>`;
  }

  function detailHtml(c) {
    const spends = c.user.spends || [];
    const st = cardState(c);
    const usedUp = st === 'used';   // $0 left → "Mark used" + logging a spend are no-ops
    const atFull = st === 'unused'; // never spent → "Reset full" is a no-op
    const spendRows = spends.length
      ? spends.map((s, i) => `<div class="spend-row"><span class="s-amt">−${escapeHtml(fmtMoney(s.amount))}</span><span class="s-for">${escapeHtml(s.desc || '')}</span><span class="s-date">${escapeHtml(fmtDate(new Date(s.ts).toISOString()))}</span><button class="s-del" data-delspend="${escapeHtml(c.id)}" data-idx="${i}" title="Undo this spend" aria-label="Remove spend">${ICONS.trash}</button></div>`).join('')
      : `<div class="spend-empty">Nothing yet. Type an amount and press Log. Then less is left on the card.</div>`;
    return `
      <div class="detail">
        <div class="detail-actions">
          <button class="act-btn" data-act="markused" data-id="${escapeHtml(c.id)}"${usedUp ? ' disabled title="Nothing is left on this card"' : ' title="Sets this card to $0"'}>${ICONS.check} All spent</button>
          <button class="act-btn" data-act="resetfull" data-id="${escapeHtml(c.id)}"${atFull ? ' disabled title="Nothing is spent yet"' : ' title="Sets this card back to its full value"'}>${ICONS.refresh} Still full</button>
          <button class="act-btn ${c.user.archived ? 'primary' : ''}" data-act="archive" data-id="${escapeHtml(c.id)}" title="${c.user.archived ? 'Shows this card in the list again' : 'Hides this card from the list. It stays under Archived'}">${ICONS.archive} ${c.user.archived ? 'Unarchive' : 'Archive'}</button>
        </div>
        <div class="detail-sec">
          <div class="sec-lbl">What you spent</div>
          ${spendRows}
          <div class="spend-add">
            <input type="number" step="0.01" min="0" placeholder="${usedUp ? 'No balance left' : 'Amount'}" class="s-amt-in" data-spendamt="${escapeHtml(c.id)}"${usedUp ? ' disabled' : ''} />
            <input type="text" placeholder="For… (e.g. toys)" class="s-for-in" maxlength="60" data-spendfor="${escapeHtml(c.id)}"${usedUp ? ' disabled' : ''} />
            <button data-act="logspend" data-id="${escapeHtml(c.id)}"${usedUp ? ' disabled title="No balance left to spend"' : ''}>Log</button>
          </div>
        </div>
        <div class="detail-sec">
          <div class="sec-lbl">Note</div>
          <textarea class="note-input" placeholder="Where you used it, who it's for…" data-note="${escapeHtml(c.id)}">${escapeHtml(c.user.note || '')}</textarea>
        </div>
        <div class="meta-line">
          <span>Purchased ${escapeHtml(fmtDate(c.purchasedAt))}</span>
          ${c.orderId ? `<span>Order ${escapeHtml(c.orderId)}</span>` : ''}
        </div>
      </div>`;
  }

  function wireCardEvents(container) {
    // Brand-art fallback chain, wired in JS (no inline onerror): on load error,
    // swap to the favicon once, then give up and remove the broken <img>.
    container.querySelectorAll('.thumb img').forEach((img) => {
      img.addEventListener('error', () => {
        const fb = img.getAttribute('data-fallback');
        if (fb && img.src !== fb) { img.removeAttribute('data-fallback'); img.src = fb; }
        else img.remove();
      });
    });
    // Expand / collapse (toggle the row without a full re-render to keep it snappy).
    container.querySelectorAll('[data-toggle]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-rem]')) return; // clicks on the balance input shouldn't toggle
        const id = el.dataset.toggle;
        if (expandedIds.has(id)) expandedIds.delete(id); else expandedIds.add(id);
        renderList();
      });
    });
    // Inline remaining edit.
    container.querySelectorAll('[data-rem]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); });
      el.addEventListener('change', () => setRemaining(el.dataset.rem, el.value));
    });
    // Quick actions.
    container.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = el.dataset.id;
        const act = el.dataset.act;
        if (act === 'markused') markUsed(id);
        else if (act === 'resetfull') resetFull(id);
        else if (act === 'archive') toggleArchive(id);
        else if (act === 'logspend') {
          const input = container.querySelector(`[data-spendamt="${cssEscape(id)}"]`);
          const forIn = container.querySelector(`[data-spendfor="${cssEscape(id)}"]`);
          const v = input ? parseFloat(input.value) : NaN;
          if (v > 0) logSpend(id, v, forIn ? forIn.value : '');
        }
      });
    });
    container.querySelectorAll('[data-spendamt]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = parseFloat(el.value); const f = container.querySelector(`[data-spendfor="${cssEscape(el.dataset.spendamt)}"]`); if (v > 0) logSpend(el.dataset.spendamt, v, f ? f.value : ''); } });
    });
    container.querySelectorAll('[data-spendfor]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const a = container.querySelector(`[data-spendamt="${cssEscape(el.dataset.spendfor)}"]`); const v = a ? parseFloat(a.value) : NaN; if (v > 0) logSpend(el.dataset.spendfor, v, el.value); } });
    });
    container.querySelectorAll('[data-delspend]').forEach((el) => {
      el.addEventListener('click', (e) => { e.stopPropagation(); removeSpend(el.dataset.delspend, parseInt(el.dataset.idx, 10)); });
    });
    container.querySelectorAll('[data-note]').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
      const save = debounce(() => setNote(el.dataset.note, el.value), 400);
      el.addEventListener('input', save);
    });
  }

  // Minimal CSS.escape shim for attribute selectors built from a UUID (always safe chars, but be defensive).
  function cssEscape(s) { return String(s).replace(/["\\\]]/g, '\\$&'); }

  function renderFooter() {
    const stats = region('stats');
    if (!stats) return;
    const live = Object.values(state.cards).filter((c) => !c.user.archived);
    const unused = live.filter((c) => cardState(c) === 'unused').length;
    const partial = live.filter((c) => cardState(c) === 'partial').length;
    const used = live.filter((c) => cardState(c) === 'used').length;
    stats.innerHTML = `
      ${unused ? `<span class="stat unused" title="Nothing spent yet"><span class="dot"></span><span class="num">${unused} unused</span></span>` : ''}
      ${partial ? `<span class="stat partial" title="Some money is left"><span class="dot"></span><span class="num">${partial} partly used</span></span>` : ''}
      ${used ? `<span class="stat used" title="Nothing left"><span class="dot"></span><span class="num">${used} used</span></span>` : ''}`;
    paintScanLabel();
  }

  function showToast(opts) {
    const stack = region('toasts');
    if (!stack) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<div class="toast-icon">${ICONS.check}</div><div class="toast-body"><strong>${escapeHtml(opts.title || 'Done')}</strong><span>${escapeHtml(opts.message || '')}</span></div>`;
    stack.appendChild(toast);
    setTimeout(() => { toast.classList.add('exit'); setTimeout(() => toast.remove(), 240); }, opts.duration || 4200);
  }

  // ────────────────────────────────────────────────────────────────────────
  // INIT
  // ────────────────────────────────────────────────────────────────────────
  let _wasOnPurchases = false; // set at boot below; tracks path transitions
  function handleUrlChange() {
    positionFab();
    const onIt = onPurchasesPage();
    const entered = onIt && !_wasOnPurchases;
    _wasOnPurchases = onIt;
    // Our own router-driven ?page=N walk fires replaceState too — without these
    // guards every page hop scheduled ANOTHER scan and the wallet re-scanned in
    // a loop forever. Only a real transition ONTO the purchases page rescans.
    if (routerPagingActive) { noteForeignNav(); return; }
    if (entered) doAutoScanDebounced();  // auto-sync when you land (throttled)
  }

  function ensureMounted() {
    const detached = !shadowHost || !document.body.contains(shadowHost);
    buildUI();
    if (detached) positionFab();
  }

  function init() {
    log('v1.8.0 initializing on', location.pathname);
    buildUI();
    watchUrlChanges(handleUrlChange);
    _wasOnPurchases = onPurchasesPage(); // seed the transition tracker with the boot location

    if (onPurchasesPage()) doAutoScanDebounced();
    else if (state.meta.scanCount === 0) doAutoScanDebounced(); // first run: pull once from wherever you are

    positionFab();
    setTimeout(positionFab, 600);
    setTimeout(positionFab, 2000);
    const onBodyMutation = debounce(() => { ensureMounted(); positionFab(); }, 200);
    new MutationObserver(onBodyMutation).observe(document.body, { childList: true });
    window.addEventListener('resize', positionFabDebounced);
    setInterval(ensureMounted, 3000);

    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // ────────────────────────────────────────────────────────────────────────
  // PUBLIC API — collector integration + sibling panel coordination + diagnostics
  // ────────────────────────────────────────────────────────────────────────
  window.__cosGCW = {
    state: () => state,
    cards: () => Object.values(state.cards),
    forceRescan: () => doScan(),
    isPanelOpen: () => !!panel?.classList.contains('open'),
    openPanel: () => togglePanel(true),
    closePanel: () => togglePanel(false),
    togglePanel: () => togglePanel(),
    reset: () => doReset(),
  };
  log('Diagnostics: window.__cosGCW — { state, cards, forceRescan, reset, isPanelOpen, openPanel, closePanel, togglePanel }');
})();
/* <<< cos-gift-card-wallet.user.js */
})({ script: {"name":"C1S — Gift Card Wallet","version":"1.8.4"} }, true);
  });

  // The others start when the page has loaded, so a separate copy had its turn.
  const startWaiting = () => { for (const run of waiting.splice(0)) run(); };
  const afterContent = () => setTimeout(startWaiting, 5000); // a page can go on loading for ever
  if (document.readyState === 'complete') setTimeout(startWaiting, 0);
  else {
    window.addEventListener('load', () => setTimeout(startWaiting, 0));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterContent); else afterContent();
  }
})();
