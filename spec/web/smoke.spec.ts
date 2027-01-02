import { expect, APIRequestContext, APIResponse, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { DELETED_USER_EMAIL } from '../../lib/contributors';
import { DesktopWidths, expectFitsScreen, expectValues, login, openPage, openRocketComplete, Samples, test } from './helpers';
import { markupErrors } from './markup';
import { OldRocketId, Temp, TempEmail, insertRecords, removeRankings, removeRecords, sessionIndexes } from './records';

/**
 * Requests every route on the site, pages, downloads, forms and API, and checks that each
 * responds properly, with every tag closed. The results themselves are left to more specific tests.
 * Those are plain HTTP requests, so the pages that only show something are also opened in the browser,
 * which fails the test if their scripts do.
 * The failures project repeats the tests tagged for it, with each request's database operations failing in turn,
 * which has to give an error page. It runs alone; see playwright.config.ts.
 * The last test fails if a route is added without being listed here.
 */

/** Sample records in the test database. */
const Motor = Samples.G75J,
      OtherMotor = Samples.C6,
      SimFile = Samples.SimFile,
      MotorNote = '56a409280003e70000000008',
      RockSimFile = '56a409280002e9000000036d',
      /** has no data files */
      MotorWithoutData = '56a409280002310000000346',
      SimFileNote = '56a4092800049f0000000007',
      Contributor = Samples.Contributor,
      Estes = '56a4092800050d0000000007',
      Fred = Samples.Fred,
      Rocket = Samples.AlphaIII,
      RocketWithAdapters = Samples.Versatile;

/** Stand-ins for IDs that are only known once the test has run the guide or a merge. */
const GuideId = 'GUIDE-ID',
      MergeId = 'MERGE-ID';

const CSV = /^text\/csv/,
      HTML = /^text\/html/,
      SVG = /^image\/svg\+xml/,
      XML = /^(text|application)\/xml/,
      JSON_TYPE = /^application\/json/,
      ANY = /./;

interface Load {
  path: string;
  /** form fields to post */
  form?: Record<string, string>;
  /** form fields and files to post as an upload */
  multipart?: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>;
  /** API request to post */
  data?: string | object;
  /** expected content type, default an HTML page with a site title */
  type?: RegExp;
  /** path (without query) where redirects end up, default the path itself */
  to?: string | RegExp;
  /** text the page has to include */
  contains?: string;
  /** expected status, default 200 */
  status?: number;
  /** fields that have no value on this page in particular */
  missing?: string[];
  /** why this cannot be sent again after a database operation fails */
  onlyOnce?: string;
}

const redirect = (path: string, to: string): Load => ({ path, to });
const download = (path: string, type: RegExp): Load => ({ path, type });
const pages = (...paths: string[]): Load[] => paths.map(path => ({ path }));
const fails = (status: number, ...paths: string[]): Load[] => paths.map(path => ({ path, status }));
const post = (path: string, form: Record<string, string>, to?: string | RegExp): Load => ({ path, form, to });

/** The tag naming a page's main address, which is given as it is escaped in the page. */
const canonical = (address: string) => `<link rel="canonical" href="https://www.thrustcurve.org${address}" />`;

const isPost = (load: Load) => [load.form, load.multipart, load.data].some(body => body != null);

/** Whether this is an HTML page at its own address, not a form, download, redirect or failure. */
const isPage = (load: Load) => !isPost(load) && load.type == null && load.status == null && typeof load.to !== 'string';

/** Query with a number of motors to compare or merge. */
const motorsQuery = (count: number) => Array(count).fill(`motors=${Motor}`).join('&');

const infoPages = ['background', 'certification', 'contribute', 'glossary', 'motorstats',
                   'raspformat', 'simulation', 'simulators', 'tctracer'];

const visitorLoads: Load[] = [
  // first, since loading the merge page discards the merged motors
  ...['curve.svg', 'merged.eng', 'merged.rse'].map(file => download(`/motors/merged/${MergeId}/${file}`, ANY)),

  ...pages('/', '/info/api.html', '/info/apidemo.html', '/info/privacy.html'),
  redirect('/index.html', '/'),
  redirect('/index.shtml', '/'),
  ...infoPages.flatMap(name => [
    { path: `/info/${name}.html` },
    redirect(`/${name}.shtml`, `/info/${name}.html`),
  ]),
  ...['/searchapi.html', '/searchapi.shtml'].map(path => redirect(path, '/info/api.html')),
  ...['/apidemo.html', '/apidemo.shtml'].map(path => redirect(path, '/info/apidemo.html')),
  ...['/info/mobile.html', '/mobile.shtml'].map(path => redirect(path, '/info/background.html')),
  download('/health', JSON_TYPE),
  // DevTools workspace folder, everywhere but production
  { path: '/.well-known/appspecific/com.chrome.devtools.json', type: JSON_TYPE, contains: '"uuid"' },
  download('/sitemap.xml', XML),

  ...pages('/manufacturers/', '/manufacturers/list.html', '/manufacturers/Estes/details.html',
           '/manufacturers/Estes/motors.html', '/manufacturers/Estes/motors.html?unavailable', '/manufacturers/Estes/motors.html?impulseClass=C&unavailable=true'),
  redirect('/manufacturers.shtml', '/manufacturers/'),
  redirect('/manufacturers.shtml?id=7', '/manufacturers/Estes/details.html'),
  redirect('/mfrsearch.jsp', '/manufacturers/'),
  redirect('/mfrsearch.jsp?id=7', '/manufacturers/Estes/details.html'),
  ...pages('/contributors/', `/contributors/${Contributor}/`, `/contributors/${Fred}/rockets/${Rocket}`),
  { path: `/contributors/${Fred}/`, contains: 'Versatile' },
  redirect('/contribsearch.jsp', '/contributors/'),
  redirect('/contribsearch.jsp?id=1', `/contributors/${Contributor}/`),

  // each page has one canonical address, whichever was requested
  ...Object.entries({
    '/motors/Estes/C6/': ['/motors/Estes/C6/', '/motors/Estes/C6', '/motors/Estes/C6/?from=elsewhere'],
    '/motors/AeroTech/G75J/cert.html': ['/motors/AeroTech/G75J/cert.html?from=elsewhere'],
    '/manufacturers/': ['/manufacturers', '/manufacturers/list.html'],
    '/manufacturers/Estes/details.html': ['/manufacturers/Estes%20Industries/details.html', '/manufacturers/Estes/details.html?from=elsewhere'],
    '/manufacturers/Estes/details.html?unavailable': ['/manufacturers/Estes/details.html?unavailable=true'],
    [`/simfiles/${SimFile}/`]: [`/simfiles/${SimFile}`],
    '/info/contribute.html': ['/info/contribute.html/', '/info/contribute.html?from=elsewhere'],
    '/motors/popular.html': ['/motors/popular.html?from=elsewhere'],
    '/contributors/': ['/contributors', '/contributors/?result=unknown'],
    [`/contributors/${Fred}/`]: [`/contributors/${Fred}`],
  }).flatMap(([address, paths]) => paths.map(path => ({ path, contains: canonical(address) }))),
  ...['impulseClass=H&unavailable', 'unavailable&impulseClass=H', 'unavailable=true&impulseClass=h'].map(query =>
    ({ path: `/manufacturers/Kosdon/motors.html?${query}`, contains: canonical('/manufacturers/Kosdon/motors.html?impulseClass&#x3D;H&amp;unavailable') })),
  // the list is the same without this parameter, since all of these are available
  { path: '/manufacturers/Estes/motors.html?impulseClass=C&unavailable', contains: canonical('/manufacturers/Estes/motors.html?impulseClass&#x3D;C') },
  { path: '/manufacturers/Estes/motors.html?impulseClass=C', contains: 'href="/manufacturers/Estes/motors.html?impulseClass&#x3D;C&amp;unavailable"' },

  ...pages('/motors/AeroTech/G75J/', '/motors/Estes/C6/', '/motors/AeroTech/G75J/cert.html',
           '/motors/search.html', '/motors/search.html?manufacturer=Estes&certOrg=NAR', '/motors/browser.html',
           '/motors/missingdata.html', '/motors/missingstats.html', '/motors/recent.html', '/motors/updates.html', '/motors/saved.html',
           `/motors/compare.html?motors=${Motor}&motors=${OtherMotor}`, '/motors/merge.html'),
  ...['impulseBurnTime', 'impulseAvgThrust', 'thrustCurve'].map(name =>
    download(`/motors/compare-${name}.svg?motors=${Motor}&motors=${OtherMotor}`, SVG)),
  download('/motors/AeroTech/G75J/thrustcurve.svg', SVG),
  download('/motors/AeroTech/G75J/compare.svg?stat=impulse', SVG),
  redirect('/motorsearch.jsp?id=21', '/motors/Estes/C6/'),
  redirect('/searchpage.jsp', '/motors/search.html'),
  redirect('/search.shtml', '/motors/search.html'),
  redirect('/cgi-bin/search.pl', '/motors/search.html'),
  redirect('/missingdata.jsp', '/motors/missingdata.html'),
  redirect('/missingstats.jsp', '/motors/missingstats.html'),
  redirect('/updates.jsp', '/motors/updates.html'),
  redirect('/browser.shtml', '/motors/browser.html'),
  redirect('/browser.jsp', '/motors/browser.html'),
  ...pages('/motors/guide.html', '/motors/guidehelp.html'),
  ...['summary', 'top', 'plot', 'complete'].map(name => ({ path: `/motors/guide/${GuideId}/${name}.html` })),
  ...pages(`/motors/guide/${GuideId}/details/${OtherMotor}`),
  { path: `/motors/guide/${GuideId}/plot.svg`, status: 400 },
  { path: `/motors/guide/${GuideId}/plot.svg?x=Altitude&y=Unknown`, status: 400 },
  download(`/motors/guide/${GuideId}/plot.svg?x=Altitude&y=Velocity`, SVG),
  download(`/motors/guide/${GuideId}/compare/${OtherMotor}/maxAltitude.svg`, SVG),
  download(`/motors/guide/${GuideId}/spreadsheet.xlsx`, /spreadsheet/),
  download(`/motors/guide/${GuideId}/spreadsheet.csv`, CSV),
  download('/motors/guiderockets.html', ANY),
  download('/motors/guiderockets.html?bodyDiameter=1&bodyDiameterUnit=in&mmtDiameter=18&mmtDiameterUnit=mm', ANY),
  redirect('/guidehelp.shtml', '/motors/guidehelp.html'),
  redirect('/guidepage.jsp', '/motors/guide.html'),
  redirect('/motorguide.jsp', '/motors/guide.html'),

  ...pages(`/simfiles/${SimFile}/`, `/simfiles/${SimFile}/dataerrors.html`),
  download(`/simfiles/${SimFile}/graph.svg`, SVG),
  download(`/simfiles/${SimFile}/download/data.eng`, ANY),
  download(`/simfiles/${SimFile}/points/data.csv`, CSV),
  redirect('/simfilesearch.jsp?id=5', `/simfiles/${SimFile}/`),
  { path: '/graphs/simfile5_300x200lbf.png', type: SVG, to: `/simfiles/${SimFile}/graph.svg` },

  redirect(`/outbox/add/${SimFile}/`, '/outbox/'),
  ...pages('/outbox/', '/outbox.html', '/outbox/filesets/'),
  redirect('/outbox.jsp', '/outbox/'),
  redirect('/download.jsp', '/outbox/'),
  download('/outbox/download/motors.eng', /^text\/plain/),
  download('/outbox/download/motors.zip', /^application\/zip/),
  download('/outbox/set/Estes.eng', /^text\/plain/),
  download('/outbox/set/Estes.rse', XML),
  redirect(`/outbox/remove/${SimFile}/`, '/outbox/'),
  // with a RockSim file only, so there is nothing for RASP
  redirect(`/outbox/add/${RockSimFile}/`, '/outbox/'),
  download('/outbox/download/motors.rse', XML),
  ...fails(404, '/outbox/download/motors.eng'),
  redirect('/outbox/clear', '/outbox/'),
  // a file that no longer exists
  redirect(`/outbox/add/${Motor}/`, '/outbox/'),
  redirect('/outbox/clear', '/outbox/'),

  ...pages('/admin/propellants/', '/admin/cases/'),
  download('/admin/propellants/propellants.csv', CSV),
  download('/admin/propellants/guess.csv', CSV),

  ...pages('/mystuff/login.html', '/mystuff/register.html', '/mystuff/forgotpasswd.html',
           '/mystuff/resetpasswd.html', '/mystuff/deleted.html'),
  redirect('/login.jsp', '/mystuff/login.html'),
  redirect('/register.jsp', '/mystuff/register.html'),
  redirect('/forgotpasswd.jsp', '/mystuff/forgotpasswd.html'),
  redirect('/.well-known/change-password', '/mystuff/login.html'),

  // searches, by each kind of value
  ...['mfr=AeroTech', 'cert=TRA', 'designation=G75J&availability=all', 'commonName=G75', 'name=C6', 'diameter=29',
      'diameter=18&diameter=24', 'impulseClass=G', 'length=100', 'length=70&length=100', 'text=blackjack',
      'availability=OOP&type=SU', 'sparky=sparky', 'sparky=regular', 'class1=true', 'class1=false', 'hazmatExempt=true',
      'hazmatExempt=false', 'csfmApproved=true', 'csfmApproved=false', 'avgThrust=10', 'avgThrust=%3E10', 'avgThrust=%3C10',
      'avgThrust=5&avgThrust=10', 'avgThrust=none', 'flameColor=blue', 'smokeColor=black', 'mfr=Unknown', 'cert=Unknown',
      'diameter=&length=&unknown=1']
    .map(query => ({ path: `/motors/search.html?${query}`, to: /^\/motors\// })),
  ...['advanced', '1category=low', '1class=G', '1manufacturer=Estes', '1type=SU', '1diameter=0.029', '1burnTime=1',
      '1propellant=Blackjack', '1case=RMS-29/180', '1class=G&2type=reload&3diameter=0.029', 'unknown=1']
    .map(query => ({ path: `/motors/browser.html?${query}` })),
  ...pages('/motors/compare.html', '/motors/compare.html?motors=21,100', `/motors/compare.html?motors=${Motor},21`,
           `/motors/merge.html?motors=${Motor}`, `/motors/guide.html?rocket=${Rocket}`, `/simfiles/*/dataerrors.html`),
  ...['diameter=none', 'diameter=18&diameter=none', 'length=none', 'length=70&length=none', 'avgThrust=5&avgThrust=none']
    .map(query => ({ path: `/motors/search.html?${query}`, contains: 'Search Results' })),
  { path: `/motors/merge.html?submit=true&motors=${Motor}&motors=${MotorWithoutData}`, contains: 'No simulator file for H200S.' },
  ...pages('/manufacturers/Estes/details.html?unavailable=true', `/motors/guide.html?rocket=${Motor}`),
  ...['thrust', 'burn'].map(stat => download(`/motors/AeroTech/G75J/compare.svg?stat=${stat}`, SVG)),
  download('/motors/guiderockets.html?name=Alpha', ANY),
  download(`/simfiles/${SimFile}/graph.svg?width=300&height=200&unit=lbf`, SVG),
  download(`/simfiles/${SimFile}/graph.svg?unit=N`, SVG),
  { path: '/graphs/simfile5.png', type: SVG, to: `/simfiles/${SimFile}/graph.svg` },
  redirect('/cgi-bin/search.pl?manufacturer=Estes&class=C&diameter=18', '/motors/search.html'),
  redirect('/guidepage.jsp?id=1', '/motors/guide.html'),

  // records that do not exist, and invalid requests
  ...fails(404, '/unknown.html', `/simfiles/${Motor}/`, '/simfiles/unknown/', '/simfiles/unknown/graph.svg',
           '/graphs/simfileunknown.png', '/graphs/simfile999999.png', '/simfilesearch.jsp?id=999999',
           `/motors/Unknown/C6/rocket/${Rocket}/design`, `/motors/Estes/Unknown/rocket/${Rocket}/design`, '/motors/AeroTech/G75J/compare.svg', '/motors/AeroTech/G75J/compare.svg?stat=unknown',
           // too few motors with a value
           '/motors/AeroTech/G75J/compare.svg?stat=isp',
           '/motors/cert/unknown/cert.pdf', `/motors/cert/${Motor}/cert.pdf`, '/motors/merged/unknown/curve.svg',
           '/motors/AeroTech/G75J/rocket/unknown/design', `/motors/AeroTech/G75J/rocket/${Rocket}/design`,
           '/mystuff/rocket/unknown/design/rocket.ork', `/mystuff/rocket/${Rocket}/design/rocket.ork`,
           `/motors/guide/${Motor}/summary.html`, `/motors/guide/${GuideId}/details/${Contributor}`,
           `/motors/guide/${GuideId}/compare/${OtherMotor}/unknown.svg`, `/motors/guide/${GuideId}/compare/${OtherMotor}/max-altitude.svg`, '/outbox/download/motors.eng',
           '/outbox/download/motors.unknown', '/outbox/set/Estes.unknown', '/outbox/set/Unknown.eng'),
  ...fails(400, '/motors/compare-impulseBurnTime.svg', '/motors/compare-impulseAvgThrust.svg', '/motors/compare-thrustCurve.svg',
           '/motors/Kosdon/H200S/thrustcurve.svg', '/motors/%E0%A4%A/C6/'),
  redirect('/manufacturers.shtml?id=999999', '/manufacturers/'),
  redirect('/contribsearch.jsp?id=999999', '/contributors/'),
  redirect('/motorsearch.jsp?id=999999', '/motors/search.html'),
  // motors over the limit are ignored
  { path: `/motors/compare.html?${motorsQuery(100)}&motors=${OtherMotor}`, contains: 'You need at least two motors to compare.' },
  { path: `/motors/merge.html?${motorsQuery(101)}`, contains: 'You selected 100 motors to merge.' },
  { path: `/motors/merge.html?count=101&motor101=${Motor}`, contains: "You haven't selected any motors to merge." },
  redirect('/motors/Estes/Unknown/', '/motors/search.html'),
  redirect('/motors/Unknown/C6/', '/motors/search.html'),
  // a slash in the designation that is not encoded
  redirect('/motors/Estes/1/2A6', '/motors/Estes/1%2F2A6/'),
  redirect('/motors/Estes/1/2A6/', '/motors/Estes/1%2F2A6/'),
  redirect('/motors/AeroTech/F20W/L/', '/motors/AeroTech/F20W%2FL/'),
  { path: '/motors/Estes/1/2A6/thrustcurve.svg', type: SVG, to: '/motors/Estes/1%2F2A6/thrustcurve.svg' },
  ...fails(404, '/motors/Estes/1/unknown/', '/motors/Unknown/1/2A6/'),
  redirect('/manufacturers/Unknown/details.html', '/manufacturers/'),
  redirect('/manufacturers/Unknown/motors.html', '/manufacturers/'),
  ...['unknown', Motor].map(id => ({ path: `/contributors/${id}/`, to: '/contributors/', contains: 'Contributor not found' })),
  redirect(`/contributors/${Fred}/rockets/${Motor}`, '/contributors/'),
  redirect('/contributors/unknown/rockets/unknown', '/contributors/'),
  redirect('/motors/guide/unknown/summary.html', '/motors/guide.html'),
  redirect('/motorsearch.jsp', '/motors/search.html'),
  redirect('/admin/certorgs/', '/mystuff/login.html'),
  redirect('/mystuff/profile.html', '/mystuff/login.html'),
  fails(404, '/simfilesearch.jsp')[0],

  // forms
  post('/motors/search.html', { manufacturer: 'Estes' }),
  post('/motors/compare.html', { motors: `${Motor},${OtherMotor}` }),
  post('/motors/merge.html', {}),
  post('/motors/merge.html', { motor1: Motor, count1: '2', offset1: '0.5', motor2: OtherMotor }),
  post('/motors/merge.html', { motors: Contributor }),
  post('/motors/guide.html', {}),
  post('/motors/guide.html', { rocket: Contributor }),
  post('/motors/guide.html', { rocket: RocketWithAdapters, class: 'C', type: 'SU', manufacturer: Estes },
       /^\/motors\/guide\/[0-9a-f]{24}\/summary\.html$/),
  post('/motors/guide.html', { rocket: RocketWithAdapters, classes: 'C', types: 'SU', manufacturers: Estes },
       /^\/motors\/guide\/[0-9a-f]{24}\/summary\.html$/),
  post('/mystuff/login.html', { username: 'nobody@example.com', password: 'wrong' }),
  { path: '/mystuff/register.html', form: { name: 'Smoke Test', email: DELETED_USER_EMAIL, password: '1234', password2: '1234' }, contains: 'address is reserved' },
  // invalid, so no account is added
  post('/mystuff/register.html', { name: '', email: '', password: '' }),
  post('/mystuff/register.html', { name: 'Smoke Test', email: 'smoke@example.com', password: 'one', password2: 'two' }),
  // an address without an account, so nothing is sent
  post('/mystuff/forgotpasswd.html', { username: 'nobody@example.com' }),
  post('/mystuff/resetpasswd.html', { token: 'unknown' }),
];

const guideRocket = {
  name: 'Smoke', bodyDiameterM: 0.0248, weightKg: 0.085, mmtDiameterMm: 18, mmtLengthMm: 70, cd: 0.6, guideLengthM: 1,
};

const apiLoads: Load[] = [
  ...['openapi', 'swagger'].flatMap(spec => [
    ...['', '?pretty'].map(query => download(`/api/v1/${spec}.json${query}`, JSON_TYPE)),
    download(`/api/v1/${spec}.yml`, ANY),
  ]),
  ...['json', 'xml'].flatMap(format => [
    download(`/api/v1/metadata.${format}`, ANY),
    download(`/api/v1/metadata.${format}?manufacturer=Estes`, ANY),
    download(`/api/v1/search.${format}?manufacturer=Estes&maxResults=2`, ANY),
    download(`/api/v1/download.${format}?motorId=${Motor}`, ANY),
    download(`/api/v1/download.${format}?motorId=${Motor}&data=samples`, ANY),
    download(`/api/v1/getrockets.${format}?username=flier.fred@gmail.com`, ANY),
    { path: `/api/v1/getrockets.${format}`, status: 401 },
    { path: `/api/v1/getrockets.${format}?username=nobody@example.com`, status: 401 },
    download(`/api/v1/metadata.${format}?availability=available`, ANY),
    { path: `/api/v1/search.${format}?manufacturer=Unknown`, status: 400 },
    { path: `/api/v1/download.${format}?motorId=${Motor}&data=unknown`, status: 400 },
    { path: `/api/v1/motorguide.${format}`, status: 400 },
  ]),
  ...[['metadata', { manufacturer: 'Estes' }],
      ['search', { manufacturer: 'Estes', maxResults: 2 }],
      ['download', { motorId: Motor, data: 'both' }],
      ['getrockets', { username: 'flier.fred@gmail.com', password: 'secret' }],
      ['motorguide', { rocket: guideRocket, maxResults: 2 }]]
    .map(([name, data]) => ({ path: `/api/v1/${name}.json`, data, type: JSON_TYPE })),
  ...[['metadata', '<manufacturer>Estes</manufacturer>'],
      ['search', '<manufacturer>Estes</manufacturer>'],
      ['download', '<motor-ids><id>100</id></motor-ids><data>samples</data>'],
      ['getrockets', '<username>flier.fred@gmail.com</username><password>secret</password>']]
    .flatMap(([name, content]) => ['/api/v1/NAME.xml', '/servlets/NAME'].map(path => (
      { path: path.replace('NAME', name), data: `<${name}-request>${content}</${name}-request>`, type: XML }))),
  ...['/api/v1/motorguide.xml', '/servlets/motorguide'].map(path => (
    { path, data: '<motorguide-request><rocket><name>Empty</name></rocket></motorguide-request>', status: 400 })),
  { path: '/api/v1/saverockets.json', data: { username: 'nobody@example.com', password: 'wrong', rockets: [] }, status: 401 },
  { path: '/api/v1/saverockets.xml', data: '<saverockets-request></saverockets-request>', status: 401 },
  { path: '/api/v1/search.json', data: '{ invalid', status: 400 },
  { path: '/api/v1/search.xml', data: '<invalid', status: 400 },
];

const flierLoads: Load[] = [
  ...pages('/mystuff/favorites.html', '/mystuff/rockets.html', '/mystuff/publicrockets.html',
           '/mystuff/publicrockets.html?bodyDiameter=1&bodyDiameterUnit=in&mmtDiameter=18&mmtDiameterUnit=mm',
           `/mystuff/rocket/${Rocket}/`, `/mystuff/rocket/${Rocket}/edit.html`, `/mystuff/rocket/${Rocket}/copy.html`,
           `/motors/Estes/C6/rocket/${Rocket}`, '/mystuff/preferences.html', '/mystuff/prefs.html',
           '/mystuff/profile.html', '/mystuff/delete.html',
           `/notes/motor/${Motor}/add.html`, `/notes/simfile/${SimFile}/add.html`,
           `/simfiles/${Motor}/create.html`),
  redirect('/mystuff/removefavorite.html', '/mystuff/favorites.html'),
  redirect('/updaterocket.jsp', '/mystuff/rockets.html'),
  redirect('/updaterocket.jsp?id=999999', '/mystuff/rockets.html'),
  ...pages('/motors/guide.html', `/motors/guide.html?rocket=${Rocket}`, '/mystuff/publicrockets.html?name=Alpha'),
  download('/api/v1/getrockets.json', JSON_TYPE),
  ...['unknown', Motor].flatMap(id => ['', 'edit.html', 'copy.html', 'delete.html'].map(file =>
    redirect(`/mystuff/rocket/${id}/${file}`, file === 'edit.html' && id === 'unknown' ? `/mystuff/rocket/${id}/${file}` : '/mystuff/rockets.html'))),
  ...fails(404, '/motors/Estes/C6/rocket/unknown', `/motors/Estes/C6/rocket/${Motor}`, '/mystuff/addfavorite.html',
           '/notes/motor/unknown/add.html', '/notes/motor/unknown/edit.html', `/notes/motor/${Motor}/edit.html`,
           '/notes/simfile/unknown/add.html', '/notes/simfile/unknown/edit.html', `/notes/simfile/${Motor}/edit.html`,
           `/simfiles/${SimFile}/create.html`, `/simfiles/${Motor}/edit.html`, `/simfiles/${Motor}/delete.html`),
  ...fails(404, '/simfiles/unknown/edit.html', '/simfiles/unknown/delete.html'),
  { path: `/simfiles/${Motor}/edit.html`, form: {}, status: 404 },
  // someone else's records
  { path: `/simfiles/${SimFile}/edit.html`, form: {}, status: 403 },
  ...fails(403, '/admin/certorgs/', `/simfiles/${SimFile}/delete.html`),
  ...fails(401, `/notes/motor/${MotorNote}/delete.html`, `/notes/simfile/${SimFileNote}/delete.html`),
  // the address has not been verified
  post(`/notes/motor/${Motor}/add.html`, { subject: 'smoke', content: 'smoke' }, '/mystuff/profile.html'),
  redirect('/updatecontrib.jsp', '/mystuff/profile.html'),
  redirect('/mystuff/logout.html', '/'),
];

const adminLoads: Load[] = [
  { path: '/admin/certorgs/new', missing: ['Motors'] },
  ...pages('/admin/certorgs/', '/admin/certorgs/56a409280002f60000000001',
           '/admin/certdocs/', '/admin/notes/', '/admin/contributors/delete.html',
           '/manufacturers/Estes/edit.html', '/motors/Estes/C6/edit.html', '/motors/Estes/C6/addcert.html',
           `/notes/motor/${MotorNote}/edit.html`, `/notes/simfile/${SimFileNote}/edit.html`,
           `/simfiles/${SimFile}/edit.html`, '/manufacturers/new/edit.html', '/motors/-/new/edit.html',
           '/motors/Estes/new/edit.html'),
  redirect('/motors/Unknown/new/edit.html', '/manufacturers/'),
  redirect(`/admin/certorgs/${Motor}`, '/admin/certorgs/'),
];

const motorPage = '/motors/AeroTech/G75J/',
      simFilePage = `/simfiles/${SimFile}/`,
      rocketForm = { name: 'SmokeTest', bodyDiameter: '1', bodyDiameterUnit: 'in', weight: '3', weightUnit: 'oz',
                     mmtDiameter: '18', mmtDiameterUnit: 'mm', mmtLength: '80', mmtLengthUnit: 'mm',
                     guideLength: '3', guideLengthUnit: 'ft', cd: '0.6' },
      adapterForm = { mmtDiameter: '13', mmtDiameterUnit: 'mm', mmtLength: '50', mmtLengthUnit: 'mm', weight: '5', weightUnit: 'g' },
      motorForm = { _manufacturer: Temp.manufacturer, _certOrg: '56a409280002f60000000001', commonName: 'C6', type: 'SU',
                    delays: '3,5', certDate: '2020-01-02', diameter: '18', length: '70', avgThrust: '6', maxThrust: '14',
                    totalImpulse: '9', burnTime: '1.8', totalWeight: '24', propellantWeight: '11', burnoutWeight: '12', oxidizerVolume: '90', nozzleThroatDiameter: '1.5', nozzleExitDiameter: '3.5',
                    isp: '', caseInfo: '', sparky: 'on', 'hazmatExempt-present': 'true', availability: 'OOP' },
      pdf = { name: 'smoke.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 smoke') },
      rocketEdit = `/mystuff/rocket/${Temp.rocket}/edit.html`,
      manufacturerEdit = `/manufacturers/${Temp.manufacturer}/edit.html`,
      certOrgEdit = `/admin/certorgs/${Temp.certOrg}`,
      accountDelete = '/admin/contributors/delete.html';

/** Every form that saves something, sent by a temporary account that has all permissions and is deleted at the end. */
const accountLoads: Load[] = [
  // records the sample database does not have
  ...pages('/motors/AeroTech/G75J/cert.html', `/motors/AeroTech/G75J/cert.html?added=${Temp.cert}`),
  download(`/motors/cert/${Temp.cert}/cert.pdf`, /^application\/pdf/),
  ...pages(`/mystuff/rocket/${Temp.rocket}/`, rocketEdit, `/mystuff/rocket/${Temp.rocket}/copy.html`),
  download(`/mystuff/rocket/${Temp.rocket}/design/rocket.ork`, ANY),
  download(`/motors/Estes/C6/rocket/${Temp.rocket}/design`, ANY),
  // the maker is "Estes" in the motor's data file, and would be "ES" without one
  { path: `/motors/Estes/C6/rocket/${Temp.rasaeroRocket}/design`, type: ANY, contains: 'C6  (Estes)</SustainerEngine>' },
  redirect(`/updaterocket.jsp?id=${OldRocketId}`, rocketEdit),
  { path: '/mystuff/publicrockets.html?name=Alpha', contains: 'Flier Fred' },
  { path: '/mystuff/delete.html', contains: '1 data files will be kept' },

  // profile and preferences
  post('/mystuff/preferences.html', { defaultUnits: 'in/oz', lengthUnit: 'in', volumeUnit: 'L', chooseTypes: 'SU', tablePageLen: '50' }),
  post('/mystuff/preferences.html', { chooseTypes: 'SU', tablePageLen: '50' }),
  post('/mystuff/preferences.html', { tablePageLen: 'all' }),
  post('/mystuff/profile.html', { name: '', email: 'invalid', website: 'invalid', password: '' }),
  post('/mystuff/profile.html', { password: 'one', password2: 'two' }),
  post('/mystuff/profile.html', { name: 'Smoke Tester', organization: 'Smoke', website: 'http://example.com/', password: 'secret', password2: 'secret' }),
  post('/mystuff/profile.html', { organization: '', website: '' }),
  post('/mystuff/profile.html', {}),
  post('/mystuff/profile.html', { email: 'flier.fred@gmail.com' }),
  { path: '/mystuff/profile.html', form: { email: DELETED_USER_EMAIL }, contains: 'address is reserved' },
  post('/mystuff/profile.html', { email: 'changed.' + TempEmail.account, showEmail: 'on' }),
  // with the right token nothing is sent
  redirect('/mystuff/verify.html?t=smoke-verify', '/mystuff/profile.html'),

  // favorites
  post('/mystuff/addfavorite.html', { motor: Motor }, '/mystuff/favorites.html'),
  redirect(`/mystuff/addfavorite.html?motor=${Motor}`, '/mystuff/favorites.html'),
  { path: motorPage, contains: 'title="remove favorite"' },
  post('/motors/guide.html', { rocket: Temp.rocket, favoriteMotors: 'on' }, /^\/motors\/guide/),
  post('/mystuff/removefavorite.html', { motor: Motor }, '/mystuff/favorites.html'),

  // rockets
  { path: '/mystuff/rockets.html', multipart: { other: '1' } },
  { path: '/mystuff/rockets.html', multipart: { file: { name: 'bad.ork', mimeType: 'text/plain', buffer: Buffer.from('bad') } } },
  { path: '/mystuff/rockets.html', contains: 'larger than 5 MB',
    multipart: { file: { name: 'big.ork', mimeType: 'text/plain', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) } } },
  { path: '/mystuff/rockets.html', contains: 'Add Rocket',
    multipart: { file: { name: 'good.ork', mimeType: 'text/plain', buffer: Buffer.from(openRocketComplete('SmokeTest')) } } },
  post('/mystuff/rocket/new/edit.html', { name: '', website: 'invalid' }),
  { path: '/mystuff/rocket/new/edit.html', form: { ...rocketForm, designImport: 'unknown' }, contains: 'no longer held' },
  post('/mystuff/rocket/new/edit.html', rocketForm, /^\/mystuff\/rocket\/[0-9a-f]{24}\/$/),
  post(rocketEdit, { ...rocketForm, name: 'SmokeTest changed', comments: 'changed' }, `/mystuff/rocket/${Temp.rocket}/`),
  post(`/mystuff/rocket/${Temp.rocket}/adapter.html`, { mmtDiameter: 'none' }, rocketEdit),
  post(`/mystuff/rocket/${Temp.rocket}/adapter.html`, adapterForm, rocketEdit),
  post(`/mystuff/rocket/${Temp.rocket}/adapter.html`, { ...adapterForm, index: '0', weight: '6' }, rocketEdit),
  post(`/mystuff/rocket/${Temp.rocket}/adapter.html`, { index: '0', remove: '1' }, rocketEdit),
  ...['unknown', Motor].map(id => post(`/mystuff/rocket/${id}/adapter.html`, adapterForm, '/mystuff/rockets.html')),
  post(rocketEdit, { comments: '' }, `/mystuff/rocket/${Temp.rocket}/`),
  { path: '/api/v1/saverockets.json', type: JSON_TYPE, data: { username: 'changed.' + TempEmail.account, password: 'secret', rockets: [guideRocket] } },
  redirect(`/mystuff/rocket/${Temp.rocket}/delete.html`, '/mystuff/rockets.html'),

  // notes
  ...[{ kind: 'motor', parent: Motor, note: Temp.motorNote, page: motorPage },
      { kind: 'simfile', parent: SimFile, note: Temp.simFileNote, page: simFilePage }].flatMap(({ kind, parent, note, page }) => [
    ...[`/notes/${kind}/${parent}/add.html`, `/notes/${kind}/${note}/edit.html`].flatMap(path => [
      post(path, { subject: ' ', content: '' }),
      post(path, { subject: 'smoke', content: 'smoke', preview: 'true' }),
      { ...post(path, { subject: 'smoke', content: `saved by ${path}` }, page), contains: `saved by ${path}` },
    ]),
    { path: page },
    { path: '/admin/notes/' },
    { path: `/admin/notes/${kind}/${note}/approve`, form: {}, type: ANY },
    redirect(`/notes/${kind}/${note}/delete.html`, page),
    ...['approve', 'spam'].flatMap(action => [
      { path: `/admin/notes/${kind}/unknown/${action}`, form: {}, status: 400 },
      { path: `/admin/notes/${kind}/${note}/${action}`, form: {}, status: 404 },
    ]),
  ]),
  // the author has permissions
  { path: `/admin/notes/simfile/${Temp.keptNote}/spam`, form: {}, status: 403 },
  // the spammer's account goes, but the data file stays usable
  { path: `/admin/notes/motor/${Temp.spamNote}/spam`, form: {}, type: ANY, onlyOnce: 'the note goes before the account' },
  ...pages(`/simfiles/${Temp.spamFile}/`),
  post(`/simfiles/${Temp.spamFile}/edit.html`, {}),

  // data files
  post('/simfiles/new/edit.html', { motorId: Motor, format: 'RASP', dataSource: 'user', license: 'PD', data: 'invalid' }),
  { path: '/simfiles/new/edit.html', form: { motorId: SimFile }, status: 404 },
  post(`/simfiles/${Temp.simFile}/edit.html`, {}),
  post(`/simfiles/${Temp.simFile}/edit.html`, { license: 'free' }),
  redirect(`/simfiles/${Temp.simFile}/delete.html`, '/motors/Estes/1%2F2A6/'),

  // manufacturers, certification organizations and propellants
  { ...post(manufacturerEdit, { website: 'http://example.com/', aliases: 'SmokeOne, SmokeTwo' }), contains: 'value="SmokeOne,SmokeTwo"' },
  post(manufacturerEdit, { active: 'on' }),
  post(manufacturerEdit, {}),
  post(manufacturerEdit, {}),
  post('/manufacturers/new/edit.html', { name: 'SmokeTest New', abbrev: 'SmokeTestNew' }, /^\/manufacturers\/[0-9a-f]{24}\/edit\.html$/),
  { ...post(certOrgEdit, { website: 'http://example.com/', aliases: 'SmokeOne, SmokeTwo' }), contains: 'value="SmokeOne,SmokeTwo"' },
  post(certOrgEdit, { active: 'on' }),
  post(certOrgEdit, {}),
  post('/admin/certorgs/new', { name: 'SmokeTest Org', abbrev: 'SmokeTestOrg' }, /^\/admin\/certorgs\/[0-9a-f]{24}$/),
  post(`/admin/certorgs/${Motor}`, {}, '/admin/certorgs/'),
  // what was just added can be chosen right away
  { path: '/motors/AeroTech/G75J/addcert.html', contains: 'SmokeTest Org' },
  { path: '/motors/-/new/edit.html', contains: 'SmokeTest New' },
  { path: '/admin/propellants/', form: {}, status: 400 },
  { path: '/admin/propellants/', form: { manufacturer: 'Unknown', name: 'Unknown' }, status: 400 },
  post('/admin/propellants/', { manufacturer: 'SmokeTest', name: 'Unknown' }),

  // motors
  post('/motors/SmokeTest/new/edit.html', { ...motorForm, designation: 'C6-NEW', propellantInfo: 'SmokeTest Created' },
       '/motors/SmokeTest/C6-NEW/edit.html'),
  // what was just saved can be searched for right away
  { path: '/motors/search.html', contains: 'SmokeTest Created' },
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { ...motorForm, _id: Temp.motor, propellantInfo: 'SmokeTest Saved' }),
  { path: '/motors/search.html', contains: 'SmokeTest Saved' },
  post('/admin/propellants/', { manufacturer: 'SmokeTest', name: 'SmokeTest Saved', flameColor: 'smoky-flame' }),
  { path: '/motors/search.html', contains: 'smoky-flame' },
  post('/admin/propellants/', { manufacturer: 'SmokeTest', name: 'SmokeTest Saved' }),
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { _id: Temp.motor, certDate: '', maxThrust: '', totalWeight: '', burnoutWeight: '', oxidizerVolume: '', nozzleThroatDiameter: '', nozzleExitDiameter: '', sparky: 'false' }),
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { _id: Temp.motor }),
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { _id: SimFile }, '/motors/search.html'),
  // now the only sparky motor, and a search with one result goes to it
  ...['true', 'sparky'].map(value => redirect(`/motors/search.html?sparky=${value}&availability=all`, '/motors/SmokeTest/C6-NEW/')),
  { path: '/api/v1/search.json?sparky=true', type: JSON_TYPE, contains: 'C6-NEW' },
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { _id: Temp.motor, _relatedMfr: Estes, altDesignation: 'SMOKE/C6' }),
  { path: '/motors/SmokeTest/C6-SMOKE/', contains: 'Estes Industries</a>' },
  { path: '/manufacturers/Estes/motors.html?unavailable', contains: 'href="/motors/SmokeTest/C6-SMOKE/"' },
  { path: '/motors/SmokeTest/SMOKE%2FC6/', contains: canonical('/motors/SmokeTest/C6-SMOKE/') },
  { path: '/motors/SmokeTest/SMOKE%2FC6/cert.html', contains: canonical('/motors/SmokeTest/C6-SMOKE/cert.html') },
  // an inactive manufacturer's page is the same with this parameter
  { path: '/manufacturers/SmokeTest/details.html?unavailable', contains: canonical('/manufacturers/SmokeTest/details.html') },
  // links naming the related manufacturer go to the motor under its own
  redirect('/motors/Estes/C6-SMOKE/', '/motors/SmokeTest/C6-SMOKE/'),
  redirect('/motors/Estes/C6-SMOKE/cert.html', '/motors/SmokeTest/C6-SMOKE/cert.html'),
  redirect('/motors/Estes/SMOKE/C6/', '/motors/SmokeTest/C6-SMOKE/'),
  redirect('/motors/Estes/SMOKE/C6/cert.html', '/motors/SmokeTest/C6-SMOKE/cert.html'),
  post('/motors/SmokeTest/C6-SMOKE/edit.html', { _id: Temp.motor, _certOrg: Temp.uncertified }),
  { path: '/motors/SmokeTest/C6-SMOKE/', contains: '<a href="/info/certification.html#uncertified">Uncertified</a>' },
  { path: '/motors/search.html?mfr=SmokeTest&availability=all', contains: 'C6-SMOKE' },
  ...pages('/manufacturers/SmokeTest/details.html'),
  { path: '/motors/SmokeTest/C6-SMOKE/addcert.html', multipart: { certOrg: 'unknown' } },
  { path: '/motors/SmokeTest/C6-SMOKE/addcert.html', multipart: { certOrg: '56a409280002f60000000001', certDate: '2020-01-02', file: pdf },
    to: '/motors/SmokeTest/C6-SMOKE/cert.html' },

  // deleting other accounts
  post(accountDelete, { email: 'invalid' }),
  { path: accountDelete, form: { email: DELETED_USER_EMAIL }, contains: 'cannot be deleted' },
  post(accountDelete, { email: 'changed.' + TempEmail.account }),
  post(accountDelete, { email: TempEmail.closed }),
  post(accountDelete, { email: TempEmail.closed, confirmEmail: 'wrong@example.com' }),
  post(accountDelete, { email: TempEmail.closed, confirmEmail: TempEmail.closed }),

  // password reset, which also logs in
  redirect('/mystuff/logout.html', '/'),
  ...pages('/mystuff/resetpasswd.html?t=smoke-reset'),
  post('/mystuff/resetpasswd.html', { token: 'smoke-reset', password: '' }),
  post('/mystuff/resetpasswd.html', { token: 'smoke-reset', password: 'one', password2: 'two' }),
  post('/mystuff/resetpasswd.html', { token: 'smoke-reset', password: 'secret2', password2: 'secret2' }, '/mystuff/profile.html'),

  // deleting this account
  post('/mystuff/delete.html', { password: '' }),
  post('/mystuff/delete.html', { password: 'wrong' }),
  post('/mystuff/delete.html', { password: 'secret2' }, '/mystuff/deleted.html'),
  redirect('/mystuff/profile.html', '/mystuff/login.html'),
];

const popularPage = '/motors/popular.html';

/** Routes that are not loaded, with the reason. */
const notLoaded: Record<string, string> = {
  '/admin/certdocs/loadlinks.html': 'downloads from other sites and saves what it finds',
};

const exactly = (text: string) => new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');

/** Put the IDs found by the test in place of their stand-ins. */
const resolve = (url: string, ids: Record<string, string>) =>
  Object.entries(ids).reduce((u, [name, id]) => u.replace(name, id), url);

/** Status when one of these operations fails, if not 500. */
const statusOnFailure: Record<string, number> = {
  // reported as an invalid rocket
  'API Rocket.save': 400,
};

/**
 * Operations that each test has to make fail in the failures project, by model. Without this, the project would
 * pass if spec/support/faults.js no longer reached some of them, such as after upgrading Mongoose.
 */
const operationsToFail: Record<string, Record<string, string>> = {
  'pages for visitors': {
    Contributor: 'find findOne',
    GuideResult: 'findOne save',
    Manufacturer: 'find findOne',
    Motor: 'countDocuments find findOne populate',
    MotorCert: 'countDocuments find findOne',
    MotorNote: 'find',
    MotorView: 'save',
    PropellantInfo: 'find',
    Rocket: 'find findOne',
    SearchLog: 'save',
    SimFile: 'cursor distinct find findOne populate',
    SimFileNote: 'find',
  },
  'pages for a logged-in flier': {
    FavoriteMotor: 'find',
    Manufacturer: 'findOne',
    Motor: 'find findOne',
    MotorCert: 'countDocuments',
    MotorNote: 'countDocuments findOne',
    MotorView: 'find',
    Rocket: 'countDocuments deleteMany find findOne',
    SimFile: 'countDocuments find findOne',
    SimFileNote: 'countDocuments findOne',
  },
  'pages for an administrator': {
    CertOrg: 'find findOne',
    Manufacturer: 'find findOne',
    Motor: 'countDocuments findOne populate',
    MotorCert: 'countDocuments',
    MotorNote: 'find findOne',
    SimFile: 'findOne',
    SimFileNote: 'find findOne',
  },
  API: {
    ApiError: 'save',
    Contributor: 'findOne',
    IntIdMap: 'find findOne',
    Motor: 'countDocuments find',
    Rocket: 'find',
    SimFile: 'find',
  },
  'pages and forms that change data': {
    CertOrg: 'find findOne save',
    Contributor: 'deleteOne find findOne save',
    FavoriteMotor: 'deleteMany find findOne save',
    GuideResult: 'deleteMany findOne save',
    Manufacturer: 'find findOne save',
    Motor: 'countDocuments find findOne populate save',
    MotorCert: 'countDocuments find findOne save updateMany',
    MotorNote: 'countDocuments deleteOne find findOne save updateMany updateOne',
    MotorView: 'save updateMany',
    PropellantInfo: 'deleteMany find findOneAndUpdate',
    Rocket: 'countDocuments deleteMany find findOne save',
    RocketImport: 'save',
    SimFile: 'countDocuments deleteOne find findOne populate save updateMany',
    SimFileNote: 'countDocuments deleteOne find findOne save updateMany updateOne',
  },
  'popular motors': {
    Motor: 'cursor find',
    MotorRanking: 'findOne save',
    MotorView: 'cursor findOne',
  },
};

/** Operations that have failed so far in the current test. */
const failedOperations = new Set<string>();

/**
 * Operations whose failure the page carries on without: counting views for the popular motors and keeping the
 * search and API error logs.
 */
const OptionalOperations = new Set(['MotorView.save', 'SearchLog.save', 'ApiError.save']);

/**
 * Send a request and return the response, in the failures project only once each database operation it makes has
 * failed in turn.
 * Redirects are followed separately, so that a form that was saved is not sent again.
 */
async function sendWithFailures(request: APIRequestContext, load: Load, url: string) {
  const { form, multipart, data } = load;
  const send = (headers: Record<string, string>) => isPost(load)
    ? request.post(url, { form, multipart, data, headers, maxRedirects: 0 })
    : request.get(url, { headers, maxRedirects: 0 });
  if (test.info().project.name !== 'failures' || load.onlyOnce != null)
    return follow(await send({}));

  for (let nth = 1; ; nth++) {
    const response = await send({ 'x-fail-query': String(nth) });
    const operation = response.headers()['x-failed-query'];
    if (operation == null)
      return follow(response);
    failedOperations.add(operation);
    const what = `when ${operation} (operation ${nth}) fails in ${url}`;
    const isAPI = /^\/(api|servlets)\//.test(url);
    if (OptionalOperations.has(operation)) {
      // the response is what it would have been, including an error status the load expects
      if (load.status != null && load.status >= 400)
        expect.soft(response.status(), `status ${what}`).toBe(load.status);
      else
        expect.soft(response.status(), `status ${what}`).toBeLessThan(400);
      continue;
    }
    expect.soft(response.status(), `status ${what}`).toBe(statusOnFailure[`${isAPI ? 'API ' : ''}${operation}`] ?? 500);
    const text = await response.text();
    if (isAPI) {
      // the failure is only logged, not shown to the caller
      expect.soft(text, `text ${what}`).toContain('Internal server error.');
      expect.soft(text, `text ${what}`).not.toMatch(/Injected|\bat .*\.js:/);
      expect.soft(response.headers()['content-type'], `type ${what}`).toMatch(/\.json/.test(url) ? JSON_TYPE : XML);
    } else
      expect.soft(text, `text ${what}`).toContain('Injected database failure');
  }

  async function follow(response: APIResponse) {
    const { location } = response.headers();
    return location == null ? response : request.get(new URL(location, response.url()).href);
  }
}

/** Load in order, since some pages depend on the session, reporting every failure rather than just the first. */
async function loadAll(request: APIRequestContext, loads: Load[], ids: Record<string, string> = {}) {
  for (const load of loads) {
    const url = resolve(load.path, ids);
    await test.step(url, async () => {
      const response = await sendWithFailures(request, load, url);
      const status = load.status ?? 200;
      expect.soft(response.status(), `status of ${url}`).toBe(status);
      expect.soft(new URL(response.url()).pathname, `final path of ${url}`)
        .toMatch(load.to instanceof RegExp ? load.to : exactly(resolve(load.to ?? load.path, ids).replace(/\?.*$/, '')));
      if (load.type == null && HTML.test(response.headers()['content-type']))
        expect.soft(await markupErrors(await response.text()), `markup of ${url}`).toEqual([]);
      if (status !== 200)
        return;
      expect.soft(response.headers()['content-type'], `type of ${url}`).toMatch(load.type ?? HTML);
      const body = await response.body();
      expect.soft(body.length, `size of ${url}`).toBeGreaterThan(0);
      if (load.contains != null)
        expect.soft(body.toString(), `text of ${url}`).toContain(load.contains);
      if (load.type == null)
        expect.soft(body.toString(), `title of ${url}`).toMatch(/<title>[^<]*ThrustCurve[^<]*<\/title>/);
    });
  }
}

/** What some of the sample records do not have. */
const OptionalValues = [
  '#contributor-list Organization',
  '#manufacturer-list Web Site',
  '#result-list Max Thr',
  // the test that changes data adds a manufacturer, which the site does not have in memory
  '#motors Motor',
  // no change in rank
  ...['overall', 'model', 'MPR', 'level-1', 'level-2', 'level-3'].map(name => `#${name}-list Trend`),
  // the statistics that no motor has
  '#stat-list Minimum Value',
  'Total Weight',
  // a symbol when a data file agrees with the certified value
  'table ±',
];

/** Open the pages among these in the browser, to run their scripts and check what they show and that it fits a desktop. */
async function openPages(page: Page, loads: Load[], ids: Record<string, string> = {}) {
  // there are many, and CI is slower
  test.slow();
  for (const load of loads.filter(isPage))
    await test.step(load.path, async () => {
      // opened at the narrowest, since some pages, such as charts, set their width when they load
      await page.setViewportSize({ width: DesktopWidths[0], height: 872 });
      await openPage(page, resolve(load.path, ids));
      await expectValues(page, [...OptionalValues, ...load.missing ?? []]);
      for (const width of DesktopWidths) {
        await page.setViewportSize({ width, height: 872 });
        await expectFitsScreen(page);
      }
    });
}

/** Run the guide with a form's values, which redirects to its saved results, and return their ID. */
async function runGuide(request: APIRequestContext, form: Record<string, string>) {
  const response = await request.post('/motors/guide.html', { form });
  const id = /\/motors\/guide\/([0-9a-f]{24})\/summary\.html$/.exec(response.url())?.[1];
  expect(id, 'guide results').toBeDefined();
  return id!;
}

async function mergeMotors(request: APIRequestContext) {
  const response = await request.get(`/motors/merge.html?submit=true&motors=${Motor}&motors=${OtherMotor}`);
  const id = /\/motors\/merged\/([0-9a-f-]+)\/curve\.svg/.exec(await response.text())?.[1];
  expect(id, 'merged motors').toBeDefined();
  return id!;
}

/** Marking a note as spam says whose account goes, can be cancelled, and is not offered for an author with permissions. */
async function checkSpamLinks(page: Page) {
  await page.goto('/admin/notes/');
  await expect(page.locator(`tr[data-id="${Temp.keptNote}"]`).getByRole('link')).toHaveText(['Approve']);

  const row = page.locator(`tr[data-id="${Temp.spamNote}"]`);
  let question = '';
  page.once('dialog', dialog => {
    question = dialog.message();
    return dialog.dismiss();
  });
  await row.getByRole('link', { name: 'Spam' }).click();
  expect(question).toContain('the account of "Smoke Spammer"');
  await page.reload();
  await expect(row).toBeVisible();
}

test('only pages of this site use its login for the API', async ({ page }) => {
  await login(page, 'flier.fred@gmail.com');
  const statusFrom = async (origin?: string) =>
    (await page.request.get('/api/v1/getrockets.json', { headers: origin == null ? {} : { origin } })).status();
  expect(await statusFrom()).toBe(200);
  expect(await statusFrom(new URL(page.url()).origin)).toBe(200);
  expect(await statusFrom('https://www.example.com')).toBe(401);
  expect(await statusFrom('null')).toBe(401);
});

test.describe('smoke', () => {
  // each test sends hundreds of requests, and CI is slower
  test.describe.configure({ timeout: 120_000 });

  // these check only what the server sends, which is the same for every browser
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile);

  test.beforeEach(() => failedOperations.clear());
  test.afterEach(({}, { project, title }) => {
    if (project.name !== 'failures')
      return;
    const expected = Object.entries(operationsToFail[title] ?? {})
      .flatMap(([model, operations]) => operations.split(' ').map(operation => `${model}.${operation}`));
    expect(expected, `operations to fail in "${title}"`).not.toEqual([]);
    expect(expected.filter(operation => !failedOperations.has(operation)), 'operations that were not made to fail').toEqual([]);
  });

  test('pages for visitors', { tag: '@failures' }, async ({ request }) => {
    const guideId = await runGuide(request, { rocket: RocketWithAdapters, adapters: '0' });
    await loadAll(request, visitorLoads, { [GuideId]: guideId, [MergeId]: await mergeMotors(request) });
  });

  test('pages for a logged-in flier', { tag: '@failures' }, async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await loadAll(page.request, flierLoads);
  });

  test('pages for an administrator', { tag: '@failures' }, async ({ page }) => {
    await login(page, 'admin.adam@gmail.com');
    await loadAll(page.request, adminLoads);
  });

  test('scripts on pages for visitors', async ({ page }) => {
    const guideId = await runGuide(page.request, { rocket: RocketWithAdapters, adapters: '0' });
    await openPages(page, visitorLoads, { [GuideId]: guideId });
  });

  test('scripts on pages for a logged-in flier', async ({ page }) => {
    await login(page, 'flier.fred@gmail.com');
    await openPages(page, flierLoads);
  });

  test('scripts on pages for an administrator', async ({ page }) => {
    await login(page, 'admin.adam@gmail.com');
    await openPages(page, adminLoads);
  });

  test('only production uses Google Analytics', async ({ request }) => {
    expect(await (await request.get('/')).text()).not.toContain('googletagmanager');
  });

  test('API', { tag: '@failures' }, async ({ request }) => {
    await loadAll(request, apiLoads);
  });

  test('pages and forms that change data', { tag: ['@failures', '@changes-data'] }, async ({ page, request }) => {
    // the site keeps some lists in memory, so have it read them before the temporary records exist
    await page.request.get('/motors/search.html');
    await insertRecords();
    try {
      await login(page, TempEmail.account);
      await checkSpamLinks(page);
      const guideId = await runGuide(page.request, { rocket: Temp.rocket });
      // only the owner can see these
      await loadAll(request, fails(403, `/motors/guide/${guideId}/summary.html`, `/mystuff/rocket/${Temp.rocket}/design/rocket.ork`,
                                   `/motors/Estes/C6/rocket/${Temp.rocket}/design`));
      await loadAll(page.request, accountLoads);
    } finally {
      await removeRecords(async () => {
        await login(page, 'admin.adam@gmail.com');
        await loadAll(page.request, [post(certOrgEdit, { website: `http://example.com/${Date.now()}` })]);
      });
    }
  });

  test('popular motors', { tag: '@failures' }, async ({ page, request, playwright, baseURL }) => {
    // a new database has too few motor views to rank, so add enough, each from its own session
    const unranked = await request.get(popularPage);
    expect(unranked.status()).toBe(200);
    if (unranked.headers()['x-robots-tag'] === 'noindex') {
      expect(await unranked.text()).toContain('Not enough motors have been viewed');
      const search = await request.post('/api/v1/search.json', { data: { manufacturer: 'Estes', maxResults: 12 } });
      const motors: { designation: string }[] = (await search.json()).results;
      await Promise.all(Array.from({ length: 10 }, async () => {
        for (const { designation } of motors) {
          const visitor = await playwright.request.newContext({ baseURL });
          await visitor.get(`/motors/Estes/${encodeURIComponent(designation)}/`);
          await visitor.dispose();
        }
      }));
    }
    // nothing else is running then, and two requests that both add the day's ranking would conflict
    if (test.info().project.name === 'failures')
      await removeRankings();
    await loadAll(request, pages(popularPage));
    await openPages(page, pages(popularPage));
  });

  test('redirects to a motor keep the query', async ({ request }) => {
    const locationOf = async (url: string) => (await request.get(url, { maxRedirects: 0 })).headers().location;
    const motor = '/motors/Estes/1%2F2A6/';
    expect(await locationOf('/motors/Estes/1/2A6?source=search')).toBe(motor + '?source=search');
    expect(await locationOf('/motors/Estes/1/2A6/?source=search')).toBe(motor + '?source=search');
    expect(await locationOf('/motors/Estes/1/2A6?r=a/b')).toBe(motor + '?r=a/b');
    expect(await locationOf('/motors/Estes/1/2A6/compare.svg?stat=impulse')).toBe(motor + 'compare.svg?stat=impulse');
  });

  test('the site map lists only pages to index', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const paths = [...sitemap.matchAll(/<loc>https:\/\/www\.thrustcurve\.org([^<]*)<\/loc>/g)].map(([, path]) => path);
    expect(paths).toContain('/motors/Estes/C6/');
    expect(paths.filter(path => /\?|^\/simfiles\//.test(path))).toEqual([]);
    // the motors all have the same kind of page, so they are not each requested,
    // and popular motors are not indexed until there are enough views
    for (const path of paths.filter(path => !/^\/motors\/[^/]+\/[^/]+\/$/.test(path) && path !== popularPage)) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()['x-robots-tag'], path).toBeUndefined();
    }
  });

  test('links to forms, downloads and queries are not followed', async ({ request }) => {
    const blocked = /href="(\/notes\/|\/outbox\/add\/|\/simfiles\/[^"]*\/(create\.html|download\/|points\/)|\/motors\/(guide|browser|search)\.html\?)/;
    for (const path of ['/motors/AeroTech/G75J/', `/simfiles/${SimFile}/`, `/contributors/${Fred}/rockets/${Rocket}`]) {
      const links = (await (await request.get(path)).text()).match(/<a [^>]*>/g)!.filter(link => blocked.test(link));
      expect(links, path).not.toEqual([]);
      expect(links.filter(link => !link.includes('rel="nofollow"')), path).toEqual([]);
    }
  });

  test('images name their main address', async ({ request }) => {
    for (const [path, query, main = path] of [
      ['/motors/AeroTech/G75J/thrustcurve.svg', '?unit=N'],
      ['/motors/AeroTech/G75J/compare.svg', '?stat=impulse', '/motors/AeroTech/G75J/compare.svg?stat=totalImpulse'],
      [`/simfiles/${SimFile}/graph.svg`, '?width=300&height=200'],
    ])
      expect((await request.get(path + query)).headers().link, path).toBe(`<https://www.thrustcurve.org${main}>; rel="canonical"`);
  });

  test('API responses and pages with nothing to list are not indexed', async ({ request }) => {
    for (const path of ['/api/v1/metadata.json', '/servlets/metadata', '/manufacturers/Estes/motors.html?impulseClass=O', '/motors/Estes/C6/cert.html'])
      expect((await request.get(path)).headers()['x-robots-tag'], path).toBe('noindex');
    expect((await request.get('/manufacturers/Estes/motors.html')).headers()['x-robots-tag']).toBeUndefined();
  });

  test('search results are not indexed', async ({ request }) => {
    for (const query of ['manufacturer=Estes', 'manufacturer=Unknown'])
      expect((await request.get(`/motors/search.html?${query}`)).headers()['x-robots-tag'], query).toBe('noindex');
    expect((await request.get('/motors/search.html')).headers()['x-robots-tag']).toBeUndefined();
  });

  test('sessions are removed once they expire', async () => {
    expect(await sessionIndexes()).toContainEqual(expect.objectContaining({ key: { expires: 1 }, expireAfterSeconds: 0 }));
  });

  test('every spec fails on script errors', () => {
    const unchecked = fs.readdirSync(__dirname)
      .filter(name => name.endsWith('.spec.ts'))
      .filter(name => /import\s*\{[^}]*\btest\b[^}]*\}\s*from '@playwright\/test'/.test(fs.readFileSync(path.join(__dirname, name), 'utf8')));
    expect(unchecked, 'import test from ./helpers instead').toEqual([]);
  });

  test('every route is loaded', () => {
    const loads = [...visitorLoads, ...apiLoads, ...flierLoads, ...adminLoads, ...accountLoads, ...pages(popularPage)]
      .map(load => ({ method: isPost(load) ? 'post' : 'get', path: load.path.replace(/\?.*$/, '') }));
    const isLoaded = (method: string, route: string | RegExp, regexp: RegExp) => loads.some(load =>
      load.method === method &&
      (route instanceof RegExp || route.includes(':') ? regexp.test(load.path) : load.path === route));

    const routesDir = path.join(__dirname, '../../routes');
    const missing = fs.readdirSync(routesDir)
      .flatMap(file => require(path.join(routesDir, file)).stack ?? [])
      .filter(layer => layer.route != null)
      .flatMap(({ route, regexp }) => ['get', 'post']
        .filter(method => route.methods[method])
        .flatMap(method => [route.path].flat()
          .filter(path => !(path in notLoaded) && !isLoaded(method, path, regexp))
          .map(path => `${method} ${path}`)));
    expect(missing, 'routes to add to this file').toEqual([]);
  });
});
