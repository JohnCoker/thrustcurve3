#!/bin/sh

db=thrustcurve
if [ $# -eq 1 ]; then
  db="$1"
fi
echo "Dropping all collections in $db..."

exec mongosh 127.0.0.1 << _EOF_
use $db
db.manufacturers.drop()
db.certorgs.drop()
db.motors.drop()
db.contributors.drop()
db.motorcerts.drop()
db.motornotes.drop()
db.simfiles.drop()
db.simfilenotes.drop()
db.rockets.drop()
db.rocketimports.drop()
db.motorviews.drop()
db.motorrankings.drop()
db.favoritemotors.drop()
db.guideresults.drop()
db.intidseqs.drop()
db.intidmaps.drop()
db.propellantinfos.drop()
db.sessions.drop()
db.searchlogs.drop()
db.apierrors.drop()
_EOF_
