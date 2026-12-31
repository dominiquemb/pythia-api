# Pythia server

The server behind [Pythia](https://pythia-astrology.com), an astrology app: birth charts, chart comparisons,
zodiacal releasing reports, personal monthly and yearly horoscopes and chat. The website is in [pythia-frontend](https://github.com/dominiquemb/pythia-frontend).

## License

Copyright (C) 2025-2026 dominiquemb

Pythia is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public
License, version 3 only, as published by the Free Software Foundation. It comes with no warranty. See [LICENSE](LICENSE).
If you run a changed version as a service, the license requires you to offer its users your source code.

It builds on:

- [Swiss Ephemeris](https://www.astro.com/swisseph/) by Astrodienst, through [swisseph](https://github.com/mivion/swisseph), for planetary positions
- [Stellium](https://github.com/katelouie/stellium) (AGPL-3.0) for zodiacal releasing and the horoscopes (horoscope/year.py), see [releasing/README.md](releasing/README.md)
- the [Astrology Skill](https://github.com/wvanderen/astrology-skill) references (MIT), which informed the synastry wording

## Running it

You need Node.js 20 or later, MariaDB, Python 3.11 or later, a Supabase project for sign-in, and a Google Cloud
project with Vertex AI for the AI features.

1. `npm install`
2. Put the Swiss Ephemeris data files in `ephe/` ([download](https://github.com/aloistr/swisseph/tree/master/ephe)).
3. Set up releasing as described in [releasing/README.md](releasing/README.md).
4. Create `.env` with `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_DATABASE`, `SUPABASE_SECRET_KEY`, `GEOCODING_API_KEY`,
   `VERTEX_PROJECT_ID` and `VERTEX_LOCATION`. The Supabase address is set near the top of `server.js`.
5. Save a Google service account key as `keys/service-account-key.json`. Never commit anything in `keys/`.
6. `cd scripts && node run-migrations.js`, then `node server.js` from the main folder.

AI cost emails are optional: put `{"apiKey", "from"}` for [Resend](https://resend.com) in `keys/vertex-alert-resend.json` and set
`PYTHIA_VERTEX_USAGE_EMAIL` to your own address. Without that file no email is sent.

Selling Pythia Plus is optional: `node scripts/setup-stripe.js` connects Stripe. Tests: `npx jest`.
