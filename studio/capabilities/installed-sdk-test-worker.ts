import { parentPort, workerData } from 'node:worker_threads';
import { testInstalledSdkContract } from './installed-sdk-contract-test.ts';
import { testInstalledAdmissionContract } from './installed-admission-contract-test.ts';
import { NATIVE_ADMISSION_TEST, NATIVE_SDK_TEST } from './installed-capability-test-catalog.ts';

if (!parentPort) throw Error('SDK contract worker requires a host.');
if (workerData.recipe === NATIVE_ADMISSION_TEST)
  parentPort.postMessage(testInstalledAdmissionContract());
else if (workerData.recipe === NATIVE_SDK_TEST)
  parentPort.postMessage(testInstalledSdkContract(workerData.root));
else throw Error('Unknown capability test worker recipe');
