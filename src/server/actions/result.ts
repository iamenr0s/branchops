export type ActionResult<T> = { ok: true; data: T; simulated: boolean } | { ok: false; error: string };
