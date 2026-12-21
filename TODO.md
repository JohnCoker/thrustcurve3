# To-Do

This page lists ideas for new features.

## General

 * flag motors favorited by other users
 * add "inserted length" field on motors
 * expire guide results with a TTL index on updatedAt instead of deleting them at startup
   (convert the existing index with collMod first)
 * recompute asset versions (`?v=` hashes) on each request outside production, so CSS/JS edits show without a restart
 * list Q-Jets under one manufacturer, or add a product-line field to filter on
 * "occasional" production status for motors made in intermittent runs
 * "buy me a coffee" style donation link
 * show hints that only appear on hover (`title` attributes) some other way on phones, starting with the drag caveat
   in motor guide details; also fix the missing and wrong hints for Class 1 in motor search

## Search

 * search for plugged motors
 * support diameter range on mobile
 * move "exempt" option before "hazmat"
 * NAR contest status
 * AI search
 * range for total impulse (impulse class may be enough)
 * multi-select for propellant and motor type (e.g. all but hybrid)
 * propellant column in results
 * TARC-eligible status
 * choose which columns show in results (account preference)

## Motor Guide

 * use visual styles in spreadsheets
 * auto-save rocket changes
 * flag motors with delays too far from optimal
 * find common motors for multiple rockets
 * two-stage rockets, reporting velocity at staging
 * fly-away rail guide mass, counted only while on the guide
 * MMT count and multiple motor types on the quick entry form
 * run merged motors (mixed clusters) through the guide
 * show unsuccessful motors in a collapsed table below the successful ones
 * same column order in summary and complete results

## Account

 * search other contributors

## Compare & Merge

 * compare merged motors with each other and with single motors
 * save merged motors as custom motors
 * break merges into stages with per-stage and total results
 * select motors for compare/merge using the full search criteria
 * keep motor names from overlapping on the compare graphs

## Data Files

 * check uploads for repeated time points, a jump from zero at ignition and impulse outside the certified class
 * batch upload of corrected data files
 * mark superseded data files as outdated
 * separate entries for booster (-0) motors where they certify differently
 * Loki nozzle data (and other manufacturers as it becomes available)
 * generate RASP/RockSim files from high-resolution raw test data
 * pick the data file matching a motor date code

## API

 * v2 API fully modern RESTFUL
 * return manufacturer aliases in metadata
 * API keys with per-key rate limiting
 * support text query in API search
