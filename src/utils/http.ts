export async function readJsonResponse<T>(
  response: Response,
  fallbackMessage = 'The server returned an unexpected response.'
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const responseText = await response.text();

  if (!responseText.trim()) {
    return {
      ok: response.ok,
      status: response.status,
      data: null,
      error: response.ok ? fallbackMessage : `Request failed (${response.status}).`,
    };
  }

  let data: T | null = null;
  try {
    data = JSON.parse(responseText) as T;
  } catch {
    return {
      ok: false,
      status: response.status,
      data: null,
      error: `The server returned invalid JSON (${response.status}).`,
    };
  }

  if (!response.ok) {
    const errorData = data as { error?: unknown } | null;
    return {
      ok: false,
      status: response.status,
      data,
      error:
        typeof errorData?.error === 'string'
          ? errorData.error
          : `Request failed (${response.status}).`,
    };
  }

  return { ok: true, status: response.status, data };
}
