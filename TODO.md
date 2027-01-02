# To-Do

This page lists ideas for new features, grouped by what is best built together and roughly in order.

## Data Checks

Settle the motor weights first, since they set how strict the comparison with the record can be.
Known errors to fix are listed in [GITHUB.md](scrapes/GITHUB.md).

### Motor Weights

Each value means the same thing for every motor, and is blank if we don't know it:

 * propellant weight: all the propellant, including a hybrid's oxidizer, but not the delay, ejection charge, liner or nozzle
 * total weight: ready to fly, including a hybrid's oxidizer
 * burnout weight: weighed after firing
 * oxidizer volume: the nitrous volume the source states, for hybrids only

The known corrections, including those for hybrids, were applied to production by 2027-01-01. What they left:

 * apply any answers to the questions for the AeroTech and CTI threads on TRF (M1850W, M650W, K750ST, G25W, K650, H565)
 * get data files for the Estes motors that NAR retested, since the C6, B4 and A8 have curves from before their new values

Settle the hybrids. Their meanings are tentative until hybrid users have answered the proposal, posted to TRF on
2027-01-01. Fill in burnout weight before blanking any propellant weight, since the simulation takes burnout as half
the total weight when it has neither.

 * state the hybrid meanings in the glossary, and make the RASP format and contributing pages agree
 * replace or blank the propellant weight of about 70 hybrids that have only the fuel grain (most Contrail, 9 SkyR)
 * correct or blank Contrail's total weights, which leave out the nitrous: in all 66 letters the weight lost in firing is much
   less than a full tank
 * find weighed burnout weights for Hypertek, since the ones on [its site](http://www.hypertekhybrids.com/) are calculated
 * add the nitrous to the total weights of the RATTworks L600 and M900, which leave it out like Contrail's
 * add the Tripoli cert letter of the Contrail J234-BG, the only one missing from Contrail's site, if someone has it

### Upload Checks

 * check uploads for a jump from zero at ignition and impulse outside the certified class
 * compare an upload's weights, size and motor name with the motor's record, and flag a curve already used by another motor
 * run the new upload checks on existing data files too, on the Data File Errors page (it only checks that they parse)
 * batch upload of corrected data files

## Choosing Data Files

The default file can reuse the comparison with the motor's record from Data Checks.

 * choose a motor's default data file by how well it matches the certified values, not just the newest
   (`representativeDataFile` in `simulate/guiderun.js`)
 * mark superseded data files as outdated
 * separate entries for motors revised by the manufacturer (e.g. M1850W), with the older one marked as outdated
 * separate entries for booster (-0) motors where they certify differently
 * pick the data file matching a motor date code
 * generate RASP/RockSim files from high-resolution raw test data

## Guide Results

Mostly display changes. The first two belong together.

 * explain what "slow off guide" means, since a motor can fail for that when its thrust to weight looks fine
 * show unsuccessful motors in a collapsed table below the successful ones
 * velocity and acceleration columns in complete results
 * use visual styles in spreadsheets

## Motor Details and Search

Each new detail has to be stored, shown and filtered on, so add them together.

 * add "inserted length" field on motors
 * NAR contest status
 * TARC-eligible status
 * nozzle data for manufacturers besides AeroTech and Loki, as it becomes available
 * plugged motors on the search form (the page URL already takes `delays=P`) and in the API
 * range for total impulse on the search form (the page URL already takes one); impulse class may be enough
 * multi-select for propellant and motor type (e.g. all but hybrid)
 * propellant column in results
 * choose which columns show in results (account preference)
 * move "exempt" option before "hazmat"

## API

Text query can go first. Avoid a v2 unless something forces it.

 * support text query in API search
 * API keys with per-key rate limiting
 * v2 API only if something needs a breaking change (v1 stays for good); separate public and own rockets and
   raw files at their own URLs could be added to v1
 * AI search

## Clusters and Staging

Saving merged motors probably comes first, since other items could build on it.

 * save merged motors as custom motors
 * compare merged motors with each other and with single motors
 * run merged motors (mixed clusters) through the guide
 * break merges into stages with per-stage and total results
 * MMT count and multiple motor types on the quick entry form
 * two-stage rockets, reporting velocity at staging
 * full search criteria for Add Motor on compare and merge (search results can already be compared or merged)
 * keep motor names from overlapping on the compare graphs
 * fly-away rail guide mass, counted only while on the guide

## Other

The terms for using the data are worth settling early.

 * state the terms for using the motor records and data files
 * "buy me a coffee" style donation link
 * show hints that only appear on hover (`title` attributes) some other way on phones, starting with the drag caveat
   in motor guide details; also fix the missing and wrong hints for Class 1 in motor search
 * flag motors favorited by other users
 * auto-save rocket changes
 * find common motors for multiple rockets (motor pages already show which of your rockets one fits)
 * expire guide results with a TTL index on updatedAt instead of deleting them at startup
   (convert the existing index with collMod first)
 * recompute asset versions (`?v=` hashes) on each request outside production, so CSS/JS edits show without a restart
