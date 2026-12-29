import { handleApiFetch, type ApiEnv } from './apiFetchHandler.ts';

interface WorkerEnv extends ApiEnv {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname === '/api') {
      return handleApiFetch(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
