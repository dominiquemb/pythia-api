# Zodiacal releasing

`calculate.py` works out zodiacal releasing periods with [Stellium](https://github.com/katelouie/stellium).
Stellium is licensed under AGPL-3.0, and so is `calculate.py`. Pythia runs it as a separate program
(`../zodiacal-releasing.js`), passing only a birth time in UTC and coordinates.

Set up (needs Python 3.11+ and gcc):

    cd releasing && python3 -m venv venv && venv/bin/pip install -r requirements.txt

Conventions: 360-day years, Capricorn 27, loosing of the bond to the opposite sign, peaks counted from Fortune.
