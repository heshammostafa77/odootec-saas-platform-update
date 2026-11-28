const buildJob = /^(build-[a-f0-9]{32})-(?:copy|check|backup|refresh|upgrade|restore)$/;
const environmentName = /^[a-z0-9][a-z0-9-]{0,100}$/;
const ranges = new Set([1, 6, 24, 48, 168]);
const selector = (label, pattern) => label + '=~' + JSON.stringify(pattern);

export function historyScope(params, inventory) {
  const hours = Number(params.get('hours') ?? 24);
  const kind = params.get('scope') ?? 'all';
  const id = params.get('id') ?? '';
  if (!ranges.has(hours) || !['all', 'project', 'subscription', 'build'].includes(kind) ||
      (kind === 'all' ? id !== '' : !id || id.length > 120)) return null;

  const matches = row => kind === 'all' ||
    (kind === 'project' && (row.project || row.environment || row.name) === id && !row.subscription) ||
    (kind === 'subscription' && row.subscription === id) ||
    (kind === 'build' && buildJob.exec(row.name)?.[1] === id);
  const environments = kind === 'build' ? [] : inventory.environments.filter(matches);
  const jobs = inventory.jobs.filter(matches);
  if (kind !== 'all' && !environments.length && !jobs.length) return null;
  return {
    hours,
    environments: [...new Set(environments.map(row => row.name).filter(name => environmentName.test(name)))],
    builds: [...new Set(jobs.flatMap(row => buildJob.exec(row.name)?.[1] ?? []))]
  };
}

export async function infrastructureHistory({prometheusUrl, namespace, scope, fetcher = fetch, now = Date.now()}) {
  const duration = scope.hours * 3600;
  const step = Math.max(30, Math.ceil(duration / 240));
  const end = Math.floor(now / 1000 / step) * step;
  const start = end - duration;
  const ns = 'namespace=' + JSON.stringify(namespace);
  const resources = names => ns + ',' + selector('pod', names);
  const runtime = scope.environments.length && resources('(?:' + scope.environments.join('|') + ')-(?:odoo-[a-z0-9]+(?:-[a-z0-9]{5})?|db-[0-9]+)');
  const builds = scope.builds.length && resources('(?:' + scope.builds.join('|') + ')-(?:copy|check|backup|refresh|upgrade|restore)-.+');
  const containers = ',container!="",container!="POD",image!=""';
  const runtimeTargets = runtime ? [['Project environments', runtime]] : [];
  const buildTargets = builds ? [['Build jobs', builds]] : [];
  const compute = [...runtimeTargets, ...buildTargets];
  const rate = (metric, match, interval) => 'sum(rate(' + metric + '{' + match + containers + '}[' + interval + 's]))';
  // Preserve short build activity when the graph step is longer than the job.
  const buildPeak = (expression, match) => match === builds && step > 30
    ? 'max_over_time((' + expression + ')[' + step + 's:30s])' : expression;
  const prefix = '(?:' + scope.environments.join('|') + ')';
  const storage = scope.environments.length ? [
    ['Odoo databases', 'sum(max by (cnpg_cluster) (cnpg_pg_database_size_bytes{' + ns + ',datname="odoo",' + selector('cnpg_cluster', prefix + '-db') + '}))'],
    ['Project PVC requests', 'sum(max by (persistentvolumeclaim) (kube_persistentvolumeclaim_resource_requests_storage_bytes{' + ns + ',' + selector('persistentvolumeclaim', prefix + '-db-[0-9]+(?:-wal|-tbs-[a-z0-9-]+)?') + '}))'],
    ['Build backup PVC requests', 'sum(max by (persistentvolumeclaim) (kube_persistentvolumeclaim_resource_requests_storage_bytes{' + ns + ',' + selector('persistentvolumeclaim', prefix + '-build-backups') + '}))']
  ] : [];
  const disk = scope.environments.includes('construction-saas-kit') ? [
    ['Construction Kit Production database volume', 'max(hmlab_project_local_disk_bytes{claim=~"construction-saas-kit-db-[0-9]+"})'],
    ['Construction Kit Production build backup volume', 'hmlab_project_local_disk_bytes{claim="construction-saas-kit-build-backups"}']
  ] : [];
  if (builds) {
    const jobs = selector('build_job', '(?:' + scope.builds.join('|') + ')-(?:copy|check|backup|refresh|upgrade|restore)');
    disk.push(['Build scratch', buildPeak('sum(hmlab_build_scratch_disk_bytes{' + jobs + '})', builds)]);
  }
  const definitions = [
    ['CPU usage', 'cores', 'Project CPU is a rolling average. Build CPU shows sampled peaks when the graph uses wider intervals.',
      compute.map(([name, match]) => [name, buildPeak(rate('container_cpu_usage_seconds_total', match, match === builds ? 60 : 300), match)])],
    ['Memory working set', 'bytes', 'Build memory shows sampled peaks when the graph uses wider intervals.',
      compute.map(([name, match]) => [name, buildPeak('sum(container_memory_working_set_bytes{' + match + containers + '})', match)])],
    ['Storage size and requests', 'bytes', storage.length
      ? 'Database size is measured usage. PVC requests are configured capacity.'
      : 'See Actual disk usage for monitored build scratch.', storage],
    ['Actual disk usage', 'bytes', 'Pilot coverage includes Construction Kit Production volumes and sampled disk-backed scratch for its builds.', disk],
    ['Build disk throughput', 'Bps', 'Read and write throughput for build containers. Values show sampled peaks when the graph uses wider intervals.',
      builds ? ['Read', 'Write'].map((name, i) => [name, buildPeak(rate('container_fs_' + (i ? 'writes' : 'reads') + '_bytes_total', builds, 60), builds)]) : []]
  ];
  async function series(name, query) {
    if (!prometheusUrl) throw Error('Prometheus is unavailable.');
    const url = new URL('/api/v1/query_range', prometheusUrl);
    const response = await fetcher(url, {method: 'POST', body: new URLSearchParams({query, start, end, step}),
      signal: AbortSignal.timeout(6500)});
    const result = await response.json();
    if (!response.ok || result.status !== 'success' || result.data?.resultType !== 'matrix') throw Error('Metric query failed.');
    return result.data.result.map(item => ({
      name, points: item.values.map(([time, value]) => [time, Number.isFinite(Number(value)) ? Number(value) : null])
    }));
  }
  const panels = await Promise.all(definitions.filter(([title]) => title !== 'Build disk throughput' || builds).map(async ([title, unit, description, targets]) => {
    const results = await Promise.allSettled(targets.map(([name, query]) => series(name, query)));
    return { title, unit, description, type: 'timeseries', error: results.some(result => result.status === 'rejected'),
      series: results.flatMap(result => result.status === 'fulfilled' ? result.value : []) };
  }));
  return {start, end, panels: [{title: 'Historical usage', type: 'row'}, ...panels]};
}
