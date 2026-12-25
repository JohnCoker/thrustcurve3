# Ye Olde Rocket Forum

What people have said about ThrustCurve on [Ye Olde Rocket Forum](https://www.oldrocketforum.com/) (YORF). It adds
little to [TRF.md](TRF.md), which has most of the feedback; the tasks are in [TODO.md](../TODO.md).

**Covers a search for "thrustcurve" on 2026-12-25:** 82 posts, from 2008-02 to 2026-11. Nearly all are links to the site
or motor numbers taken from it. Eight threads were opened because their posts looked like feedback; the useful ones
are below. The rest were judged from the search excerpts. Nobody asked for a feature outright.

Post numbers belong to the thread named in the same item.

## Worth Considering

**Say what "propellant weight" includes.** NAR counts only the propellant, but Tripoli has used the difference between a
loaded and a fired motor, which adds the delay, ejection charge, liner and nozzle erosion. The difference is a large
share of a small black powder motor. The site doesn't say which it uses: the glossary has only "the weight of the
propellant used by this motor", while the contributing page subtracts burnout weight from total weight for the J140.
*In TODO.md.*
 * [LPR motor weight data for simulators](https://www.oldrocketforum.com/forum/weather-cocked/freeforall/6642-lpr-motor-weight-data-for-simulators-discrepancies),
   Mar 2010: BEC #1 and #3 asked which one simulators need, and got no answer (#5).
 * [AeroTech Information Release](https://www.oldrocketforum.com/forum/work-bench/vendors/4696-aerotech-information-release-2-26-09),
   Feb 2009: the site gave the H123 129g of propellant. The data sheet says 121.8g, which matters because the limit for
   flying without a waiver was 125g (WillMarchant #8 and #10, Bob Kaplow #9).

**Explain why a motor fails when its thrust to weight looks fine.** The guide rejected an F22J with a 6:1 ratio, because it
left the rod too slowly. The poster had been told that 5:1 is safe, and wondered why the same motor passed in 2014.
*In TODO.md.*
 * [Semroc SLS Aerodart launch on F22J?](https://www.oldrocketforum.com/forum/the-doctor-is-in/ask-the-doctor/20440-semroc-sls-aerodart-launch-on-f22j),
   Apr 2022: dugliss #1. Others agreed with the guide: ghrocketman #2, stefanj #9.

## Supports Items in TRF.md

 * **Certification history and dates.** Mark II stopped using the site because retests took years to appear, and advised
   comparing test dates between sources: LPR motor weight data, #4. That was in 2010.
 * **Wrong weights in data files.** The Estes B6 was lighter than the A8 in its RASP file, and the A10 was wrong in both
   formats. OpenRocket picked up the errors: LPR motor weight data, BEC #1 and #5. Check whether the files were fixed.
 * **Estes C6: leave alone for now.** BEC's flights again suggest that recent motors are close to the 8.82 Ns on the
   site, and BEC plans static tests of C6s from several years:
   [Using 21st Century Estes Rocket Motors](https://www.oldrocketforum.com/forum/work-bench/building-techniques/558483-using-21-st-century-estes-rocket-motors/page5),
   Oct 2026, #65 and #72.

## Already Shipped

 * Downloading many data files at once, wanted in 2010: brianc pointed to the outbox in
   [Where to find COMPLETE Cesaroni & Aerotech database?](https://www.oldrocketforum.com/forum/work-bench/rocksim-asylum/7229-where-to-find-complete-cesaroni-aerotech-database) #2.

## Good to Know

 * OpenRocket 26.11 (in beta) can download newer motor databases between releases, so corrections on ThrustCurve should
   reach its users sooner:
   [OpenRocket 26.11 beta 1](https://www.oldrocketforum.com/forum/work-bench/rocksim-asylum/562090-openrocket-26-11-beta-1-is-available),
   Nov 2026, jddj #1.
