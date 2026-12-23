/** The video id and start time in a YouTube link (or a bare id). */
export function parseVideoLink(text: string): { id: string; start: number } | null {
  const t = text.trim();
  const isId = (s: string | null | undefined): s is string => !!s && /^[\w-]{11}$/.test(s);
  if (isId(t)) return { id: t, start: 0 };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = path[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = path[0] === 'watch' ? url.searchParams.get('v') : ['shorts', 'embed', 'live', 'v'].includes(path[0]) ? path[1] : null;
  if (!isId(id)) return null;
  const at = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  const hms = at.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  return { id, start: hms ? Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0) : 0 };
}

export function clock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(Math.floor(s * 10) / 10 % 60).toFixed(1).padStart(4, '0')}`;
}
