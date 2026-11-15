"""Pin build SQL to one probed primary epoch; never reconnect through -rw.

This is an application guard, not a replacement for CNPG/storage fencing.
Linux worker process groups are stopped on a detected connection/epoch failure.
"""
from datetime import datetime,timezone
import ipaddress
import json
import os
import signal
import subprocess
import time


class PrimaryChanged(RuntimeError):
    pass


def assert_primary(connection):
    encoded=os.environ.get('CLOUD_PRIMARY')
    if not encoded:
        return  # frozen-source regression / isolated local check path
    try:
        expected=json.loads(encoded)
        with connection.cursor() as cursor:
            cursor.execute('SELECT inet_server_addr()::text, pg_postmaster_start_time(), pg_is_in_recovery(), current_database()')
            address,started,recovery,database=cursor.fetchone()
        target=datetime.fromisoformat(expected['started'].replace('Z','+00:00')).astimezone(timezone.utc)
        if ipaddress.ip_address(address)!=ipaddress.ip_address(expected['address']) or started.astimezone(timezone.utc)!=target or recovery or database!='odoo':
            raise PrimaryChanged('Primary epoch changed; operation stopped')
    except PrimaryChanged:
        raise
    except Exception:
        raise PrimaryChanged('Primary epoch could not be verified; operation stopped') from None


def run_fenced(command,connection,**kwargs):
    if not os.environ.get('CLOUD_PRIMARY'):
        return subprocess.run(command,**kwargs)
    assert_primary(connection)
    timeout=kwargs.pop('timeout',900);check=kwargs.pop('check',False);data=kwargs.pop('input',None)
    if data is not None:
        kwargs['stdin']=subprocess.PIPE
    process=subprocess.Popen(command,start_new_session=True,**kwargs)
    started=time.monotonic();first=True
    try:
        while True:
            try:
                stdout,stderr=process.communicate(input=data if first else None,timeout=.5)
                break
            except subprocess.TimeoutExpired:
                first=False
                assert_primary(connection)
                if time.monotonic()-started>timeout:
                    raise PrimaryChanged('Primary operation deadline expired')
        assert_primary(connection)
        result=subprocess.CompletedProcess(command,process.returncode,stdout,stderr)
        if check:
            result.check_returncode()
        return result
    except BaseException:
        if process.poll() is None:
            os.killpg(process.pid,signal.SIGKILL)
        process.communicate()
        raise
