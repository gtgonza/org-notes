export interface ScanRegion {
  start: number;
  end: number;
  kind: 'code' | 'math' | 'text';
}

export function scanProtectedRegions(text: string): boolean[] {
  const protectedMask = new Array<boolean>(text.length).fill(false);
  const lines = text.split('\n');
  let offset = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = line.match(/^(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        mark(protectedMask, offset, offset + line.length);
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        mark(protectedMask, offset, offset + line.length);
        inFence = false;
      } else {
        mark(protectedMask, offset, offset + line.length);
      }
    } else if (inFence) {
      mark(protectedMask, offset, offset + line.length);
    }
    offset += line.length + 1;
  }

  // inline code
  const inline = /`[^`\n]+`/g;
  let m: RegExpExecArray | null;
  while ((m = inline.exec(text))) {
    if (!protectedMask[m.index]) mark(protectedMask, m.index, m.index + m[0].length);
  }

  return protectedMask;
}

function mark(mask: boolean[], start: number, end: number) {
  for (let i = start; i < end && i < mask.length; i += 1) mask[i] = true;
}

export function isProtected(mask: boolean[], index: number): boolean {
  return Boolean(mask[index]);
}

export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

export function lineIndexAt(starts: number[], index: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= index) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(0, hi);
}
