import { createInMemoryStore } from '../../../src/store/in-memory.ts';
import { describeStoreContract } from './contract.suite.ts';
import { describeEpisodeContract } from './episodes.suite.ts';

const open = async () => createInMemoryStore({ dims: 2 });

describeStoreContract('createInMemoryStore', { dims: 2, open });
describeEpisodeContract('createInMemoryStore', { dims: 2, open });
