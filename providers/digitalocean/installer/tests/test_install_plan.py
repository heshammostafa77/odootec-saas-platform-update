import copy,json,unittest
from test_dependencies import load,ROOT
m=load('install_plan')
def inputs():return json.loads((ROOT/'examples/digitalocean.config.json').read_text()),json.loads((ROOT/'examples/installer.policy.json').read_text())
class InstallPlanTests(unittest.TestCase):
 def test_ordered_gates_and_existing_secret_manual_dns(self):
  c,p=inputs();r=m.plan(c,p);steps={s['id']:s for s in r['steps']};seen=set()
  for s in r['steps']:self.assertTrue(set(s['dependsOn'])<=seen);seen.add(s['id'])
  self.assertIn('cert-manager',steps['barman-cloud']['dependsOn']);self.assertIn('tls',steps['gateway']['dependsOn']);self.assertIn('database',steps['portal']['dependsOn']);self.assertTrue(steps['state']['initialOnly'])
  self.assertFalse(r['applyEnabled']);self.assertEqual(steps['tls']['objects'],[]);self.assertEqual(steps['dns']['ready']['mode'],'manual')
  self.assertFalse(any(o['kind']=='Secret' for s in r['steps'] for o in s['objects']))
 def test_cloudflare_zone_wildcard_and_secret_references(self):
  c,p=inputs();c['dns']['mode']='cloudflare';p['tls']['mode']='acmeCloudflare';r=m.plan(c,p);tls=next(s for s in r['steps'] if s['id']=='tls')['objects'];issuer,cert=tls
  self.assertEqual(cert['spec']['dnsNames'],[c['baseDomain'],'*.'+c['baseDomain']]);self.assertEqual(issuer['spec']['acme']['solvers'][0]['dns01']['cloudflare']['apiTokenSecretRef']['name'],c['dns']['existingSecret'])
 def test_domain_egress_trust_and_inline_secret_errors_stop_render(self):
  c,original=inputs()
  for mutate in [lambda p:p['tls'].update(dnsZone='foreign.example'),lambda p:p['tls'].update(mode='acmeCloudflare'),lambda p:p['network'].update(httpsCIDRs=['0.0.0.0/0']),lambda p:p['network'].update(apiServerCIDRs=['169.254.169.254/32']),lambda p:p['backupTrust'].update(mode='secretCA'),lambda p:p.update(password='synthetic')]:
   with self.subTest(mutate=mutate):
    p=copy.deepcopy(original);mutate(p)
    with self.assertRaises(ValueError):m.plan(c,p)
 def test_custom_ca_reference_is_hash_bound(self):
  c,p=inputs();p['backupTrust']={'mode':'secretCA','caSecret':'private-backup-ca','caKey':'ca.crt','caSHA256':'a'*64};r=m.plan(c,p)
  store=next(o for s in r['steps'] for o in s['objects'] if o['kind']=='ObjectStore');self.assertEqual(store['spec']['configuration']['endpointCA']['name'],'private-backup-ca');self.assertIn('expectedSHA256',json.dumps(r))
 def test_no_cluster_wide_project_database_allow_or_lab_addresses(self):
  c,p=inputs();r=m.plan(c,p);items=[o for s in r['steps'] for o in s['objects'] if o['kind']=='NetworkPolicy'];self.assertTrue(any(o['metadata']['name'].endswith('default-deny') and o['spec']['podSelector']['matchLabels']=={m.LABEL:c['installation']} for o in items))
  self.assertFalse(any(o['metadata']['namespace']==c['projectsNamespace'] and any(x.get('port')==5432 for rule in o['spec'].get('ingress',[]) for x in rule.get('ports',[])) for o in items));self.assertNotIn('10.0.0.',json.dumps(r));self.assertNotIn('MetalLB',json.dumps(r));self.assertNotIn('portal.cloud.odootec.com',json.dumps(r))
 def test_conflicting_crds_and_unreviewed_secret_resources_fail_closed(self):
  c,p=inputs();a={'apiVersion':'apiextensions.k8s.io/v1','kind':'CustomResourceDefinition','metadata':{'name':'one.example'},'spec':{'group':'one.example'}};b=copy.deepcopy(a);b['spec']['group']='other.example'
  with self.assertRaises(ValueError):m.plan(c,p,[a,b])
  with self.assertRaises(ValueError):m.plan(c,p,[{'kind':'Secret','metadata':{'name':'surprise'}}])
