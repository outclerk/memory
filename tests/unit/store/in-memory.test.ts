import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { describeStoreContract } from './contract.suite.ts';

describeStoreContract('createInMemoryStore', {
  dims: 2,
  open: async () => createInMemoryStore({ dims: 2 }),
});
