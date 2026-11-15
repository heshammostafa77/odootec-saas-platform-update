// Maintained cloud entry point. The compiler retains reviewed upstream behavior
// with local placement/prebinding removed by the provenance-checked overlay.
import {provisionProject as baseProvision} from './project-workload.lab.mjs';
import {buildPipeline as buildFactory} from './builds.mjs';
import {createCloudCoordinator} from './cloud-provisioner.mjs';
import {createBuildCoordinator} from './cloud-lifecycle.mjs';
import {createDeletionCoordinator} from './cloud-deletion.mjs';
export {projectKey,stagingNeutralization} from './project-workload.lab.mjs';
export const cloudLifecycleEnabled=false;
export async function provisionProject() {
  throw Error('Cloud project lifecycle is disabled until installer and portal acceptance are implemented');
}
// Explicit in-memory harness for the actual packaged integration. No production
// transport or apply command is exposed in this release.
export const simulationCoordinator=options=>createCloudCoordinator({...options,baseProvision,buildFactory});
export function simulationLifecycle(options) {
  const coordinator=simulationCoordinator(options);
  return {provision:coordinator.provision,
    builds:createBuildCoordinator({...options,coordinator,buildFactory}),deletion:createDeletionCoordinator({coordinator})};
}
