"""Pinned, readback-verified ZIP objects for manual backups/imports.
Uses the same reviewed versioned-object primitives as build snapshots. No I/O on import.
"""
import hashlib
import json
import os
from pathlib import Path
from build_snapshot import SnapshotStore, enforce_origin, validate_store


def archive_store(client):
    ca_ref='system'
    ca_sha='system'
    ca=Path('/cert/ca.crt')
    if ca.exists():
        ca_sha=hashlib.sha256(ca.read_bytes()).hexdigest()
        if ca_sha!=os.environ.get('CLOUD_BACKUP_CA_SHA256'):
            raise ValueError('Backup CA bytes differ from reviewed trust reference')
        ca_ref=os.environ['CLOUD_BACKUP_CA_REF']
    endpoint=os.environ['BACKUP_ENDPOINT']
    store=validate_store({'endpoint':endpoint,'bucket':os.environ['BACKUP_BUCKET'],
        'region':os.environ['BACKUP_REGION'],'prefix':os.environ['CLOUD_BACKUP_PREFIX'],'trustRef':ca_ref})
    if client.meta.endpoint_url.rstrip('/')!=endpoint:
        raise ValueError('Backup client endpoint differs from selected origin')
    client.meta.events.register('before-send.s3',lambda request,**_:enforce_origin(request,store))
    context=json.loads(os.environ['CLOUD_MANUAL_CONTEXT'])
    result=SnapshotStore(client,store,context,ca_sha)
    result.enabled()
    return result


def upload_verified(client,key,path,maximum):
    path=Path(path);size=path.stat().st_size
    if not 0<size<=maximum:raise ValueError('Archive exceeds the reviewed size budget')
    store=archive_store(client)
    ref={'key':key,'version':store.put(key,path),'size':size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest() if size<=16384 else file_sha(path)}
    store.read(ref,maximum)
    return ref


def file_sha(path):
    digest=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b''):digest.update(chunk)
    return digest.hexdigest()


def download_verified(client,key,version,size,sha,destination,maximum):
    if not version or version=='null':raise ValueError('Pinned object version is required')
    store=archive_store(client)
    store.read({'key':key,'version':version,'size':int(size),'sha256':sha},maximum,Path(destination))
