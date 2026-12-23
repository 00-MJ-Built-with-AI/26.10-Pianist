/** Opens the print window; "Save as PDF" there makes a file with this name. */
export function printPage(name: string, after?: () => void): void {
  const before = document.title;
  document.title = name.replace(/[\\/:*?"<>|]/g, ' ').trim();
  window.addEventListener(
    'afterprint',
    () => {
      document.title = before;
      after?.();
    },
    { once: true },
  );
  window.print();
}
