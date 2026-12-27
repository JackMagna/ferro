import type { Page, Route } from '@playwright/test';

export interface FakeFile { id: string; name: string; parents: string[]; body?: Buffer; meta: Record<string, unknown> }

/** Google Drive simulato: cartelle, file e permessi in memoria (le chiamate di src/services/googleDrive.ts). */
export class FakeDrive {
  files = new Map<string, FakeFile>();
  /** permessi: id → cartella ed email */
  permissions = new Map<string, { file: string; email: string; role: string }>();
  /** numero dei caricamenti dopo cui rispondere con un errore */
  failAfterUploads = Infinity;
  private uploads = 0;
  private next = 1;

  photos() { return [...this.files.values()].filter((f) => f.body); }

  async install(page: Page) {
    await page.route(/https:\/\/www\.googleapis\.com\/(upload\/)?drive\/v3\//, (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.headers().authorization !== 'Bearer token-di-prova') return json({ error: { message: 'token' } }, 401);
    const [, id, sub, permId] = /\/files(?:\/([^/]+)(?:\/(permissions)(?:\/([^/]+))?)?)?$/.exec(url.pathname) ?? [];
    const method = req.method();

    if (url.pathname.startsWith('/upload/')) {
      if (++this.uploads > this.failAfterUploads) return json({ error: { message: 'pieno', errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
      const raw = req.postDataBuffer()!;
      const metaStart = raw.indexOf('\r\n\r\n') + 4;
      const meta = JSON.parse(raw.subarray(metaStart, raw.indexOf('\r\n--', metaStart)).toString());
      const start = raw.indexOf('\r\n\r\n', metaStart) + 4;
      const file = { id: `foto-${this.next++}`, name: meta.name, parents: meta.parents, meta, body: raw.subarray(start, raw.lastIndexOf('\r\n--')) };
      this.files.set(file.id, file);
      return json({ id: file.id });
    }
    if (!id && method === 'POST') {
      const meta = req.postDataJSON();
      const folder = { id: `cartella-${this.next++}`, name: meta.name, parents: [], meta };
      this.files.set(folder.id, folder);
      return json({ id: folder.id });
    }
    if (!id || !this.files.has(id)) return json({ error: { message: 'not found' } }, 404);
    if (sub && method === 'POST') {
      const b = req.postDataJSON();
      const pid = `permesso-${this.next++}`;
      this.permissions.set(pid, { file: id, email: b.emailAddress, role: b.role });
      return json({ id: pid });
    }
    if (sub && method === 'DELETE') return this.permissions.delete(permId) ? route.fulfill({ status: 204 }) : json({}, 404);
    if (method === 'DELETE') {
      this.files.delete(id);
      for (const f of [...this.files.values()]) if (f.parents.includes(id)) this.files.delete(f.id);
      return route.fulfill({ status: 204 });
    }
    return json({ trashed: false });
  }
}
