import type { FastifyInstance, FastifyReply } from 'fastify';
import { createReadStream, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The player body library the dev playtest page may read characters from:
 * `SPARKADE_BODY_LIBRARY` when set, else `<data>/experiments/body-library` in
 * dev (SPARKADE_DEV=1), else none. Kiosks and production never serve it. */
export function devBodyLibraryDir(dataDir: string, env = process.env): string | null {
  if (env.SPARKADE_BODY_LIBRARY) return resolve(env.SPARKADE_BODY_LIBRARY);
  return env.SPARKADE_DEV === '1' ? join(dataDir, 'experiments', 'body-library') : null;
}

const SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const BODY_FILE = /^(body\.json|sheet(-front)?(@2x)?\.png)$/;
const CHARACTER_FILE = /^(character\.json|sheet(@2x)?\.png)$/;

/** Read-only: a body's manifest and sheets, and a made character's sheet and
 * manifest. Nothing else in the library folder is reachable. */
export function registerDevBodyLibraryRoutes(app: FastifyInstance, libraryDir: string): void {
  const send = (reply: FastifyReply, path: string) => {
    if (!existsSync(path)) return reply.code(404).send({ error: 'Not in the body library' });
    return reply
      .type(path.endsWith('.json') ? 'application/json' : 'image/png')
      .send(createReadStream(path));
  };
  app.get<{ Params: { body: string; file: string } }>(
    '/api/dev/body-library/:body/:file',
    async (request, reply) => {
      const { body, file } = request.params;
      if (!SEGMENT.test(body) || !BODY_FILE.test(file))
        return reply.code(404).send({ error: 'Not in the body library' });
      return send(reply, join(libraryDir, 'bodies', body, file));
    },
  );
  app.get<{ Params: { body: string; pipeline: string; name: string; file: string } }>(
    '/api/dev/body-library/:body/characters/:pipeline/:name/:file',
    async (request, reply) => {
      const { body, pipeline, name, file } = request.params;
      if (![body, pipeline, name].every((s) => SEGMENT.test(s)) || !CHARACTER_FILE.test(file))
        return reply.code(404).send({ error: 'Not in the body library' });
      return send(reply, join(libraryDir, 'bodies', body, 'characters', pipeline, name, file));
    },
  );
}
