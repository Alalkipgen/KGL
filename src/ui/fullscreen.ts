/** Fullscreen and landscape lock, from a tap. iPhone and some desktops refuse; the game still runs. */
export async function enterFullscreen(): Promise<void> {
  if (document.fullscreenElement || window.matchMedia('(display-mode: fullscreen)').matches) return;
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    const orientation = screen.orientation as { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    // Refused: keep the normal page.
  }
}
