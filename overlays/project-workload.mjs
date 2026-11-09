// Maintained cloud entry point. The original builder is retained byte-for-byte.
import {provisionProject as baseProvision} from './project-workload.lab.mjs';
import {buildPipeline as buildFactory} from './builds.mjs';
import {createCloudCoordinator} from './cloud-provisioner.mjs';
import {createBuildCoordinator} from './cloud-lifecycle.mjs';
import {createDeletionCoordinator} from './cloud-deletion.mjs';
export {projectKey,stagingNeutralization} from './project-workload.lab.mjs';
export const cloudLifecycleEnabled=false;
export async function provisionProject() {
  throw Error('Cloud project lifecycle is disabled until HA-safe snapshots, rollback and installer acceptance are implemented (1D-1F)');
}
// Explicit in-memory harness for the actual packaged integration. No production
// transport or apply command is exposed in this release.
export const simulationCoordinator=options=>createCloudCoordinator({...options,baseProvision,buildFactory});
export function simulationLifecycle(options) {
  const coordinator=simulationCoordinator(options);
  return {provision:coordinator.provision,
    builds:createBuildCoordinator({...options,coordinator,buildFactory}),deletion:createDeletionCoordinator({coordinator})};
}
