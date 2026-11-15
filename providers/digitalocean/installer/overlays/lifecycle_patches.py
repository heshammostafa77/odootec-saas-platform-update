"""Provenance-checked 1E integration edits; no provider API actions."""


def patch_builds(text,replace):
    text="import {pinPrimaryJob} from './cloud-primary.mjs';\n"+text
    text=replace(text,"const runner = readFileSync(new URL('./build-runner.py', import.meta.url), 'utf8');",
        "const runner = readFileSync(new URL('./build-runner.py', import.meta.url), 'utf8');\nconst primaryGuard = readFileSync(new URL('./primary_guard.py', import.meta.url), 'utf8');")
    text=replace(text,"      'runner.py': runner, 'archive.json':", "      'runner.py': runner, 'primary_guard.py':primaryGuard, 'archive.json':")
    text=replace(text,'spec = boundBuildSpec(objectSnapshotSpec(spec,state,type,settings), settings);',
        'spec = boundBuildSpec(pinPrimaryJob(objectSnapshotSpec(spec,state,type,settings),state,type), settings);')
    text=replace(text,"    const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + state.environment));\n    return !pods.items.some(pod => !pod.metadata.labels['hmlab.io/build'] && !['Succeeded', 'Failed'].includes(pod.status.phase));",
        "    const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + state.environment));\n    return !pods.items.some(pod => !pod.metadata.labels['hmlab.io/build'] && !pod.metadata.labels['cnpg.io/cluster'] && !['Succeeded', 'Failed'].includes(pod.status.phase));")
    # A pinned identity is saved before source/network I/O and Job creation. A
    # restart reuses that saved pre-rollout spec instead of a candidate template.
    text=replace(text,'      state.parts = await packageSource(state);',
        "      if (!state.parts?.length) state.parts = await packageSource(state);\n      if(settings.buildSnapshots) {\n        await save(record,state,'queued','Owned source and previous revision saved');\n        record=await checked(maps+'/'+record.metadata.name);\n      }")
    text=replace(text,"      const app = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');\n      state = { ...state,", "      const app = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');\n      if(!state.previous || !settings.buildSnapshots) state = { ...state,")
    text=replace(text,"      state.backup = state.id + '-production.dump';\n      await job(state, 'upgrade');", "      state.backup = state.id + '-production.dump';\n      if(settings.buildSnapshots) {\n        await save(record,state,'backing_up','Verified rollback receipt saved before upgrade');\n        record=await checked(maps+'/'+record.metadata.name);\n      }\n      await job(state, 'upgrade');")
    text=replace(text,"    const previous = await checked(maps + '/' + id);\n    if (previous.metadata.labels?.['hmlab.io/build-record'] !== 'true')", "    const previous = await checked(maps + '/' + id);\n    if(settings.buildSnapshots)throw Error('Cloud retries must be queued through the owned lifecycle coordinator');\n    if (previous.metadata.labels?.['hmlab.io/build-record'] !== 'true')")
    return text


def patch_runner(text,replace):
    text=replace(text,'        return _execute(check)\n    finally:\n        connection.close()', '''        import importlib.util
        guard_spec=importlib.util.spec_from_file_location('primary_guard',Path(__file__).with_name('primary_guard.py'))
        guard=importlib.util.module_from_spec(guard_spec);guard_spec.loader.exec_module(guard)
        original_run=subprocess.run
        if os.environ.get('CLOUD_PRIMARY'):
            guard.assert_primary(connection)
            subprocess.run=lambda command,**kwargs:guard.run_fenced(command,connection,**kwargs)
        try:
            return _execute(check)
        finally:
            subprocess.run=original_run
    finally:
        connection.close()''')
    return text
