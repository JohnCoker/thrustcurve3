# ThrustCurve Database

This directory contains the code that interfaces with the back-end database that stores all the
data that powers the site.

## Access Log

The __accesslog__ module is a main program for loading Apache access logs from the old
web site as entries in the MotorView model, which is used to track popular motors.

## Migrate

The __migrate__ module is a main program for transferring the ThrustCurve.org
database contents from MySQL to MongoDB via Mongoose.
It assumes both database servers are running locally.

All configuration is static here in the module file, but it depends on the
Mongoose schema defined in the __schema__ module.

## Launch Mount Backfill

`util/launchmounts.mongo` is a mongosh script that gives every rocket saved before
rockets had stages a launch mount (`stages[0].mmts[0]`) copied from its root mount
fields. The site reads and queries the launch mount there. Run it on each database
before deploying that change, since the code before it already reads and edits
`stages[0].mmts[0]` whenever a rocket has stages, and again right after, since that
older code still creates rockets without stages until the deploy finishes. A rocket
saved by the new code before the second run keeps its mount, but searches miss it
until then. It is a dry run unless `apply` is set, and running it again changes
nothing:
```
mongosh "<connection string>" util/launchmounts.mongo
mongosh "<connection string>" --eval 'var apply = true' util/launchmounts.mongo
```

## Design File Backfill

`util/designbackfill.js` reads each rocket's stored design file again to fill in what
the motor guide's stability check reads and the design readers did not keep before:
the rocket's length, dry CG and CP, and where its launch tube ends. It fills only
empty fields, and skips the CG when the dry weight no longer matches the file's and
the launch tube's position when the form made it another tube. It also corrects
RockSim guide lengths that are still the design's default setting instead of the
length its simulations fly. With `--mmrsim` (and `MMRSIM_API_KEY` set) each file also
goes to MMRocket Sim, as an upload does. That adds the CP, the launch tube's
position, and any CG the file does not state. Run it from the
repository root once on each database after deploying, once the second
`launchmounts.mongo` run has given every rocket stages. It is a dry run unless
`--apply` is given, and running it again changes nothing:
```
node database/util/designbackfill.js --mmrsim "<connection string>"
node database/util/designbackfill.js --mmrsim --apply "<connection string>"
```

## Nozzle Throats

`util/nozzlethroats.mongo` is a mongosh script that fills in motors' nozzle throat
diameters from MMRocket Sim's API. It fills only empty throats. Exit diameters
within 0.1mm of the API's are changed to match, and larger differences are only
listed. Save the API's reply first, then run the script from the repository root.
It is a dry run unless `apply` is set, and running it again changes nothing:
```
curl -f -H "Authorization: Bearer $MMRSIM_API_KEY" -o tmp/nozzles.json https://api.mmrsim.mountainmanrockets.com/nozzles
mongosh "<connection string>" database/util/nozzlethroats.mongo
mongosh "<connection string>" --eval 'var apply = true' database/util/nozzlethroats.mongo
```

## Schema

The __schema__ module contains the Mongoose schema used by the site.
This is largely a copy of the previous MySQL schema, taking some advantage
of nested structure available in MongoDB documents.


## Sample Data

Some sample data has been saved in
[mongodump](https://docs.mongodb.org/manual/reference/program/mongodump/)
format for local testing.
It contains all available Estes and AeroTech motors as of January 2016, plus (OOP) Kosdon motors.
Their delays (`delays`, `delayAdjustable` and `ejection`) are from production as of December 2026.

One Estes C6 data file has a measured date, which is made up for the tests.

Note that there is no real user data. Three example contributors are defined:
  - **busy.joe@gmail.com**
    contributed all the data files and notes, and one public rocket,
  - **flier.fred@gmail.com**
    has preferences set, five rockets defined and two favorite motors;
    two of the rockets came from RockSim files, Commanche 3 with three stages and Estes Cobra with a cluster of three motors,
  - **admin.adam@gmail.com**
    has full admin rights.

The last two are meant to be used in testing and you can login with the password "secret".

To load the data into a local instance of MongoDB:
```
mongorestore --nsFrom='test.*' --nsTo='thrustcurve.*' --archive < sample.dump
```

Note that the app uses the database "thrustcurve" by default.

If you need to clear an existing database, use the script in the migrate directory:
```
./migrate/dropall.sh
```

For local API testing, use the `testdb.sh` script, which resets and loads the sample data into
the "test" database. [The API tests](../spec/api) expect the server to be running with a fresh
load of this sample DB.
