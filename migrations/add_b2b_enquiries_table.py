"""Create the b2b_enquiries table (WP8 /business enquiries). Idempotent.

The application also creates the table on first use (CREATE ... IF NOT EXISTS
under an advisory lock), so running this is optional; it exists so the DDL can
be applied and reviewed ahead of release. Additive only: no existing table is
touched. Run with --dry-run to print the SQL without connecting.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import psycopg2  # noqa: E402

from b2b_enquiries import POSTGRES_DDL, _SCHEMA_LOCK_KEY  # noqa: E402

DATABASE_URL = os.environ.get("DATABASE_URL")


def statements():
    return [" ".join(stmt.split()) for stmt in POSTGRES_DDL]


def run(dry_run):
    if dry_run:
        print("-- DRY RUN: no statements executed, no database connection opened --")
        for sql in statements():
            print(sql + ";")
        return
    if not DATABASE_URL:
        print("DATABASE_URL not set, skipping migration")
        return
    conn = psycopg2.connect(DATABASE_URL.replace("postgres://", "postgresql://"))
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(%s)", (_SCHEMA_LOCK_KEY,))
                for sql in statements():
                    print("Executing: {}".format(sql[:100]))
                    cur.execute(sql)
    finally:
        conn.close()
    print("Done.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create the b2b_enquiries table.")
    parser.add_argument("--dry-run", action="store_true", help="Print the SQL without connecting.")
    run(parser.parse_args().dry_run)
