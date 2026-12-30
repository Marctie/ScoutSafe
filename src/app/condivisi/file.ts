/** Consegna un file: sui telefoni apre "Condividi" (salva, stampa, invia), altrove lo scarica. */
export async function consegna(blob: Blob, nome: string): Promise<void> {
  const file = new File([blob], nome, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nome });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // ha chiuso il pannello
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
