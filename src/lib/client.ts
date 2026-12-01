/** Browser-side helpers for the API routes. */
export async function sendJson<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `request failed (${res.status})`);
  return data as T;
}

export const postJson = <T,>(url: string, body: unknown): Promise<T> => sendJson<T>("POST", url, body);

/** Upload a file with progress (fetch cannot report upload progress, XHR can). The file is streamed, not read into memory. */
export function uploadFile(url: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `upload failed (${xhr.status})`;
      try { msg = JSON.parse(xhr.responseText).error ?? msg; } catch { /* keep default */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("upload failed: is the app still running?"));
    xhr.send(file);
  });
}

/**
 * Upload a reel's clip, original video or scene picture. When the app keeps files in Vercel Blob the browser sends the file
 * straight there (a Vercel function accepts only 4.5 MB); otherwise it goes through the app as before.
 */
export async function uploadReelFile(slug: string, kind: "clip" | "original" | "scene", name: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  const base = `/api/reels/${slug}`;
  const start = await sendJson<{ direct: boolean; url?: string }>("POST", `${base}/upload`, { step: "start", kind, name });
  if (!start.direct || !start.url) {
    const route = kind === "clip" ? "clips" : kind === "original" ? "original" : "scenes";
    return uploadFile(`${base}/${route}?name=${encodeURIComponent(name)}`, file, onProgress);
  }
  await uploadFile(start.url, file, onProgress);
  await sendJson("POST", `${base}/upload`, { step: "done", kind, name });
}
