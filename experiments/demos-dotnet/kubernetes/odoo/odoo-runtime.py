import configparser
import os
import subprocess
import sys
import time

import psycopg2

DATABASE = "odoo_pilot"
CONFIG = "/tmp/odoo-pilot.conf"
HOST = "odoo-postgres.demos-odoo.svc.cluster.local"


def config():
    settings = configparser.ConfigParser(interpolation=None)
    settings["options"] = {
        "admin_passwd": os.environ["ODOO_MASTER_PASSWORD"],
        "db_user": "odoo_app",
        "db_password": os.environ["ODOO_DB_PASSWORD"],
        "db_host": HOST,
        "db_port": "5432",
        "db_name": DATABASE,
        "dbfilter": f"^{DATABASE}$",
        "list_db": "False",
        "data_dir": "/var/lib/odoo",
        "http_port": "8069",
        "max_cron_threads": "0",
        "workers": "0",
    }
    descriptor = os.open(CONFIG, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as stream:
        settings.write(stream)


def connect(database):
    return psycopg2.connect(
        host=HOST, dbname=database, user="odoo_app",
        password=os.environ["ODOO_DB_PASSWORD"], connect_timeout=3,
    )


def database_exists():
    for _ in range(40):
        try:
            with connect("postgres") as connection, connection.cursor() as cursor:
                cursor.execute("SELECT 1 FROM pg_database WHERE datname = %s", (DATABASE,))
                return cursor.fetchone() is not None
        except psycopg2.OperationalError:
            time.sleep(2)
    raise RuntimeError("The isolated Odoo database was not reachable.")


def base_installed():
    with connect(DATABASE) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT to_regclass('public.ir_module_module')")
        if cursor.fetchone()[0] is None:
            return False
        cursor.execute("SELECT 1 FROM ir_module_module WHERE name = 'base' AND state = 'installed'")
        return cursor.fetchone() is not None


if __name__ == "__main__":
    config()
    if sys.argv[1:] == ["init"]:
        if not database_exists():
            result = subprocess.run([
                "odoo", "db", "--config", CONFIG, "init", DATABASE,
                "--username", "pilot-admin", "--password", os.environ["ODOO_LOGIN_PASSWORD"],
            ], check=False)
            if result.returncode:
                raise RuntimeError(f"Odoo database initialization exited with status {result.returncode}.")
        if not base_installed():
            raise RuntimeError("The test DB exists but Odoo base is incomplete.")
    elif sys.argv[1:] == ["serve"]:
        os.execvp("odoo", ["odoo", "--config", CONFIG])
    else:
        raise SystemExit("Use init or serve.")
