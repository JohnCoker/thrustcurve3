# To-Do

This page lists ideas for new features, grouped by what is best built together and roughly in order.

## Data Checks

Decide what "propellant weight" means first, since it sets how strict the comparison with the record can be.
Known errors to fix are listed in [GITHUB.md](scrapes/GITHUB.md).

 * say what "propellant weight" includes (only propellant, or everything that burns) in the glossary and on contributing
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
 * nozzle throat diameter (only the exit diameter is stored)
 * plugged motors on the search form (the page URL already takes `delays=P`) and in the API
 * range for total impulse on the search form (the page URL already takes one); impulse class may be enough
 * multi-select for propellant and motor type (e.g. all but hybrid)
 * propellant column in results
 * choose which columns show in results (account preference)
 * move "exempt" option before "hazmat"

## API

Text query and aliases can go first. Leave v2 until the motor entries and details above are settled.

 * support text query in API search
 * return manufacturer aliases in metadata
 * API keys with per-key rate limiting
 * v2 API fully modern RESTFUL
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
