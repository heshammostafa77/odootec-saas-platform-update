"""Exact-source edits for the 1D build adapter. No cluster or provider calls."""


def patch_builds(text,replace):
    text="import {objectSnapshotSpec,cloudJobMetadata,validateBuildRecord,snapshotEvidence,verifyRollbackInput} from './cloud-build-snapshots.mjs';\n"+text
    text=replace(text,'    spec = boundBuildSpec(spec, settings);',
        '    spec = boundBuildSpec(objectSnapshotSpec(spec,state,type,settings), settings);')
    text=replace(text,"return {apiVersion:'batch/v1', kind:'Job', metadata:{name,labels:labels(state)}, spec:{",
        "return {apiVersion:'batch/v1', kind:'Job', metadata:{name,...cloudJobMetadata(state,type,settings),labels:{...labels(state),...cloudJobMetadata(state,type,settings).labels}}, spec:{")
    text=replace(text,'template:{metadata:{labels:labels(state)},spec}}};',
        'template:{metadata:{labels:{...labels(state),...cloudJobMetadata(state,type,settings).labels}},spec}}};')
    text=replace(text,"    await create(jobs,'Job',rendered.metadata.name,state,{spec:rendered.spec},'batch/v1');",
        "    await create(jobs,'Job',rendered.metadata.name,state,{metadata:rendered.metadata,spec:rendered.spec},'batch/v1');")
    text=replace(text,'  async function job(state,type) {', '''  async function job(state,type) {
    if(state.admissionPreview)throw Error('Admission preview cannot create a Job');
    if(settings.buildSnapshots && type==='restore' && !state.development)
      await verifyRollbackInput(k,state,settings,ns);''')
    text=replace(text,'  async function jobStatus(name) {','  async function jobStatus(name,state,type) {')
    text=replace(text,"    if (result.status?.succeeded) return 'passed';", """    if (result.status?.succeeded) {
      if(settings.buildSnapshots && !state.development && ['check','backup'].includes(type))
        await snapshotEvidence(k,state,type,settings,ns);
      return 'passed';
    }""")
    for phase in ['check','backup','upgrade','restore']:
        text=replace(text,"await jobStatus(state.id + '-"+phase+"')", "await jobStatus(state.id + '-"+phase+"',state,'"+phase+"')")
    text=replace(text,'    if (terminal.has(state.phase)) return;', '''    if (terminal.has(state.phase)) return;
    if(settings.buildSnapshots && !state.development) {
      validateBuildRecord(record,state,settings,ns);
    }''')
    text=replace(text,'if (!state.development && settings.checkLocalCapacity) {','if (!state.development && settings.checkLocalCapacity && !settings.buildSnapshots) {')
    text=replace(text,"      if (!state.development) {\n        await create(core + '/persistentvolumeclaims'", "      if (!state.development && !settings.buildSnapshots) {\n        await create(core + '/persistentvolumeclaims'")
    return text
