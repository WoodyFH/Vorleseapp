/** GitHub im Speicher, gerade genug von der Contents-API. Dateien sind Bytes, damit auch MP3 durchgehen. */
import { GitHubStore } from '../src/sync/github';

export function fakeGitHub(isPrivate = true) {
  const files = new Map<string, { content: Buffer; sha: string }>();
  let counter = 0;
  const fetcher = async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/repos/me/data', '');
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (path === '') return json({ private: isPrivate });
    const name = path.replace('/contents/', '');
    const file = files.get(name);
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body as string) as { content: string; sha?: string };
      if (file && body.sha !== file.sha) return json({}, 409);
      files.set(name, { content: Buffer.from(body.content, 'base64'), sha: String(++counter) });
      return json({});
    }
    if (init.method === 'DELETE') {
      files.delete(name);
      return json({});
    }
    const isDirectory = [...files.keys()].some((k) => k.startsWith(`${name}/`));
    if (isDirectory) {
      const list = [...files]
        .filter(([k]) => k.startsWith(`${name}/`) && !k.slice(name.length + 1).includes('/'))
        .map(([k, v]) => ({ name: k.split('/').pop(), sha: v.sha }));
      return json(list);
    }
    if (!file) return json({}, 404);
    if (String((init.headers as Record<string, string>).Accept).includes('raw')) return new Response(new Uint8Array(file.content));
    return json({ sha: file.sha, content: file.content.toString('base64') });
  };
  return { files, store: new GitHubStore({ repo: 'me/data', token: 't' }, fetcher) };
}
