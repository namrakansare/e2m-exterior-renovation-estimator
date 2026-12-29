/** Vercel rejects requests over 4.5 MB, and the server keeps no more than 2048 px anyway. */
const SEND_AS_IS_BYTES = 4_000_000;
const LONG_SIDE = 2048;

/** A smaller JPEG copy of a large photo; small files, and ones the browser cannot read, are unchanged. */
export async function shrink(file: File): Promise<File> {
  if (file.size <= SEND_AS_IS_BYTES) {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      return file;
    }
    // JPEG has no transparency; match the white the server would use.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return blob ? new File([blob], file.name, { type: "image/jpeg" }) : file;
  } catch {
    return file; // the server says what is wrong with it
  }
}
