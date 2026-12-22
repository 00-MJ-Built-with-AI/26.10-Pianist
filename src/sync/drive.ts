import type { RemoteStore, SyncFile } from './engine';

/** One gzipped file in the app's own hidden Drive folder. */
const NAME = 'pianist-sync.json.gz';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const SIMPLE_LIMIT = 4_500_000; // Drive's simple upload takes up to 5 MB

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

async function gunzip(blob: Blob): Promise<string> {
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

async function explain(res: Response): Promise<DriveError> {
  let reason = '';
  let message = '';
  try {
    const body = (await res.json()) as { error?: { message?: string; errors?: Array<{ reason?: string }> } };
    reason = body.error?.errors?.[0]?.reason ?? '';
    message = body.error?.message ?? '';
  } catch {
    // no details
  }
  if (res.status === 401) return new DriveError('The Google sign-in has run out.', 401);
  if (reason === 'accessNotConfigured' || /has not been used in project|is disabled/i.test(message)) {
    return new DriveError('The Google Drive API is not switched on for Pianist’s Google Cloud project. Turn it on there, then try again.', 403);
  }
  if (reason === 'storageQuotaExceeded') return new DriveError('Your Google Drive is full.', 403);
  if (/insufficient/i.test(reason + message)) return new DriveError('Pianist wasn’t given permission to use its Drive folder. Connect again and tick the box.', 403);
  return new DriveError(`Google Drive answered with an error (${res.status}).`, res.status);
}

export class DriveStore implements RemoteStore {
  private id: string | null = null;

  constructor(private token: string) {}

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${this.token}` } });
    if (!res.ok) throw await explain(res);
    return res;
  }

  private async find(): Promise<{ id: string; tag: string } | null> {
    const q = new URLSearchParams({
      spaces: 'appDataFolder',
      q: `name = '${NAME}' and trashed = false`,
      orderBy: 'createdTime',
      fields: 'files(id,headRevisionId,modifiedTime)',
    });
    const { files } = (await (await this.call(`${API}?${q}`)).json()) as { files: Array<{ id: string; headRevisionId?: string; modifiedTime: string }> };
    // Two devices connecting at the same moment could each make a file; every device uses the oldest.
    const f = files[0];
    this.id = f?.id ?? null;
    return f ? { id: f.id, tag: f.headRevisionId ?? f.modifiedTime } : null;
  }

  async get(): Promise<{ file: SyncFile; tag: string } | null> {
    const f = await this.find();
    if (!f) return null;
    const blob = await (await this.call(`${API}/${f.id}?alt=media`)).blob();
    // Created but never filled (an interrupted first sync).
    if (!blob.size) return { file: { app: 'pianist-sync', format: 1, rev: 'empty', seen: [], savedAt: 0, data: {} }, tag: f.tag };
    return { file: JSON.parse(await gunzip(blob)) as SyncFile, tag: f.tag };
  }

  async tag(): Promise<string | null> {
    return (await this.find())?.tag ?? null;
  }

  async put(file: SyncFile): Promise<void> {
    const body = await gzip(JSON.stringify(file));
    if (!this.id) {
      const made = await this.call(`${API}?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: NAME, parents: ['appDataFolder'] }),
      });
      this.id = ((await made.json()) as { id: string }).id;
    }
    const type = { 'Content-Type': 'application/gzip' };
    if (body.size <= SIMPLE_LIMIT) {
      await this.call(`${UPLOAD}/${this.id}?uploadType=media`, { method: 'PATCH', headers: type, body });
      return;
    }
    const start = await this.call(`${UPLOAD}/${this.id}?uploadType=resumable`, { method: 'PATCH', headers: { 'X-Upload-Content-Type': 'application/gzip' } });
    const to = start.headers.get('Location');
    if (!to) throw new DriveError('Google Drive didn’t accept the upload.', 0);
    const res = await fetch(to, { method: 'PUT', headers: type, body });
    if (!res.ok) throw await explain(res);
  }

  /** Deletes the copy in Drive (what is on this device stays). */
  async remove(): Promise<void> {
    const f = await this.find();
    if (f) await this.call(`${API}/${f.id}`, { method: 'DELETE' });
  }
}
