/** Hands the reader a file made on this page. Nothing goes to the web host. */
export function downloadFile(name: string, text: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Safari can still be reading the file after the click, more so when it asks first.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
