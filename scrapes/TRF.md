# The Rocketry Forum

What people have asked for in the
[Thrustcurve Open Thread](https://www.rocketryforum.com/threads/thrustcurve-open-thread.164391/)
on The Rocketry Forum (TRF), and why. The tasks themselves are in [TODO.md](../TODO.md); this is the background for
choosing between them. Requests from other TRF threads are in [their own list](#other-threads-full-list).

**Covers Open Thread posts #1 (2021-02-04) through #512 (2026-12-23).** To update it, read only the newer posts.

 * `heada #153 (+2)` is the author, post number and number of likes. Likes from John (JohnCoker, the site owner) aren't
   counted.
 * Likes are a minimum measure of support: few people like posts, and a post may ask for several things.
 * "Shipped" means the thread says so.

## Motor Records

What the site stores about each motor.

**Loki nozzle data.** *Exit diameters shipped.* Loki publishes throat and exit diameters: heada #465 (+2). kjhambrick #467 and #474 posted a list
prepared with Sweeny183. mtnmanak #468 (+2) has AeroTech, Loki and some hybrid data in the MMRSim catalog and offered
either to share it or to use ThrustCurve as the main source. John is reconciling the two sets (#484). AeroTech types and
exit diameters shipped (#464).
 * OpenRocket would use this: neil_w #471 (+1).
 * CTI doesn't publish nozzle data; mtnmanak #468 (+2) is measuring motors by hand.
 * Estes nozzles make little difference to simulations: mtnmanak #476 (+1), neil_w #477 (+2).

**Nozzle throat diameter.** Simulators need the exit diameter: JoePfeiffer #481 (+1). Both matter, for different purposes:
heada #483 (+1).

**Q-Jets under one manufacturer, or a product line.** *Shipped: all are under Quest now.* Some are listed as Quest and some as AeroTech, so they can't be
filtered in or out: neil_w #189 (+3), #201, #209. jqavins #213 (+1) prefers Quest but mainly wants consistency.
smstachwick #200 prefers AeroTech, which is the current branding. John is open to a separate product-line field (#212).

**Inserted length.** Certified length includes the ejection well, so 70mm-compatible motors are listed as 81mm and
missed by a length limit: heada #26, #28. John agreed and described three possible lengths (#27). Entries are
inconsistent about it: SolarYellow #275 (+2). Certification organizations don't define length the same way:
kjhambrick #276 (+1).

**Separate entries for booster (-0) motors.** Some have much lower impulse (Estes A10-0T is 1.88 Ns, A10-3T 2.5 Ns), and
NAR lists some separately: Reynolds Slumber #225 (+1), #232 (+1), with kjhambrick #224 (+1). jqavins #228 (+3) estimated
the losses. John suggested the split (#231). NAR doesn't separate all of them, so the data is incomplete.

**Separate entries for revised motors.** Keep both versions and mark the older as outdated: jqavins #441 (+1). The case
that prompted it is the M1850W, whose mass and thrust curve changed after certification: yngvet7d0 #430.

**NAR contest status and TARC eligibility.** dhbarr #146 asked for contest status, and #149 links the NAR list, which has
a "Contest Approved" field. Neutronium95 #148 suggested TARC but thought the list might be too broad to be useful. John
said he'd add both (#150).

**"Occasional" production status.** *Shipped.* smstachwick #151. heada #153 (+2) and mtnmanak #154 (+2) argued against it. The site
once had it and dropped it because manufacturers wouldn't admit to irregular production (#152). John would reconsider
"if it seems truly valuable" (#156).

## Search and API

**Multi-select for propellant and motor type.** jqavins #99 (+2) and jmasterj #117 asked for multi-select. jmasterj #454
(+1) specifically wants everything except hybrids; OzHybrid #456 (+4) jokingly wants the reverse. Saved rockets already
have multiple types in the guide (#455).

**Range for total impulse.** jqavins #99 (+2). Ranges for diameter and thrust shipped (#119), and burn time (#510).

**Propellant column in results.** jmasterj #117: CTI designations don't show the propellant.

**Choose which columns show.** mtnmanak #59, jqavins #61, heada #503 (+1). John doubts that a preference suits different
screen sizes (#504). The latest request was about columns lost on phones, and most came back on 2026-12-15 (#509), so
check whether it's still wanted.

**"Exempt" before "hazmat".** dhbarr #146.

**AI search.** John's own idea (#259, #404); it needs protection from bots because each query costs money. mtnmanak #423
(+3) has natural-language search in the Motor Dashboard.

**Manufacturer aliases in the API.** JoePfeiffer #194 (+2), an OpenRocket developer, would use them in place of
OpenRocket's hard-coded list. John offered to add them (#196).

**API keys and rate limiting.** neilrbowen #400 (+1), during the October 2026 outages. John doesn't want to add friction
unless API traffic is a problem (#404). The traffic was mostly AI scrapers, and Cloudflare now limits everything to 10
requests in 10 seconds (#424).

No support in the thread: searching for plugged motors, a text query in API search, API v2.

## Motor Guide

**Quick entry form.** MMT count: heada #48; John agreed but wants to keep the form simple (#49). Multiple motor types:
jmasterj #454 (+1), who enters rockets by hand on a phone. John suggested a two-page form (#455), and has since pushed
people toward saved rockets and design file uploads (#491, #492).

**Fly-away rail guide mass.** Guides can add 10-20% to the mass while on the rail, and "slow off the rail" is the main
reason motors are rejected: mtnmanak #102. Buckeye #105 (+2) called it very appropriate for this site and simple to
code. jqavins #103 (+2) thought it belonged in the full simulators. The workaround is to add the mass to the rocket
(#106).

**Collapsed table of unsuccessful motors.** neil_w #50: the link to complete results is easy to miss. Buttons were added
at the top (#56), which may be enough.

**Consistent columns, and velocity and acceleration in complete results.** dhbarr #141 (+1).
*The order matches now; the two columns are still missing.* Rounding and units were
fixed (#143); the columns were left for later. The collapsed table might replace complete results and settle this.

**Two-stage rockets.** Ronz Rocketz #83 asked for staging and #90 for velocity at staging, which jqavins #92 (+1) called
essential. John likes it for choosing motors, without competing with the full simulators (#88).

**Common motors for several rockets.** DigBaddy #133, to avoid buying multi-packs that suit only one rocket. John called
it "very doable" (#139). Motor pages now show which of your rockets a motor fits (#452), which covers part of this.

**Auto-save.** neil_w #50: closing the tab loses an unsaved rocket.

**Visual styles in spreadsheets.** Not asked for directly, but mtnmanak #12 color-codes the exported sheet by hand.

## Motor Combinations

**Compare merged motors, and save them as custom motors.** SolarYellow #241 wants to compare merges; jqavins #442 wants
to overlay a merge on a single motor and suggested storing it as a "virtual motor". John had the same idea of saved
custom motors (#243).

**Run merged motors through the guide.** kjhambrick #239; jqavins #108 and #131 asked for it before merging existed. It's
handy at launches, where the full simulators aren't.

**Merges broken into stages.** mtnmanak #247. John prefers free offsets, since burns can overlap (#252), and jqavins #253
thought the full simulators do it better. mtnmanak #255 (+3) agreed these were edge cases.

**Names overlapping on compare graphs.** jqavins #501 (+4) asked for a legend. John will look into it (#502).

**Selecting motors with the full search criteria.** John noted the limitation (#303). Search selections now carry across
pages of results (#309).

## Data Files

The biggest source of complaints. Bad files change predicted rail speed and altitude, and mtnmanak #333 and #345 (+2)
raised it as a safety issue.

**Upload checks.** Nobody asked for these as such, but they would have caught most of the reported files:
 * Repeated time points made OpenRocket reject the whole CTI file: mtnmanak #134, DarthMuffin #135.
 * The RockSim file for the H180W had two points at time zero: mtnmanak #331 (+1), jmasterj #332 (+2).
 * mtnmanak #334 (+1) compared every RASP and RockSim file, then listed about 100 with critical errors (#361, #362,
   #363): mostly double entries at time zero, some with impulse far from the certified value or the wrong class.

**Cleaning up existing files.** mtnmanak #369 uploaded 63 corrected files, and John deleted 70 old ones (#375). Still
open: the rest of the critical list, plus over 400 "amber" files with smaller problems that need checking against
source data (#368).

**Batch upload.** mtnmanak #361 (+1). John's concern is files going to the wrong motor when a name is ambiguous (#364).

**Outdated flag.** John's idea (#436), so OpenRocket and downloads needn't treat old files as current. Azamiryou #439
(+4) and jqavins #441 (+1) are for it. SolarYellow #438 thinks the time is better spent elsewhere, and John worries about
upkeep and confusion (#436, #440).

**Which file is the default.** The newest file wins (#347, #436). It has been the wrong one for the H180W (#333), G78G
(sr205347d #260, kjhambrick #264 (+1)) and M1850W (yngvet7d0 #430). Newest isn't always best, but neither is closest to
certification: the M1850W changed after it was certified.

**Generating files from raw test data.** John #347 (+6) would like certification organizations to supply high-resolution
data, without luck so far.

**Matching a motor date code.** Alan15578 #207.

### Where accurate data could come from

People want files that match how motors perform now. No single source settles that:
 * Raw certification data: kjhambrick #338 has four Tripoli test sets from about 1999-2000 and offered to share them.
 * Independent static tests: the M1850W was test-fired, and the result matched a user's file better than the default
   (yngvet7d0 #430).
 * Flight data: kjhambrick #340 has three H180W flights, and earlier recorded G40W flights (#180).
 * Manufacturer curves: often newer than the certification, and TCTracer makes them easy to trace (kjhambrick #317).
 * Certification documents: real tests, but some are decades old. John updates motors when they are recertified (#185,
   #221).

Motors also vary with temperature, and "good enough for a sim" is a reasonable standard: kjhambrick #349.

## General

**Donation link.** Offered or supported by dpower #392 (+3), JTHonda #406 (+3), SolarYellow #425 (+1), soupmanrmc #426
(+1), jqavins #441 (+1) and heada #446 (+5), who suggested "buy me a coffee". Azamiryou #447 (+1) would give, but
understands the reluctance. John doesn't want to charge for community data or create obligations, and wants to see where
costs settle first (#445).

**Phone apps.** Often requested, but John would rather improve the site on phones than maintain apps (#316). The real
need is use without a connection. The old app's code is public (#219).

No support in the thread: flagging motors favorited by other users, searching other contributors. The guide results TTL,
asset versions and phone hints in TODO.md are our own.

## Loose Ends

Mentioned in the thread, but not in TODO.md:
 * John owes Steve Goodman work on a list of motor data issues (#428).
 * The simulator files for the Contrail G300 don't look right (#125).
 * R.A.T.T. appears to be out of production, and HyperTek may be too (#122, #123); see RATTworks under Motor Records in
   the other threads' list.
 * A few motors have no data files, mostly the new FAI ones (#377).

## Already Shipped

Requests that are done, so they aren't raised again:
 * Spreadsheets: type, propellant and case (#6), recovery weight (#11), minimum guide length (#15), motor length (#62)
 * Search: California (CSFM) status (#67), ranges (#119, #510), selection across pages (#309)
 * Manufacturer file sets in the Info menu (#78)
 * Merge motors (#237), with a motor picker (#256)
 * Rockets: design file upload (#450), stability check (#488)
 * Motor pages: which of your rockets fit (#452), design download with the motor installed (#463)
 * Best available delay, rejecting unsafe ones (#512)
 * Phone layouts for all the main pages (#511)

## Other Threads: Full List

Everything asked for or reported in other TRF threads, not yet pared down: some of it is done. Each item ends with its
status: **new** (not in TODO.md), **in TODO.md**, **shipped** (the thread or this file says so) or **exists**. New items
haven't been checked against the current site or database.

Posts are cited by the thread's short name, as in `Lengths: mikec #6 (+2)`:

 * Adjustable: [RFC adjustable flag](https://www.rocketryforum.com/threads/rfc-adding-adjustable-flag-to-thrustcurve-org-motor-data.193388/), Jul-Aug 2025
 * Lengths: [Openrocket Motor Lengths](https://www.rocketryforum.com/threads/openrocket-motor-lengths.190516/), Jan 2025
 * Request: "Thrustcurve Feature Request", Aug 2020 (no link saved)
 * Confusion: [Thrustcurve confusion](https://www.rocketryforum.com/threads/thrustcurve-confusion.190484/), Jan 2025
 * Clusters: [Thrustcurve and clusters](https://www.rocketryforum.com/threads/thrustcurve-and-clusters.184354/), Jan 2024
 * Compare: [Thrustcurve motor compare](https://www.rocketryforum.com/threads/thrustcurve-motor-compare.192008/), Apr-Jul 2025
 * Dashboard: [Motor Dashboard tool](https://www.rocketryforum.com/threads/motor-dashboard-tool.197810/), Jun 2026
 * Delay: [best delay](https://www.rocketryforum.com/threads/best-delay.199911/), Nov 2026
 * J1026: [Rocksim J1026 Problem](https://www.rocketryforum.com/threads/rocksim-j1026-problem.194357/), Sep-Oct 2025
 * Matrix: [ThrustCurve vs Aerotech Master Motor Matrix](https://www.rocketryforum.com/threads/thrustcurve-vs-aerotech-master-motor-matrix.170477/), Jan 2022
 * AT: [AT "underperforming?"](https://www.rocketryforum.com/threads/at-underperforming.197091/), Apr 2026
 * NAR: [NAR S&T Estes Motor Performance update](https://www.rocketryforum.com/threads/nar-s-t-estes-motor-performance-update-august-12-2026.198825/), Sep-Oct 2026
 * Reverse: "motor selection in reverse", Sep 2026 (no link saved)
 * Phone: [HELP, new phone and no more rocketcalc](https://www.rocketryforum.com/threads/help-new-phone-and-no-more-rocketcalc.194073/), Sep 2025
 * MMRSim: [MMRocket Sim beta](https://www.rocketryforum.com/threads/mmrocket-sim-browser-based-rocket-simulator-beta.198622/), 2026
 * RATTworks: [RATTworks](https://www.rocketryforum.com/threads/rattworks.193372/), Jul 2025
 * G42: [Aerotech G42 thrustcurve](https://www.rocketryforum.com/threads/aerotech-g42-thrustcurve.162065/), Oct 2020
 * Weights: [W errors in Thrustcurve Motor Guide](https://www.rocketryforum.com/threads/w-errors-in-thrustcurve-motor-guide.128877/), Sep 2015

MMRSim was only searched for mentions of ThrustCurve. A few posts in Delay, J1026, NAR, Clusters, RATTworks and G42
weren't read; they were mostly off the subject. Only searches of thread titles and the most recent results were followed
up, so there may be older threads.

### Motor Records

 * **Flag for adjustable delays.** Adjustable: Andrew Bullock #1 (+2), Tractionengines #17 (+2), JoePfeiffer #18 (+2).
   John added it to the site and API (#20) and set it for AeroTech (#21). *Shipped.*
 * **Correct delay lists for adjustable motors.** Some lists are wrong or incomplete: the AeroTech H128 is listed in
   4-second steps, but the tool cuts 2. Student competitions rely on them. Adjustable: Art Upton #2 (+1). List every delay
   the manufacturer's tool can set and fix plugged motors: Andrew Bullock #9. John asked whether adjustable motors
   should list delays at all (#19). *New.*
 * **Removable ejection charge flag.** Adjustable: Andrew Bullock #9. *New.*
 * **Consistent designations.** Adjustable: Andrew Bullock #4. John is willing (#7). *New.*
 * **Consistent motor length.** Entries differ in which parts they include. Lengths: jmasterj #2 (+4), bad_idea #3 (+5),
   mikec #6 (+2) and #8 (+1). *New.*
 * **Inserted length.** The Quest C12 and D12 are 79mm long, so a 70mm mount misses them although they fit. Request:
   DaHabes #6. John wanted this but had no source for the data (#9). Some TMT letters give the length outside the
   mount: Lengths: mikec #6 (+2). *In TODO.md.*
 * **Nozzle exit diameter.** Needed for accurate altitudes at high Mach numbers. J1026: Chuck Rogers #11 (+5).
   *AeroTech and Loki shipped; others in TODO.md.*
 * **Certification history and dates.** Keep the values from every certification, not just the latest. NAR: 5x7 #4 (+1),
   BEC #5 (+5). The motor page showed no certification date: Matrix: Dane Ronnow #4. *New; "motors revised by the
   manufacturer" in TODO.md is related.*
 * **Check certified values against the data files automatically.** The G40 page disagreed with its own graph. Matrix:
   Dane Ronnow #4, heada #5 (+1) and #11 (+1). John fixed the G40 (#19). The automatic check is our idea, not a
   request. *New.*
 * **Fill in missing weights.** Nearly half the AeroTech 29mm reloads got the guide's "W" warning. Weights: Buckeye #1.
   John posted a list of motors without weights (#5). *Not in TODO.md; from 2015, so check how many are left.*
 * **Sparky motors.** Dashboard: mtnmanak #1 (+4) marks them. *New.*
 * **RATTworks is out of production.** RATTworks: John #1 (+2) planned to mark all its motors. *Check.*
 * **HyperTek may still make a batch of reloads each year.** RATTworks: drewnickel #7; pugachu #5 doubts it.
   *"Occasional" status shipped.*

### Search and API

 * **Multi-select filters.** Dashboard: mtnmanak #1 (+4) built a separate tool with these. *In TODO.md for propellant and
   motor type only; manufacturer, class and diameter would be new.*
 * **Export search results as CSV.** Dashboard: mtnmanak #1 (+4) has it. *New.*
 * **Selections lost between pages of results.** Compare: tfish #1. *Shipped.*
 * **Compare checkboxes missing on phones.** The search results were cut off after Impulse. Compare: Azamiryou #5 (+1).
   *Probably shipped with the phone layouts; check.*

### Motor Guide

 * **Clearer motor length field.** rsbhunter #1 entered the 120 and 180 from motor case names, which are impulses, and got
   no results. Others explained that it is the maximum length: Confusion: David_Stack #2 (+2), heada #5 (+5). *New.*
 * **Help when no motors work.** The same poster didn't know about the "Complete" button. Confusion: rsbhunter #4.
   *The collapsed table of unsuccessful motors is in TODO.md; a message is new.*
 * **Finding the cluster setting.** Clusters: Fireball #1 (+1). It is only on saved rockets and can't mix motors:
   mtnmanak #2. *In TODO.md: MMT count on the quick form, mixed clusters.*
 * **Two-stage rockets.** The one gap in using saved rockets at the field. Phone: heada #6. *In TODO.md.*
 * **A few more fields, for better results without a design file.** MMRSim: mtnmanak #150. *New.*
 * **Let the user enter the delay.** Adjustable: OzHybrid #8 and #13 (+1). *New; the best available delay has shipped.*
 * **Long results.** A beginner got 4 pages and had to narrow by manufacturer. Delay: Art Upton #5 (+5). *New, minor.*
 * **Acceleration in Gs.** Request: o1d_dude #2 and #5. *Exists, in preferences (John #8).*
 * **Confirm before deleting a rocket.** Request: o1d_dude #1. *Shipped (John #8).*
 * **Design file upload and MMRocket Sim link.** MMRSim: John #140, #144, #151. *Upload shipped.*

### Choosing a Rocket for a Motor

 * **Which rocket suits this motor?** Reverse: roymondo #1. John's "Works with your rocket" idea (#17, +4) is on the motor
   pages now. *Shipped.*
 * **Maximum liftoff weight on motor pages,** at 3:1 and 5:1 thrust to weight. Reverse: mtnmanak #4 (+3) has a chart.
   *New.*
 * **Altitude chart for a motor, by rocket weight and diameter,** like the old Estes TR-10 report. Reverse: Art Upton #8
   (+1), #11 and #25 (+1), Reynolds Slumber #20 (+2), shockie #24. *New.*
 * **Availability by region.** The original poster was in the UK, where supply is patchy. Reverse: roymondo #1. *New.*

### Data Files

 * **Which file to use?** Many motors have 2 or 3 very different files. AT: Art Upton #2 (+1). In MMRSim, the file order on
   the site changed the results: drewnickel #147. MMRSim picks the file closest to the certified impulse, then to the
   catalog weights. *In TODO.md, as the default data file.*
 * **Hybrid files leave out the nitrous.** About half use only the fuel grain as the propellant mass, and none has the CG
   moving as the tank drains. MMRSim: drewnickel #129 (+1) attached a corrected RATTworks K240 file. *New.*
 * **Placeholder values in RockSim files.** Of 1,275 files, 1,274 have an exit diameter of zero and none has a CG that
   varies. MMRSim: mtnmanak #127. *New.*
 * **Repeated time points.** The CTI L1115 file crashed MMRSim (#39). *The upload form warns about these.*
 * **Explain who makes data files, and how to make one.** Nobody in the thread was sure. G42: neil_w #6;
   dhbarr #8 and John #12 pointed to TCTracer. *New.*
 * **Clearer "Report incorrect info" wording,** as opposed to notes. Matrix: John #20 (+2) invited suggestions. *New.*
 * **Thrust curves from flight data.** AltimeterCloud derives them. NAR: neilrbowen #55 (+1) and #62 (+2). *New, as a
   possible source.*

How accurate can a file be? Nozzle erosion alone changes impulse by up to 10%: AT: jsdemar #22 (+9). Art Upton quotes the
NFPA 1125 tolerances in #11 (+1) and #12 (+1).

### Motors to Check

 * **Estes 18mm: leave alone for now.** NAR's retests lowered 1/2A6, A8, B4, B6 and C6 (C6 from 8.82 to 6.93 Ns): NAR:
   Initiator001 #1 (+8). Then the NAR S&T chairman reported 8.72 Ns from the latest C6 batch, and was still working out
   whether the motors or the test equipment caused the low result: Johnly #65 (+8).
 * AeroTech K250: 2353 Ns here, 2500 on AeroTech's site, 2553 in OpenRocket. AT: RickyGene #25.
 * AeroTech F51: the file is 5-10% off the certified impulse. AT: boatgeek #26.
 * AeroTech K805G: the file puts the CG at 853mm on a 400mm motor. MMRSim: mtnmanak #127.
 * AeroTech K62N: MMRSim corrected its length. MMRSim: drewnickel #147.
 * AeroTech M2700W: the certified length matches nothing on AeroTech's drawing. Lengths: kjhambrick #7.
 * Hypertek L625FX: its files disagree on loaded weight, 5706g or 5116g. MMRSim: drewnickel #147.
 * Loki J1026: the RockSim file says 975 N average, 1026-1040 elsewhere: J1026: atestani #1. Listed at 41.3 oz, but
   atestani #22 weighed one at 39.7 oz.
 * CTI G150: has an odd 11-second delay. Adjustable: Art Upton #2 (+1).

### General

 * **Offline use at the field.** Phone: OzHybrid #8 asked; tim cubbedge #11 and chrocket #12 said it doesn't work. MMRSim
   runs offline in the browser: mtnmanak #127. *New.*
