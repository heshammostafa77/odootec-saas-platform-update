#!/usr/bin/env python3
"""Backfill and compare the portal's PostgreSQL catalog without changing its readers."""
import argparse
import base64
import json
import re
import subprocess
import sys


REGISTRY = "subscription-activation-codes"

DDL = """
CREATE SCHEMA IF NOT EXISTS portal_catalog_shadow;
REVOKE ALL ON SCHEMA portal_catalog_shadow FROM PUBLIC;
CREATE TABLE IF NOT EXISTS portal_catalog_shadow.records (
    name text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('project', 'activation_registry')),
    source_uid text NOT NULL UNIQUE,
    source_revision text NOT NULL,
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    CHECK (
        (kind = 'project' AND name LIKE 'project-%')
        OR (kind = 'activation_registry' AND name = 'subscription-activation-codes')
    )
);
REVOKE ALL ON portal_catalog_shadow.records FROM PUBLIC;
"""

READ = """
SELECT COALESCE(jsonb_agg(to_jsonb(records) ORDER BY name), '[]'::jsonb)
FROM portal_catalog_shadow.records;
"""

VERIFY_TARGET = """
SELECT COALESCE(jsonb_agg(jsonb_build_object('name', name, 'source_uid', uid, 'data', data)
                         ORDER BY name), '[]'::jsonb)
FROM portal_catalog.records;
"""


def run(command, payload=None):
    result = subprocess.run(command, input=payload, capture_output=True, text=True, timeout=90)
    if result.returncode:
        raise RuntimeError("A Kubernetes or PostgreSQL command failed. Check connection, primary and database access.")
    return result.stdout


def catalog(kubectl, namespace):
    command = [*kubectl, "-n", namespace, "get", "configmaps"]
    projects = json.loads(run([*command, "-l", "hmlab.io/project-record=true", "-o", "json"]))["items"]
    registry = run([*command, REGISTRY, "--ignore-not-found", "-o", "json"])
    if not projects or not registry:
        raise RuntimeError("Expected a populated project catalog and activation registry.")
    records = []
    for obj in [*projects, json.loads(registry)]:
        metadata = obj["metadata"]
        name = metadata["name"]
        data = obj.get("data", {})
        kind = "activation_registry" if name == REGISTRY else "project"
        if kind == "project" and name != "project-" + data.get("name", ""):
            raise RuntimeError("Unexpected project record identity.")
        if not all(isinstance(value, str) for value in data.values()):
            raise RuntimeError("Unexpected ConfigMap value type.")
        records.append({
            "name": name,
            "kind": kind,
            "source_uid": metadata["uid"],
            "source_revision": metadata["resourceVersion"],
            "data": data,
        })
    return sorted(records, key=lambda record: record["name"])


def backfill(psql, records):
    # COPY keeps the records out of command arguments and SQL statement text.
    encoded = base64.b64encode(json.dumps(records).encode()).decode()
    sql = """
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtext('portal_catalog_shadow.backfill'));
""" + DDL + """
CREATE TEMP TABLE migration_input (encoded text) ON COMMIT DROP;
COPY migration_input FROM STDIN;
""" + encoded + """
\\.
DELETE FROM portal_catalog_shadow.records;
INSERT INTO portal_catalog_shadow.records
SELECT entry.*
FROM migration_input
CROSS JOIN LATERAL jsonb_populate_recordset(
    NULL::portal_catalog_shadow.records, convert_from(decode(encoded, 'base64'), 'UTF8')::jsonb
) AS entry;
COMMIT;
"""
    run(psql, sql)


def verify(psql, records, target=False):
    if target:
        fields = ("name", "source_uid", "data")
        expected = [{field: record[field] for field in fields} for record in records]
        saved = json.loads(run(psql, VERIFY_TARGET))
    else:
        expected = records
        saved = json.loads(run(psql, READ))
    if saved != expected:
        raise RuntimeError("Catalog mismatch. Investigate the source and destination before proceeding.")
    projects = sum(record["kind"] == "project" for record in records)
    codes = sum(key.startswith("code-") for key in next(
        record["data"] for record in records if record["kind"] == "activation_registry"
    ))
    print(f"Catalog parity verified for {projects} projects and {codes} activation-code entries.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("backfill", "verify", "verify-target"))
    parser.add_argument("--kubeconfig", required=True)
    parser.add_argument("--context", required=True)
    parser.add_argument("--project-namespace", default="hmlab-projects")
    parser.add_argument("--database-namespace", default="hmlab-platform")
    parser.add_argument("--cluster", default="platform-db")
    args = parser.parse_args()
    kubectl = ["kubectl", "--kubeconfig", args.kubeconfig, "--context", args.context]
    database = [*kubectl, "-n", args.database_namespace]
    cluster = json.loads(run([*database, "get", "cluster", args.cluster, "-o", "json"]))
    primary = cluster.get("status", {}).get("currentPrimary", "")
    if not re.fullmatch(re.escape(args.cluster) + r"-[0-9]+", primary):
        raise RuntimeError("Could not identify the expected CloudNativePG primary.")
    psql = [*database, "exec", "-i", primary, "-c", "postgres", "--", "psql",
            "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "platform"]
    records = catalog(kubectl, args.project_namespace)
    if args.action == "backfill":
        backfill(psql, records)
        if records != catalog(kubectl, args.project_namespace):
            raise RuntimeError("The source changed during backfill. Run it again before comparing.")
    verify(psql, records, target=args.action == "verify-target")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        sys.exit(str(error))
    except (ValueError, KeyError, subprocess.TimeoutExpired) as error:
        sys.exit(f"Could not read the catalog or validate the snapshot ({type(error).__name__}).")
