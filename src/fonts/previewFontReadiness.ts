/** Preview may use CSS fallback fonts while export must keep strict readiness. */
export async function previewFontReadiness(load: Promise<unknown>, timeoutMs = 5_000): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      load,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Font loading timed out')), timeoutMs);
      }),
    ]);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
