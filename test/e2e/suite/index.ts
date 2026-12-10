import * as path from 'node:path';
import { run as runExtensionTests } from './extension.test';

export async function run(): Promise<void> {
  await runExtensionTests();
}

export const testRoot = path.resolve(__dirname);
