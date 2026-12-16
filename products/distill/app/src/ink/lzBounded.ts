// SPDX-License-Identifier: AGPL-3.0-only AND MIT
// T12 review r1 must-fix 1: lz-string's `decompressFromBase64` with an output cap. The algorithm is a port of lz-string 1.5.0's `_decompress`
// (MIT, notice below), rewritten so the output can be counted while it is made: a block that would decompress past `maxChars` stops there,
// before the output is joined. The writer stays lz-string's own `compressToBase64` (format.ts). Distill's own changes are AGPL-3.0-only.
//
// lz-string 1.5.0 — MIT License
//
// Copyright (c) 2013 pieroxy
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
const KEY = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
const VALUE: Record<string, number> = Object.fromEntries([...KEY].map((ch, i) => [ch, i]));

export type Decompressed = { ok: true; text: string } | { ok: false; tooLarge: boolean };

export function decompressBase64Bounded(input: string, maxChars: number): Decompressed {
  if (input === "") return { ok: false, tooLarge: false };
  const length = input.length;
  const resetValue = 32;
  const next = (index: number) => VALUE[input.charAt(index)] ?? 0;
  const data = { val: next(0), position: resetValue, index: 1 };
  const read = (n: number): number => {
    let bits = 0;
    const maxpower = 2 ** n;
    let power = 1;
    while (power !== maxpower) {
      const resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        data.val = next(data.index++);
      }
      bits |= (resb > 0 ? 1 : 0) * power;
      power <<= 1;
    }
    return bits;
  };
  const dictionary: (string | number)[] = [0, 1, 2];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;
  let c: string;
  switch (read(2)) {
    case 0:
      c = String.fromCharCode(read(8));
      break;
    case 1:
      c = String.fromCharCode(read(16));
      break;
    default:
      return { ok: false, tooLarge: false };
  }
  dictionary[3] = c;
  let w = c;
  const result: string[] = [c];
  let total = 1;
  for (;;) {
    if (data.index > length) return { ok: false, tooLarge: false };
    let code = read(numBits);
    if (code === 0 || code === 1) {
      dictionary[dictSize++] = String.fromCharCode(read(code === 0 ? 8 : 16));
      code = dictSize - 1;
      enlargeIn--;
    } else if (code === 2) return { ok: true, text: result.join("") };
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
    let entry: string;
    const d = dictionary[code];
    if (typeof d === "string" && d) entry = d;
    else if (code === dictSize) entry = w + w.charAt(0);
    else return { ok: false, tooLarge: false };
    total += entry.length;
    if (total > maxChars) return { ok: false, tooLarge: true };
    result.push(entry);
    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) {
      enlargeIn = 2 ** numBits;
      numBits++;
    }
  }
}
