import json
import os
import sqlite3
import sys
from contextlib import closing
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo


def record(app, request_id, timestamp, usd, attempts, unpriced, grounding):
    month = datetime.fromisoformat(timestamp.replace("Z", "+00:00")).astimezone(
        ZoneInfo("Europe/Paris")
    ).strftime("%Y-%m")
    amount = int(round(Decimal(usd) * 1_000_000_000)) if usd else 0
    database = Path(__file__).with_name("usage.sqlite3")
    os.umask(0o077)
    with closing(sqlite3.connect(database, timeout=5)) as connection, connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS requests (
                app TEXT NOT NULL,
                id TEXT NOT NULL,
                month TEXT NOT NULL,
                nanousd INTEGER NOT NULL,
                attempts INTEGER NOT NULL,
                unpriced INTEGER NOT NULL,
                grounding INTEGER NOT NULL,
                PRIMARY KEY (app, id)
            )
        """)
        connection.execute("CREATE INDEX IF NOT EXISTS usage_month ON requests (month, app)")
        connection.execute("""
            INSERT INTO requests VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (app, id) DO NOTHING
        """, (app, request_id, month, amount, int(attempts), int(unpriced), int(grounding)))
        summaries = connection.execute("""
            SELECT app, SUM(nanousd), COUNT(*), SUM(attempts), SUM(unpriced), SUM(grounding)
            FROM requests WHERE month = ? GROUP BY app
        """, (month,)).fetchall()
    return {"month": month, "summaries": summaries}


if __name__ == "__main__":
    print(json.dumps(record(*sys.argv[1:])))
