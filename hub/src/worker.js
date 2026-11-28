// The Worker's entry: the hub itself (src/index.js) plus ProblemIntake, an RPC entrypoint other Positive Tribes
// Workers reach only through a service binding (no public route). Kept apart from index.js because
// cloudflare:workers only loads inside the Workers runtime, and the tests import index.js in Node.
import { WorkerEntrypoint } from 'cloudflare:workers';
import hub from './index.js';
import { reportProblem } from './intake.js';

export class ProblemIntake extends WorkerEntrypoint {
  async report(input) {
    try { return await reportProblem(this.env, input); }
    catch (error) { console.error('problem_intake_failed', error.message); throw new Error(error.message); }
  }
}

export default hub;
