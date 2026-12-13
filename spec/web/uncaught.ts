import port from '../support/port';

/** Collect the errors that the site did not catch since the last call (see spec/support/uncaught.js). */
async function takeUncaught(): Promise<string[]> {
  const response = await fetch(`http://127.0.0.1:${port}/uncaught`, { method: 'DELETE' }).catch(cause => {
    throw new Error('start the server with bin/www-test before running the tests', { cause });
  });
  return response.json();
}

/**
 * Playwright's global setup, which returns what to do after all tests: fail the run if there was an error the site
 * did not catch, since it may have happened after the response and so not failed any test.
 */
export default async function setup() {
  // any from before this run
  await takeUncaught();
  return async () => {
    const errors = await takeUncaught();
    if (errors.length > 0)
      throw new Error(`${errors.length} errors would have stopped the real site:\n\n${errors.join('\n\n')}`);
  };
}
