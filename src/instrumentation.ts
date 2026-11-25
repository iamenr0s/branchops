export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startPolling } = await import("@/server/jobs/poll");
  startPolling();
}
