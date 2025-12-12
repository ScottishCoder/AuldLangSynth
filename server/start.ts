import { createServer } from './index.ts';

const PORT = Number(process.env.PORT || 3007);
const app = createServer();

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`[ReverseEngineer] listening on http://localhost:${PORT}`);
});
