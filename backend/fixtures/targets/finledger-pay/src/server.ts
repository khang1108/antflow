import { buildApp } from './app';
import { resetAndSeedFixtureData } from './seed';

const port = Number(process.env.PORT ?? 4310);

resetAndSeedFixtureData();

buildApp()
  .listen({ port, host: '0.0.0.0' })
  .then(() => {
    // eslint-disable-next-line no-console
    console.log(`finledger-pay fixture listening on :${port}`);
  });
