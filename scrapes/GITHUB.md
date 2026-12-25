# GitHub Issues

What people have said about ThrustCurve in the issues of other projects on GitHub, mostly programs that use its data.
Unlike [TRF.md](TRF.md) and [YORF.md](YORF.md), most of it is about errors in the data. The tasks are in
[TODO.md](../TODO.md).

**Covers a search for "thrustcurve" on 2026-12-25:** 544 issues and pull requests, chosen by title. About 75 were
opened, some only in part; the rest are mostly passing mentions. This site's own issues aren't covered.

**Data errors were checked against the live site the same day:** all 1,944 data files, read with this site's own parser
and compared with their motor's record (1,157 motors). Weights were not checked against certification documents, except
where a source is named.

Short names: OR is [openrocket/openrocket](https://github.com/openrocket/openrocket/issues), HPR is
[nrdptel/fusionspace-eridanus](https://github.com/nrdptel/fusionspace-eridanus/issues), a simulator whose author has
audited the whole catalog.

## Data to Fix

**Files that hold another motor's data.** The same mistake was reported for the Cesaroni 229H255-14A and fixed in
October 2026 ([OR 2348](https://github.com/openrocket/openrocket/issues/2348)). Three more turned up:
 * [Cesaroni 216H118-12A, RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000606/): it is the G118 file,
   down to the name inside (159 Ns, listed 216).
 * [AMW 1109J440-P, RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e900000005eb/): right weights, but the
   curve is the Cesaroni J530's, point for point.
 * [RATT K600TR-P, RASP](https://www.thrustcurve.org/simfiles/692f10f500b9e000020f7816/): a 38mm motor called "HSM" by
   "DIY", with 614 Ns; the K600 is 64mm with 2,170 Ns. Uploaded December 2025.

**Records whose propellant weight is really the weight after firing.** In each, loaded weight minus the listed propellant
gives exactly the propellant in the data files.

| Motor | Listed propellant | Loaded | In the files |
|---|--:|--:|--:|
| [Cesaroni 6026M1670-P](https://www.thrustcurve.org/motors/Cesaroni/6026M1670-P/) | 2,130g | 5,231g | 3,101g |
| [Cesaroni 7579M1520-P](https://www.thrustcurve.org/motors/Cesaroni/7579M1520-P/) | 2,981g | 6,718g | 3,737g |
| [Cesaroni 654J316-17A](https://www.thrustcurve.org/motors/Cesaroni/654J316-17A/) | 256.3g | 607.1g | 350.8g |
| [Cesaroni 56F31-12A](https://www.thrustcurve.org/motors/Cesaroni/56F31-12A/) | 70g | 102g | 32g |
| [Cesaroni 41F36-11A](https://www.thrustcurve.org/motors/Cesaroni/41F36-11A/) | 69g | 104g | 35g |

 * Don't copy the file values: they include everything that burned. HPR's
   [survey](https://github.com/nrdptel/fusionspace-eridanus/blob/main/docs/research/fetched-mass-survey.md) gives the
   Canadian certified propellant as 2,956.1g for the M1670 and 3,602g for the M1520.
 * The [Cesaroni 25E75-17A](https://www.thrustcurve.org/motors/Cesaroni/25E75-17A/) lists 104g of propellant in a 52g
   motor. Its files say 16g.
 * The [Loki K690-SF](https://www.thrustcurve.org/motors/Loki/K690-SF/) lists 1,400g of 2,400g; both files say 950g of
   1,800g. The record looks wrong, since it implies a specific impulse of only 118s.

**Files with the wrong weight.**
 * [Quest D8, RASP](https://www.thrustcurve.org/simfiles/5f4294d20002e900000006fc/): 454g loaded, ten times the 45.6g
   listed. It is the motor's only file ([HPR 1233](https://github.com/nrdptel/fusionspace-eridanus/issues/1233)).
 * [Cesaroni 273H225-14A, RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000434/): 293g, listed 193g;
   probably a typo. It is also the only file.
 * [AeroTech L339N, RASP from 2008](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000534/): 4,500g, listed
   3,210g. Its two other files give the weight after firing as the propellant.
 * Weight after firing given as propellant: Ellis J228 (both files), Cesaroni 548I242-15A and 4937L395-P, AMW N2700BB
   and N4000BB (HPR's survey and
   [HPR 576](https://github.com/nrdptel/fusionspace-eridanus/issues/576)).
 * [AeroTech H550ST, RASP](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000873/): the curve and propellant
   weight of the single-use HP-H550ST. The two may share a curve on purpose; the propellant weights differ.

**Files that look like an older or different version of the motor.** Check these before removing any.
 * [AeroTech L1500T, RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e900000003d3/): 665mm and 3,617 Ns,
   listed 443mm and 5,089 Ns.
 * [AeroTech H125W, RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000396/): 38mm and 191mm long,
   listed 29mm and 330mm.
 * [AeroTech G25W, RASP](https://www.thrustcurve.org/simfiles/5f4294d20002e900000007ea/): 152mm and 170g, listed 124mm
   and 121g.

**Delay written as a number for plugged motors.** 343 files use 1000: 311 of the 910 RockSim files, and 32 RASP files.
RockSim files have no "P", and 1000 appears to be the usual stand-in, but OpenRocket shows it as a 1,000-second delay.
 * [OR 3480](https://github.com/openrocket/openrocket/issues/3480), Nov 2026, open: rafe0921 found six in the current
   beta. JoePfeiffer traced the K695 to its RockSim file and called it a problem "with the upstream database".
 * The 32 RASP files are plainly wrong, since this site's format page says to use "P". The Estes A10 has the same problem
   with 100, in its [RASP](https://www.thrustcurve.org/simfiles/5f4294d20002e900000004e4/) and
   [RockSim](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000369/) files.
 * For the RockSim files it may be better to agree with OpenRocket that 1000 means plugged than to change 311 files.

**Delay included in the motor name.** [OR 3120](https://github.com/openrocket/openrocket/issues/3120), Apr 2026: this
listed the Estes B6 twice and left the C6 with no delays. OpenRocket now works around it, and the B6's common name has been
fixed here, but the files remain: Estes [B6-0](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000414/),
[C6-0](https://www.thrustcurve.org/simfiles/5f4294d20002e90000000833/) (also marked plugged), B4-4 and E9-0, and Quest
C6-0 and D5-0.

## Worth Considering

**Compare an upload's header with the motor's record.** The other upload checks in TODO.md are on the curve, but the header
is where most of these errors are. It would have caught the H118 and K600 files above. The J440 needs another check: a curve
already used by a different motor. *In TODO.md.*
 * Solid motors with a file more than 5% off their record: 221 for propellant weight, 59 for loaded weight, 53 for
   length. Propellant needs a looser limit until its meaning is settled (below).

**Run the same checks on existing data, as an admin page.** The list above came from one pass that takes under a second
once the files are loaded. *In TODO.md.*
 * [HPR 1831](https://github.com/nrdptel/fusionspace-eridanus/issues/1831): 22 solid motors whose default file falls in a
   different impulse class from the listed one. Counting every file and hybrids, it is 34 motors. Most are close to the
   line and fine.

**State the terms for using the data.** Programs copy the whole catalog. Files can carry a license, but the
site says nothing about the motor records, and its home page claims all rights reserved. *In TODO.md.*
 * [broofa/thrustcurve-db 2](https://github.com/broofa/thrustcurve-db/issues/2), Oct 2021: a copyright notice but no terms
   of use, and a license field on files that is hard to interpret. Suggests one open license for all the data.
 * HPR removed the motor records over "unstated terms"
   ([295](https://github.com/nrdptel/fusionspace-eridanus/issues/295)), then decided they are published facts
   ([885](https://github.com/nrdptel/fusionspace-eridanus/issues/885)). It still leaves out files marked "free usage".
 * Debian's OpenRocket package needed its own copyright note for files that claim Tripoli copyright: bdale in
   [OR 712](https://github.com/openrocket/openrocket/issues/712), Feb 2021.

**Let API searches ignore a delay in the motor name.** Searching for "C6-5" works as a common name but finds nothing as a
designation, which is what [akhan157/astraea 8](https://github.com/akhan157/astraea/issues/8) sends (Nov 2026; tried
again 2026-12-25). *Would come with text query in API search, in TODO.md.*

## Supports Items in TODO.md

 * **What "propellant weight" includes.** This is the best evidence for it. HPR's survey found 98 H and larger motors whose
   files count everything that burned, a median 5% more than the certified propellant, while the records hold the
   propellant alone. In today's data, 106 Cesaroni motors have a file more than 5% above the record.
 * **Default data file, and marking old ones outdated.** JoePfeiffer says a "not infrequent" complaint is a curve that is
   inaccurate or changed for the worse, usually because users don't see that there are several:
   [OR 2900](https://github.com/openrocket/openrocket/pull/2900), Sep 2025.
 * **Dates on curves.** [OR 2424](https://github.com/openrocket/openrocket/issues/2424), open since Dec 2023, wants the
   certification date or version, to tell whether two programs have the same curve.
 * **Inserted length.** 18mm Q-Jets are listed at up to 81mm and get filtered out of 70mm mounts they fit: neilweinstock in
   [OR 2569](https://github.com/openrocket/openrocket/issues/2569), Oct 2024.
 * **Repeated time points.** 40 motors have such a file. They once crashed OpenRocket
   ([OR 516](https://github.com/openrocket/openrocket/issues/516)), and in 2022 it was leaving those motors out (OR 712).
   The upload form now warns about them, but doesn't refuse them.

## Already Fixed

 * Q-Jets split between Quest and AeroTech: all are under Quest now, but
   [OR 2469](https://github.com/openrocket/openrocket/issues/2469) is still open, waiting for word of that.
 * AeroTech M4500ST with 8g of propellant ([OR 2423](https://github.com/openrocket/openrocket/issues/2423)).
 * Estes A10 missing its 0 delay ([OR 1219](https://github.com/openrocket/openrocket/issues/1219)).
 * Searches with `hasDataFiles` finding nothing
   ([ahroonsanthosh/vector 8](https://github.com/ahroonsanthosh/vector/issues/8)): works now.
 * **Rate limit.** Programs had read or guessed 2 per second, 1 per second and 3 per 10 seconds
   ([HPR 961](https://github.com/nrdptel/fusionspace-eridanus/issues/961),
   [calstar/STAR 157](https://github.com/calstar/STAR/issues/157),
   [AstraRocket/simulator 19](https://github.com/AstraRocket/simulator/issues/19), Oct and Nov 2026). The API page and
   `llms.txt` now both say 1 per second.

## Good to Know

 * **Nozzle exit diameter was noticed within days.** OpenRocket plans to import it, and treats it as blocking a release:
   [OR 3535](https://github.com/openrocket/openrocket/issues/3535), Dec 2026.
 * **OpenRocket now updates its motors from here between releases,** so errors and fixes both reach users sooner.
 * **Measured delays:** pmi123 asked why the B6-4 isn't 3.68s as NAR measured
   ([OR 3041](https://github.com/openrocket/openrocket/issues/3041)). JoePfeiffer prefers the nominal value.
 * **Not a problem here:** the M1550R listed twice ([OR 3475](https://github.com/openrocket/openrocket/issues/3475)) was a
   leftover file on the user's computer, and the K1275R mismatch
   ([OR 2692](https://github.com/openrocket/openrocket/issues/2692)) was the record compared with the file.
