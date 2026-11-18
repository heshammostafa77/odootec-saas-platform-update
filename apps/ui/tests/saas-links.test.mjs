import test from 'node:test';
import assert from 'node:assert/strict';
import {instanceHost, odooHref} from '../src/saas-links.ts';

const item = {status: 'ready', instance_url: 'https://kfc.dev.odootec.com/'};

test('the portal owner opens a SaaS instance through Connect, which signs in automatically', () => {
  assert.equal(odooHref({...item, managed_project: 'saas-128174e27d0549b3810e50311'}),
    '/github/connect?project=saas-128174e27d0549b3810e50311');
});

test('without a managed project the instance address is used, and only over https', () => {
  assert.equal(odooHref(item), 'https://kfc.dev.odootec.com/');
  assert.equal(odooHref({...item, managed_project: 'Bad Name'}), 'https://kfc.dev.odootec.com/');
  assert.equal(odooHref({...item, instance_url: 'http://kfc.dev.odootec.com/'}), null);
  const embedded = new URL('https://kfc.dev.odootec.com/'); embedded.username = 'someone';
  assert.equal(odooHref({...item, instance_url: embedded.href}), null);
});

test('no link until the instance is ready', () => {
  assert.equal(odooHref({...item, status: 'provisioning', managed_project: 'saas-x'}), null);
});

test('the displayed hostname comes from the instance address, not the relative Connect link', () => {
  assert.equal(instanceHost({...item, managed_project: 'saas-x'}), 'kfc.dev.odootec.com');
  assert.equal(instanceHost({...item, status: 'provisioning'}), null);
  assert.equal(instanceHost({...item, instance_url: null}), null);
});
