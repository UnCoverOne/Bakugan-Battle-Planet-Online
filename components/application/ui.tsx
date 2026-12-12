export async function copyText(value:string) {
    if (!navigator.clipboard)
        throw new Error("Clipboard access is unavailable in this browser.");
    await navigator.clipboard.writeText(value);
}
export function downloadTextFile(filename:string, value:string, type = "text/plain") {
    const url = URL.createObjectURL(new Blob([value], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
