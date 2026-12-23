// The pictures of an EPUB, taken from the file in the tablet: the package says where the bytes of each one are (`pack/pictures.py`).

export interface Picture {
  /** The paragraph it comes before, by its offset in the text of the page, or its place in the line when it is `inline`. */
  at: number;
  inline?: true;
  /** In pixels. */
  width: number;
  height: number;
  alt?: string;
  type: string;
  /** Its entry in the file: where it begins, how many bytes of the picture it has, and whether they are compressed. */
  data: [start: number, length: number, compressed: boolean];
}

/** The bytes of a picture. The file is not opened whole: it may have hundreds of them. */
export async function pictureOf(file: Blob, { type, data: [start, length, compressed] }: Picture): Promise<Blob> {
  const head = new DataView(await file.slice(start, start + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0) !== 0x504b0304) throw new Error('This is not the file that the package was made of');
  const from = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const bytes = file.slice(from, from + length, type);
  return compressed ? new Blob([await new Response(bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type }) : bytes;
}

/** Shows a picture in a box that already has its size. What is returned lets go of it. */
export function fill(box: HTMLElement, file: Blob, picture: Picture): () => void {
  let [gone, address] = [false, ''];
  pictureOf(file, picture).then((bytes) => {
    if (gone) return;
    address = URL.createObjectURL(bytes);
    const img = new Image();
    img.decoding = 'async';
    img.alt = picture.alt ?? '';
    img.src = address;
    img.onerror = () => { box.dataset.missing = ''; };
    box.replaceChildren(img);
  }).catch(() => { if (!gone) box.dataset.missing = ''; });
  return () => { gone = true; if (address) URL.revokeObjectURL(address); };
}
