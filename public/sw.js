/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/*
 * Service worker that keeps parts of the site for use without a connection, such as at a launch site.
 *
 * Motor pages and motor guide results are saved as they are viewed, and shown if the site cannot be reached.
 * In place of any other page, the catalog page is shown, which lists what is saved.
 * Pages shown this way have the time they were saved in the "data-saved" attribute of the html element.
 *
 * Pages in main.js can send these messages:
 *   { type: 'viewed', href }  save this page, which was loaded before the service worker was running
 *   { type: 'list' }          reply on the port sent along with the saved pages (see listSaved)
 *   { type: 'check', hrefs }  reply on the port sent along with those of these addresses that work without a connection
 */

/** Cache with the pages the user viewed and their graphs. */
const PagesCache = 'pages';
/** Cache with the catalog page and the scripts, styles and images that all pages use. */
const SiteCache = 'site';

/** The page that lists the saved pages. */
const CatalogPath = '/motors/saved.html';
const CatalogMaxAge = 24 * 60 * 60 * 1000;

/** Most motors and guide results to keep; the oldest are discarded, a few at a time. */
const MaxSaved = 200,
      DiscardCount = 20;

/** Milliseconds to wait for a weak connection when there is a saved copy to show instead. */
const Patience = 5000;
/** The same for a page that is not saved, where the catalog is less use than the page once a slow server answers. */
const UnsavedPatience = 15000;

/** Used by the Font Awesome style sheet; everything else is found in the catalog page. */
const IconFont = '/fonts/fontawesome-webfont.woff2?v=4.5.0';
const SharedPath = /^\/(javascripts|stylesheets|images|fonts)\//;

/* What is saved. The first group is the path that everything for one motor or guide result starts with. */
const MotorPath = /^(\/motors\/(?!guide\/|merged\/)[^/]+\/[^/]+)(?:\/(?:(?:thrustcurve|compare)\.svg)?)?$/,
      GuidePath = /^(\/motors\/guide\/[0-9a-f]{24})\/(?:(?:summary|top|plot|complete)\.html|plot\.svg|details\/[0-9a-f]{24}|compare\/[0-9a-f]{24}\/\w+\.svg)$/;
const GuidePages = ['summary.html', 'top.html', 'plot.html', 'complete.html'];

/**
 * Forms whose results are pages. Those for the user change what all pages show.
 * Others are left alone, since some upload files.
 */
const UserFormPaths = ['login', 'register', 'resetpasswd', 'preferences'].map(name => `/mystuff/${name}.html`),
      FormPaths = ['/motors/guide.html', ...UserFormPaths];
/** Where users end up without a login. Saved pages may have their rockets and name. */
const LogoutPaths = ['/mystuff/logout.html', '/mystuff/deleted.html'];

/** Headers added to what is saved. */
const SavedHeader = 'X-Saved',
      TitleHeader = 'X-Title',
      PreferencesHeader = 'X-Preferences';

/** Goes up when the user or their preferences change. What was requested before that must not be saved after it. */
let userVersion = 0;

const savedTime = response => Date.parse(response.headers.get(SavedHeader));

/** The path that all that is saved for the same motor or guide result starts with, if this is saved at all. */
function savedGroup(url) {
  const match = GuidePath.exec(url.pathname) || MotorPath.exec(url.pathname);
  return match && match[1] + '/';
}

/** The address something is saved under. Parameters only matter to graphs. */
function savedHref(url) {
  if (url.pathname.endsWith('.svg'))
    return url.origin + url.pathname + url.search;
  return url.origin + (MotorPath.test(url.pathname) ? savedGroup(url) : url.pathname);
}

/** The saved copy of a page or graph, if there is one. */
const findSaved = url => caches.match(savedHref(url), { cacheName: PagesCache });

/** Copy a page or graph to a cache, with when that was and the page's title and preferences. */
async function store(cache, href, response) {
  const body = await response.text();
  const headers = { 'Content-Type': response.headers.get('Content-Type'), [SavedHeader]: new Date().toISOString() };
  const title = /<title>([^<]*?)(?: • ThrustCurve)?<\/title>/.exec(body);
  if (title)
    headers[TitleHeader] = encodeURIComponent(title[1]);
  const preferences = /window\.\$tcprefs = (.*);<\/script>/.exec(body);
  if (preferences)
    headers[PreferencesHeader] = encodeURIComponent(preferences[1]);
  await cache.put(href, new Response(body, { headers }));
  return body;
}

/** Discard the motors and guide results saved longest ago if there are too many. */
async function discardOldest(cache) {
  const all = await cache.keys();
  const groups = [...new Set(all.map(request => savedGroup(new URL(request.url))))];
  if (groups.length <= MaxSaved)
    return;

  const dated = await Promise.all(groups.map(async group => {
    const requests = all.filter(({ url }) => url.startsWith(self.location.origin + group));
    const responses = await Promise.all(requests.map(request => cache.match(request)));
    return { requests, time: Math.max(...responses.filter(Boolean).map(savedTime)) };
  }));
  dated.sort((a, b) => a.time - b.time);
  const oldest = dated.slice(0, groups.length - MaxSaved + DiscardCount);
  await Promise.all(oldest.flatMap(({ requests }) => requests).map(request => cache.delete(request)));
}

/**
 * Save the response for something the user viewed, unless it failed or was for another address.
 * @param {URL} url
 * @param {Response} response
 * @param {number} version userVersion when this was requested
 * @return {string} the content, undefined if it was not saved
 */
async function save(url, response, version) {
  if (!response.ok || response.redirected)
    return;
  const cache = await caches.open(PagesCache);
  // checked with the cache open, since opening it after a logout would make a new one
  if (version !== userVersion)
    return;
  const body = await store(cache, savedHref(url), response);
  await discardOldest(cache);
  return body;
}

/** Request and save a page and the graphs on it. */
async function saveWithGraphs(url, version, options) {
  const body = await save(url, await fetch(url, options), version);
  if (body == null)
    return;
  const graphs = [...body.matchAll(/<img[^>]* (?:data-)?src="(\/motors\/[^"]+\.svg[^"]*)"/g)]
    .map(match => new URL(match[1].replaceAll('&amp;', '&'), url))
    .filter(savedGroup);
  await Promise.all(graphs.map(async graph => save(graph, await fetch(graph), version)));
}

/**
 * Save the pages that the results of a guide run are divided into, since they link to each other.
 * Those already saved are kept, unless their preferences differ from the page viewed, such as in its units.
 * Does nothing if the page viewed is not saved, since the others would fail as well.
 */
async function saveGuide(url, version) {
  if (!GuidePath.test(url.pathname) || !url.pathname.endsWith('.html'))
    return;
  const viewed = await findSaved(url);
  if (!viewed)
    return;
  const preferencesOf = saved => saved.headers.get(PreferencesHeader);
  await Promise.all(GuidePages.map(name => new URL(name, url)).map(async page => {
    const saved = await findSaved(page);
    if (!saved || preferencesOf(saved) !== preferencesOf(viewed))
      await saveWithGraphs(page, version);
  }));
}

/**
 * The motors and guide results that are saved, newest first.
 * @return {object[]} each with href, title (as HTML), time and isGuide
 */
async function listSaved() {
  const cache = await caches.open(PagesCache);
  const main = (await cache.keys()).filter(({ url }) => /\/(summary\.html)?$/.test(new URL(url).pathname));
  const pages = await Promise.all(main.map(async request => {
    const response = await cache.match(request);
    return response && {
      href: request.url,
      title: decodeURIComponent(response.headers.get(TitleHeader) || ''),
      time: savedTime(response),
      isGuide: GuidePath.test(new URL(request.url).pathname),
    };
  }));
  return pages.filter(Boolean).sort((a, b) => b.time - a.time);
}

/** The ones among these addresses that can be opened without a connection, where "/" shows the catalog. */
async function checkSaved(hrefs) {
  const saved = new Set((await (await caches.open(PagesCache)).keys()).map(request => request.url));
  return hrefs.filter(href => {
    const url = new URL(href);
    return url.origin === self.location.origin &&
      (['/', CatalogPath].includes(url.pathname) || saved.has(savedHref(url)));
  });
}

/** Get the catalog page and what all pages use, and discard older versions of those. */
async function loadCatalog() {
  const version = userVersion;
  const response = await fetch(CatalogPath, { cache: 'no-cache' });
  if (!response.ok)
    throw new Error(`${response.status} for ${CatalogPath}`);
  const html = await response.clone().text();
  const shared = [IconFont, ...[...html.matchAll(/ (?:href|src)="([^"]+)"/g)]
    .map(match => match[1])
    .filter(path => SharedPath.test(path))];

  const cache = await caches.open(SiteCache);
  await cache.addAll([...new Set(shared)]);
  if (version !== userVersion)
    return;
  await store(cache, CatalogPath, response);

  const current = new Set([CatalogPath, ...shared].map(path => new URL(path, self.location).href));
  const old = (await cache.keys()).filter(request => !current.has(request.url));
  await Promise.all(old.map(request => cache.delete(request)));
}

/** The load in progress, which every page opened meanwhile shares unless the user changed. */
let catalogLoad = null;
function refreshCatalog() {
  if (catalogLoad?.version !== userVersion) {
    const load = { version: userVersion };
    load.done = loadCatalog().finally(() => {
      if (catalogLoad === load)
        catalogLoad = null;
    });
    catalogLoad = load;
  }
  return catalogLoad.done;
}

const findCatalog = () => caches.match(CatalogPath, { cacheName: SiteCache });

/** Update what is saved once a page has come from the site, where version is userVersion when it was requested. */
async function pageLoaded(request, url, response, version) {
  const isLogout = LogoutPaths.includes(url.pathname),
        isUserForm = request.method === 'POST' && UserFormPaths.includes(url.pathname);
  if (isLogout || isUserForm)
    userVersion++;

  if (request.method === 'GET' && savedGroup(url)) {
    await save(url, response, version);
    await saveGuide(url, version);
  }

  if (isLogout) {
    await Promise.all([PagesCache, SiteCache].map(name => caches.delete(name)));
    await refreshCatalog();
  } else if (isUserForm) {
    // the catalog has the user's name and preferences
    await refreshCatalog();
  } else {
    const catalog = await findCatalog();
    if (catalog == null || Date.now() - savedTime(catalog) > CatalogMaxAge)
      await refreshCatalog();
  }
}

/**
 * Wait for the site's response, but not for long if there is something to show instead.
 * @param {Promise<Response>} fetching
 * @param {boolean} hasOther whether there is something better to show than an error from the site
 * @param {number} [patience] milliseconds to wait, without which there is no limit
 * @return {Response} undefined if there is none, or an error when there is something better
 */
async function fromSite(fetching, hasOther, patience = hasOther ? Patience : undefined) {
  const waits = patience ? [new Promise(resolve => setTimeout(resolve, patience))] : [];
  const response = await Promise.race([fetching, ...waits]).catch(() => undefined);
  return hasOther && response?.status >= 500 ? undefined : response;
}

/** Mark a saved page with when that was. */
async function showSaved(response) {
  const html = await response.text();
  return new Response(html.replace('<html ', `<html data-saved="${response.headers.get(SavedHeader)}" `),
                      { headers: { 'Content-Type': response.headers.get('Content-Type') } });
}

async function openPage(event, url) {
  const { request } = event;
  const version = userVersion;
  const fetching = fetch(request);
  // copied before the browser reads it, and finished even if the saved page is shown meanwhile
  event.waitUntil(fetching.then(response => pageLoaded(request, url, response.clone(), version)).catch(() => {}));

  const saved = request.method === 'GET' && savedGroup(url) ? await findSaved(url) : undefined;
  const hasCatalog = await findCatalog() != null;
  const hasOther = saved != null || url.pathname === '/' && hasCatalog;
  // forms are left to finish, since running the guide can take a while
  const patience = !hasOther && hasCatalog && request.method === 'GET' ? UnsavedPatience : undefined;
  const response = await fromSite(fetching, hasOther, patience);
  if (response)
    return response;
  const other = saved || await findCatalog();
  return other ? showSaved(other) : Response.error();
}

async function loadGraph(event, url) {
  const version = userVersion;
  const fetching = fetch(event.request);
  event.waitUntil(fetching.then(response => save(url, response.clone(), version)).catch(() => {}));
  const saved = await findSaved(url);
  return await fromSite(fetching, saved != null) || saved || Response.error();
}

/** Get a script, style sheet or image. Saved pages may use an older version than was kept. */
async function loadShared(request) {
  const cache = await caches.open(SiteCache);
  const exact = await cache.match(request);
  if (exact)
    return exact;
  const similar = await cache.match(request, { ignoreSearch: true });
  return await fromSite(fetch(request), similar != null) || similar || Response.error();
}

/** Save a page that was loaded before the service worker was running, unless it is saved already. */
async function saveViewed(url) {
  const version = userVersion;
  // the browser may still have the page, and asking the site again would count as another view
  if (!await findSaved(url))
    await saveWithGraphs(url, version, { cache: 'force-cache' });
  await saveGuide(url, version);
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(refreshCatalog());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /^\/(api|servlets)\//.test(url.pathname))
    return;
  if (request.mode === 'navigate') {
    if (request.method === 'GET' || FormPaths.includes(url.pathname))
      event.respondWith(openPage(event, url));
  } else if (request.method === 'GET') {
    if (SharedPath.test(url.pathname))
      event.respondWith(loadShared(request));
    else if (url.pathname.endsWith('.svg') && savedGroup(url))
      event.respondWith(loadGraph(event, url));
  }
});

self.addEventListener('message', event => {
  const { type, href, hrefs } = event.data;
  if (type === 'list') {
    event.waitUntil(listSaved().then(pages => event.ports[0].postMessage(pages)));
  } else if (type === 'check') {
    event.waitUntil(checkSaved(hrefs).then(saved => event.ports[0].postMessage(saved)));
  } else if (type === 'viewed') {
    const url = new URL(href);
    if (url.origin === self.location.origin && savedGroup(url))
      event.waitUntil(saveViewed(url));
  }
});
