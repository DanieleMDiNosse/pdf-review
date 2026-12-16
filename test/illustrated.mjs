// Multi-page PDF with a different uncompressed, visible grayscale raster on
// every page. The payload is actual page content, not padding or an attachment.
import fs from 'node:fs'
export function illustrated(path, mib) {
  const count = 24,
    w = 2048,
    h = Math.ceil((mib * 1024 * 1024) / (count * w))
  const fd = fs.openSync(path, 'wx'),
    offsets = [0]
  let offset = 0
  function write(b) {
    const bytes = Buffer.isBuffer(b) ? b : Buffer.from(b, 'ascii')
    let done = 0
    while (done < bytes.length) done += fs.writeSync(fd, bytes, done)
    offset += done
  }
  function obj(n, body, stream) {
    offsets[n] = offset
    write(`${n} 0 obj\n<< ${body}`)
    if (stream) {
      write(` /Length ${stream.length} >>\nstream\n`)
      write(stream)
      write('\nendstream')
    } else write(' >>')
    write('\nendobj\n')
  }
  try {
    write('%PDF-1.6\n')
    obj(1, '/Type /Catalog /Pages 2 0 R')
    obj(
      2,
      `/Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 3} 0 R`).join(' ')}]`,
    )
    obj(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica')
    const pixels = Buffer.alloc(w * h)
    for (let i = 0; i < count; i++) {
      const n = 4 + i * 3
      obj(
        n,
        `/Type /Page /Parent 2 0 R /MediaBox [0 0 450 650] /Resources << /Font << /F 3 0 R >> /XObject << /Im ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R`,
      )
      obj(
        n + 1,
        '',
        `BT /F 18 Tf 30 603 Td (Raster ${mib} - sheet ${i + 1}.) Tj ET q 390 0 0 510 30 50 cm /Im Do Q`,
      )
      const row = Buffer.alloc(w)
      for (let x = 0; x < w; x++) row[x] = 32 + ((i * 7 + (x >> 4)) % 155)
      pixels.fill(row)
      obj(
        n + 2,
        `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8`,
        pixels,
      )
    }
    const start = offset
    write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
    for (const entry of offsets.slice(1)) write(`${String(entry).padStart(10, '0')} 00000 n \n`)
    write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`)
    return offset
  } finally {
    fs.closeSync(fd)
  }
}
