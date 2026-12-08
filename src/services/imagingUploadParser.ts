import { ModalityType } from '../types/octray';

export interface ParsedUploadedStudy {
  volumeId: string;
  format: 'DICOM' | 'NIFTI';
  fileName: string;
  sliceCount: number;
  dimensionsLabel: string;
  seriesName: string;
  seriesDescription: string;
  detectedModality?: ModalityType;
  detectedPatientName?: string;
  detectedPatientId?: string;
  slices: Uint8Array[]; // Each slice is 384 * 384 grayscale (0..255)
}

const VIEWER_SIZE = 384;
const uploadedVolumeStore = new Map<string, Uint8Array[]>();

export function storeUploadedVolume(
  volumeId: string,
  slices: Uint8Array[]
): void {
  uploadedVolumeStore.set(volumeId, slices);
}

export function deleteUploadedVolume(volumeId?: string): void {
  if (!volumeId) return;
  uploadedVolumeStore.delete(volumeId);
}

export function getUploadedSliceRgba(
  volumeId: string | undefined,
  sliceIndex: number
): Uint8ClampedArray | null {
  if (!volumeId) return null;
  const slices = uploadedVolumeStore.get(volumeId);
  if (!slices || slices.length === 0) return null;
  const clampedIdx = Math.max(0, Math.min(slices.length - 1, sliceIndex));
  const gray = slices[clampedIdx];
  if (!gray) return null;

  const rgba = new Uint8ClampedArray(VIEWER_SIZE * VIEWER_SIZE * 4);
  for (let p = 0; p < gray.length; p++) {
    const val = gray[p];
    const base = p * 4;
    rgba[base] = val;
    rgba[base + 1] = val;
    rgba[base + 2] = val;
    rgba[base + 3] = 255;
  }
  return rgba;
}

function resampleGraySliceToViewer(
  src: Float32Array | Uint8Array | Uint16Array | Int16Array | Int32Array | Uint32Array | Float64Array,
  srcOffset: number,
  width: number,
  height: number,
  minVal: number,
  maxVal: number,
  flipY = false
): Uint8Array {
  const out = new Uint8Array(VIEWER_SIZE * VIEWER_SIZE);
  const span = maxVal > minVal ? maxVal - minVal : 1;

  const scale = Math.min(VIEWER_SIZE / width, VIEWER_SIZE / height);
  const dstW = Math.max(1, Math.round(width * scale));
  const dstH = Math.max(1, Math.round(height * scale));
  const padX = Math.floor((VIEWER_SIZE - dstW) / 2);
  const padY = Math.floor((VIEWER_SIZE - dstH) / 2);

  for (let dy = 0; dy < dstH; dy++) {
    const syRaw = (dy / dstH) * height;
    const sy = Math.min(
      height - 1,
      Math.max(0, flipY ? height - 1 - Math.floor(syRaw) : Math.floor(syRaw))
    );
    const outRow = (padY + dy) * VIEWER_SIZE;
    const srcRow = srcOffset + sy * width;

    for (let dx = 0; dx < dstW; dx++) {
      const sx = Math.min(width - 1, Math.floor((dx / dstW) * width));
      const raw = src[srcRow + sx];
      let norm = ((raw - minVal) / span) * 255;
      if (norm < 0) norm = 0;
      else if (norm > 255) norm = 255;
      out[outRow + padX + dx] = Math.round(norm);
    }
  }

  return out;
}

function computeRobustRange(
  readSample: (idx: number) => number,
  totalSamples: number
): { minVal: number; maxVal: number } {
  if (totalSamples <= 0) return { minVal: 0, maxVal: 255 };
  const targetSamples = 12000;
  const step = Math.max(1, Math.floor(totalSamples / targetSamples));
  const vals: number[] = [];

  for (let i = 0; i < totalSamples; i += step) {
    const v = readSample(i);
    if (Number.isFinite(v)) {
      vals.push(v);
    }
  }
  if (vals.length === 0) return { minVal: 0, maxVal: 255 };
  vals.sort((a, b) => a - b);

  const lowIdx = Math.floor(vals.length * 0.01);
  const highIdx = Math.min(vals.length - 1, Math.floor(vals.length * 0.99));
  const minVal = vals[lowIdx] ?? vals[0];
  const maxVal = vals[highIdx] ?? vals[vals.length - 1];
  if (maxVal <= minVal) {
    return { minVal: vals[0], maxVal: vals[vals.length - 1] || vals[0] + 1 };
  }
  return { minVal, maxVal };
}

async function gunzipBuffer(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support gzip decompression for .nii.gz files. Please upload an uncompressed .nii file.'
    );
  }
  const stream = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

function parseNiftiBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Omit<ParsedUploadedStudy, 'volumeId'> {
  if (buffer.byteLength < 348) {
    throw new Error('File is too small to be a valid NIfTI volume.');
  }
  const view = new DataView(buffer);
  const sizeofLE = view.getInt32(0, true);
  const sizeofBE = view.getInt32(0, false);

  let littleEndian = true;
  let isNifti2 = false;

  if (sizeofLE === 348) {
    littleEndian = true;
  } else if (sizeofBE === 348) {
    littleEndian = false;
  } else if (sizeofLE === 540) {
    littleEndian = true;
    isNifti2 = true;
  } else if (sizeofBE === 540) {
    littleEndian = false;
    isNifti2 = true;
  } else {
    throw new Error(
      'Unrecognized NIfTI header size. Please verify this is a valid .nii or .nii.gz file.'
    );
  }

  let nx = 0;
  let ny = 0;
  let nz = 1;
  let datatype = 0;
  let voxOffset = 352;
  let sclSlope = 1;
  let sclInter = 0;

  if (!isNifti2) {
    nx = view.getInt16(42, littleEndian);
    ny = view.getInt16(44, littleEndian);
    nz = Math.max(1, view.getInt16(46, littleEndian));
    datatype = view.getInt16(70, littleEndian);
    voxOffset = Math.max(348, Math.round(view.getFloat32(108, littleEndian)));
    const slope = view.getFloat32(112, littleEndian);
    const inter = view.getFloat32(116, littleEndian);
    if (Number.isFinite(slope) && slope !== 0) sclSlope = slope;
    if (Number.isFinite(inter)) sclInter = inter;
  } else {
    datatype = view.getInt16(12, littleEndian);
    nx = Number(view.getBigInt64(24, littleEndian));
    ny = Number(view.getBigInt64(32, littleEndian));
    nz = Math.max(1, Number(view.getBigInt64(40, littleEndian)));
    voxOffset = Math.max(540, Number(view.getBigInt64(168, littleEndian)));
    const slope = view.getFloat64(176, littleEndian);
    const inter = view.getFloat64(184, littleEndian);
    if (Number.isFinite(slope) && slope !== 0) sclSlope = slope;
    if (Number.isFinite(inter)) sclInter = inter;
  }

  if (nx <= 0 || ny <= 0 || nx > 2048 || ny > 2048) {
    throw new Error(`Invalid NIfTI spatial dimensions (${nx} × ${ny} × ${nz}).`);
  }

  const slicePixels = nx * ny;
  const dataByteLen = buffer.byteLength - voxOffset;
  if (dataByteLen <= 0) {
    throw new Error('NIfTI file contains no voxel data.');
  }

  const readVoxel = (idx: number): number => {
    let raw = 0;
    switch (datatype) {
      case 2: // uint8
        raw = view.getUint8(voxOffset + idx);
        break;
      case 4: // int16
        raw = view.getInt16(voxOffset + idx * 2, littleEndian);
        break;
      case 8: // int32
        raw = view.getInt32(voxOffset + idx * 4, littleEndian);
        break;
      case 16: // float32
        raw = view.getFloat32(voxOffset + idx * 4, littleEndian);
        break;
      case 64: // float64
        raw = view.getFloat64(voxOffset + idx * 8, littleEndian);
        break;
      case 256: // int8
        raw = view.getInt8(voxOffset + idx);
        break;
      case 512: // uint16
        raw = view.getUint16(voxOffset + idx * 2, littleEndian);
        break;
      case 768: // uint32
        raw = view.getUint32(voxOffset + idx * 4, littleEndian);
        break;
      default:
        throw new Error(`Unsupported NIfTI voxel datatype code (${datatype}).`);
    }
    return raw * sclSlope + sclInter;
  };

  const bytesPerVoxel =
    datatype === 2 || datatype === 256
      ? 1
      : datatype === 4 || datatype === 512
      ? 2
      : datatype === 8 || datatype === 16 || datatype === 768
      ? 4
      : datatype === 64
      ? 8
      : 0;

  if (bytesPerVoxel === 0) {
    throw new Error(`Unsupported NIfTI voxel datatype code (${datatype}).`);
  }

  const availableVoxels = Math.floor(dataByteLen / bytesPerVoxel);
  const usableSlices = Math.min(nz, Math.floor(availableVoxels / slicePixels));
  if (usableSlices <= 0) {
    throw new Error('NIfTI pixel payload is truncated.');
  }

  const usableVoxels = usableSlices * slicePixels;
  const { minVal, maxVal } = computeRobustRange(readVoxel, usableVoxels);

  const slices: Uint8Array[] = [];
  const sliceBuf = new Float32Array(slicePixels);

  for (let z = 0; z < usableSlices; z++) {
    const base = z * slicePixels;
    for (let p = 0; p < slicePixels; p++) {
      sliceBuf[p] = readVoxel(base + p);
    }
    slices.push(
      resampleGraySliceToViewer(sliceBuf, 0, nx, ny, minVal, maxVal, true)
    );
  }

  return {
    format: 'NIFTI',
    fileName,
    sliceCount: slices.length,
    dimensionsLabel: `${nx} × ${ny} × ${slices.length}`,
    seriesName: fileName.replace(/\.(nii\.gz|nii)$/i, '').slice(0, 42),
    seriesDescription: `Uploaded NIfTI · ${nx}×${ny}×${slices.length}`,
    slices,
  };
}

interface ParsedDicomSingleFile {
  fileName: string;
  instanceNumber: number;
  rows: number;
  cols: number;
  modality?: ModalityType;
  patientName?: string;
  patientId?: string;
  seriesDescription?: string;
  frames: Uint8Array[];
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function mapDicomModality(raw: string): ModalityType | undefined {
  const m = raw.trim().toUpperCase();
  if (m === 'CT') return 'CT';
  if (m === 'MR' || m === 'MRI') return 'MRI';
  if (m === 'CR' || m === 'DX' || m === 'XR' || m === 'RG') return 'XR';
  if (m === 'US') return 'US';
  return undefined;
}

const LONG_EXPLICIT_VRS = new Set([
  'OB',
  'OD',
  'OF',
  'OL',
  'OW',
  'SQ',
  'UC',
  'UN',
  'UR',
  'UT',
]);

async function decodeJpegFrameToGray(jpegBytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(jpegBytes.byteLength);
  copy.set(jpegBytes);
  const blob = new Blob([copy], { type: 'image/jpeg' });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = VIEWER_SIZE;
  canvas.height = VIEWER_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, VIEWER_SIZE, VIEWER_SIZE);
  const scale = Math.min(VIEWER_SIZE / bitmap.width, VIEWER_SIZE / bitmap.height);
  const dw = Math.round(bitmap.width * scale);
  const dh = Math.round(bitmap.height * scale);
  const dx = Math.floor((VIEWER_SIZE - dw) / 2);
  const dy = Math.floor((VIEWER_SIZE - dh) / 2);
  ctx.drawImage(bitmap, dx, dy, dw, dh);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, VIEWER_SIZE, VIEWER_SIZE).data;
  const out = new Uint8Array(VIEWER_SIZE * VIEWER_SIZE);
  for (let i = 0; i < out.length; i++) {
    out[i] = imgData[i * 4];
  }
  return out;
}

async function parseDicomFile(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ParsedDicomSingleFile> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let offset = 0;
  if (
    bytes.length > 132 &&
    bytes[128] === 0x44 &&
    bytes[129] === 0x49 &&
    bytes[130] === 0x43 &&
    bytes[131] === 0x4d
  ) {
    offset = 132;
  }

  let transferSyntax = '1.2.840.10008.1.2.1'; // default Explicit VR LE
  let rows = 0;
  let cols = 0;
  let bitsAllocated = 16;
  let pixelRep = 0;
  let samplesPerPixel = 1;
  let numberOfFrames = 1;
  let rescaleSlope = 1;
  let rescaleIntercept = 0;
  let windowCenter: number | null = null;
  let windowWidth: number | null = null;
  let instanceNumber = 0;
  let modality: ModalityType | undefined;
  let patientName: string | undefined;
  let patientId: string | undefined;
  let seriesDescription: string | undefined;

  let pixelDataStart = -1;
  let pixelDataLen = 0;

  while (offset + 8 <= bytes.length) {
    const group = view.getUint16(offset, true);
    const element = view.getUint16(offset + 2, true);

    // Sequence delimiter or item tags
    if (group === 0xfffe) {
      const len = view.getUint32(offset + 4, true);
      offset += 8 + (len === 0xffffffff ? 0 : len);
      continue;
    }

    const isMetaGroup = group === 0x0002;
    const isImplicitDataset =
      !isMetaGroup && transferSyntax === '1.2.840.10008.1.2';

    let vr = '';
    let length = 0;
    let headerSize = 8;

    if (isImplicitDataset) {
      length = view.getUint32(offset + 4, true);
      headerSize = 8;
    } else {
      const c1 = bytes[offset + 4];
      const c2 = bytes[offset + 5];
      const looksLikeVr = c1 >= 65 && c1 <= 90 && c2 >= 65 && c2 <= 90;

      if (looksLikeVr) {
        vr = String.fromCharCode(c1, c2);
        if (LONG_EXPLICIT_VRS.has(vr)) {
          if (offset + 12 > bytes.length) break;
          length = view.getUint32(offset + 8, true);
          headerSize = 12;
        } else {
          length = view.getUint16(offset + 6, true);
          headerSize = 8;
        }
      } else {
        // Fallback to implicit VR
        length = view.getUint32(offset + 4, true);
        headerSize = 8;
      }
    }

    const valueStart = offset + headerSize;

    // PixelData tag (7FE0,0010)
    if (group === 0x7fe0 && element === 0x0010) {
      pixelDataStart = valueStart;
      pixelDataLen =
        length === 0xffffffff ? bytes.length - valueStart : length;
      break;
    }

    if (length === 0xffffffff) {
      // Undefined-length sequence: step past header and scan inner tags
      offset = valueStart;
      continue;
    }

    if (valueStart + length > bytes.length) {
      break;
    }

    // Extract relevant metadata tags
    if (group === 0x0002 && element === 0x0010) {
      transferSyntax = readAscii(bytes, valueStart, length);
    } else if (group === 0x0008 && element === 0x0060) {
      modality = mapDicomModality(readAscii(bytes, valueStart, length));
    } else if (group === 0x0008 && element === 0x103e) {
      seriesDescription = readAscii(bytes, valueStart, length);
    } else if (group === 0x0008 && element === 0x1030 && !seriesDescription) {
      seriesDescription = readAscii(bytes, valueStart, length);
    } else if (group === 0x0010 && element === 0x0010) {
      const rawName = readAscii(bytes, valueStart, length).replace(/\^+/g, ' ').trim();
      if (rawName) patientName = rawName;
    } else if (group === 0x0010 && element === 0x0020) {
      const rawId = readAscii(bytes, valueStart, length);
      if (rawId) patientId = rawId;
    } else if (group === 0x0020 && element === 0x0013) {
      const parsed = Number(readAscii(bytes, valueStart, length));
      if (Number.isFinite(parsed)) instanceNumber = parsed;
    } else if (group === 0x0028 && element === 0x0002 && length >= 2) {
      samplesPerPixel = view.getUint16(valueStart, true);
    } else if (group === 0x0028 && element === 0x0008) {
      const parsed = Number(readAscii(bytes, valueStart, length));
      if (Number.isFinite(parsed) && parsed >= 1) numberOfFrames = parsed;
    } else if (group === 0x0028 && element === 0x0010 && length >= 2) {
      rows = view.getUint16(valueStart, true);
    } else if (group === 0x0028 && element === 0x0011 && length >= 2) {
      cols = view.getUint16(valueStart, true);
    } else if (group === 0x0028 && element === 0x0100 && length >= 2) {
      bitsAllocated = view.getUint16(valueStart, true);
    } else if (group === 0x0028 && element === 0x0103 && length >= 2) {
      pixelRep = view.getUint16(valueStart, true);
    } else if (group === 0x0028 && element === 0x1050) {
      const parsed = Number(readAscii(bytes, valueStart, length).split('\\')[0]);
      if (Number.isFinite(parsed)) windowCenter = parsed;
    } else if (group === 0x0028 && element === 0x1051) {
      const parsed = Number(readAscii(bytes, valueStart, length).split('\\')[0]);
      if (Number.isFinite(parsed) && parsed > 0) windowWidth = parsed;
    } else if (group === 0x0028 && element === 0x1052) {
      const parsed = Number(readAscii(bytes, valueStart, length));
      if (Number.isFinite(parsed)) rescaleIntercept = parsed;
    } else if (group === 0x0028 && element === 0x1053) {
      const parsed = Number(readAscii(bytes, valueStart, length));
      if (Number.isFinite(parsed) && parsed !== 0) rescaleSlope = parsed;
    }

    offset = valueStart + length;
  }

  if (pixelDataStart < 0 || rows <= 0 || cols <= 0) {
    throw new Error(
      `Could not locate uncompressed image pixel data in "${fileName}".`
    );
  }

  // Check if encapsulated compressed frames (undefined length or JPEG signature)
  const isCompressed =
    transferSyntax.startsWith('1.2.840.10008.1.2.4') ||
    transferSyntax.startsWith('1.2.840.10008.1.2.5');

  if (isCompressed) {
    // Attempt extracting embedded JPEG SOI..EOI frames (baseline/lossless JPEG)
    const frames: Uint8Array[] = [];
    let p = pixelDataStart;
    while (p < bytes.length - 4) {
      if (bytes[p] === 0xff && bytes[p + 1] === 0xd8) {
        let end = p + 2;
        while (end < bytes.length - 1) {
          if (bytes[end] === 0xff && bytes[end + 1] === 0xd9) {
            end += 2;
            break;
          }
          end++;
        }
        try {
          const decoded = await decodeJpegFrameToGray(bytes.subarray(p, end));
          frames.push(decoded);
        } catch {
          // Non-browser-decodable codec (e.g. JPEG2000)
        }
        p = end;
      } else {
        p++;
      }
    }
    if (frames.length === 0) {
      throw new Error(
        `"${fileName}" uses compressed DICOM transfer syntax (${transferSyntax}) which is not supported in browser-only preview. Upload uncompressed DICOM or NIfTI (.nii/.nii.gz).`
      );
    }
    return {
      fileName,
      instanceNumber,
      rows,
      cols,
      modality,
      patientName,
      patientId,
      seriesDescription,
      frames,
    };
  }

  const bytesPerSample = bitsAllocated <= 8 ? 1 : 2;
  const framePixelCount = rows * cols;
  const availableFrames = Math.max(
    1,
    Math.min(
      numberOfFrames,
      Math.floor(pixelDataLen / (framePixelCount * samplesPerPixel * bytesPerSample))
    )
  );

  const readPixel = (pixelIdx: number): number => {
    const byteIdx = pixelDataStart + pixelIdx * samplesPerPixel * bytesPerSample;
    if (byteIdx + bytesPerSample > bytes.length) return 0;
    const raw =
      bytesPerSample === 1
        ? pixelRep === 1
          ? view.getInt8(byteIdx)
          : view.getUint8(byteIdx)
        : pixelRep === 1
        ? view.getInt16(byteIdx, true)
        : view.getUint16(byteIdx, true);
    return raw * rescaleSlope + rescaleIntercept;
  };

  let minVal: number;
  let maxVal: number;
  if (windowCenter !== null && windowWidth !== null && windowWidth > 1) {
    minVal = windowCenter - windowWidth / 2;
    maxVal = windowCenter + windowWidth / 2;
  } else {
    const range = computeRobustRange(readPixel, framePixelCount * availableFrames);
    minVal = range.minVal;
    maxVal = range.maxVal;
  }

  const frames: Uint8Array[] = [];
  const frameBuf = new Float32Array(framePixelCount);
  for (let f = 0; f < availableFrames; f++) {
    const base = f * framePixelCount;
    for (let i = 0; i < framePixelCount; i++) {
      frameBuf[i] = readPixel(base + i);
    }
    frames.push(
      resampleGraySliceToViewer(frameBuf, 0, cols, rows, minVal, maxVal, false)
    );
  }

  return {
    fileName,
    instanceNumber,
    rows,
    cols,
    modality,
    patientName,
    patientId,
    seriesDescription,
    frames,
  };
}

export async function parseUploadedImagingFiles(
  fileList: FileList | File[]
): Promise<ParsedUploadedStudy> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error('No imaging files selected.');
  }

  const first = files[0];
  const isNifti = files.some((f) => /\.(nii|nii\.gz)$/i.test(f.name));

  if (isNifti) {
    if (files.length > 1) {
      throw new Error('Please upload a single .nii or .nii.gz NIfTI volume file.');
    }
    const rawBuf = await first.arrayBuffer();
    const isGz =
      /\.gz$/i.test(first.name) ||
      (rawBuf.byteLength >= 2 &&
        new Uint8Array(rawBuf, 0, 2)[0] === 0x1f &&
        new Uint8Array(rawBuf, 0, 2)[1] === 0x8b);

    const niftiBuf = isGz ? await gunzipBuffer(rawBuf) : rawBuf;
    const parsed = parseNiftiBuffer(niftiBuf, first.name);
    const volumeId = `vol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    storeUploadedVolume(volumeId, parsed.slices);
    return { ...parsed, volumeId };
  }

  // Treat as DICOM (.dcm, .dicom, or DICM files)
  const parsedFiles: ParsedDicomSingleFile[] = [];
  for (const file of files) {
    const buf = await file.arrayBuffer();
    const parsed = await parseDicomFile(buf, file.name);
    parsedFiles.push(parsed);
  }

  parsedFiles.sort((a, b) => {
    if (a.instanceNumber !== b.instanceNumber) {
      return a.instanceNumber - b.instanceNumber;
    }
    return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
  });

  const allSlices = parsedFiles.flatMap((p) => p.frames);
  const primary = parsedFiles[0];
  const volumeId = `vol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  storeUploadedVolume(volumeId, allSlices);

  const labelName =
    files.length === 1
      ? primary.fileName
      : `${files.length} DICOM files (${primary.fileName}...)`;

  return {
    volumeId,
    format: 'DICOM',
    fileName: labelName,
    sliceCount: allSlices.length,
    dimensionsLabel: `${primary.cols} × ${primary.rows} × ${allSlices.length}`,
    seriesName:
      primary.seriesDescription ||
      primary.fileName.replace(/\.(dcm|dicom)$/i, '').slice(0, 42),
    seriesDescription: `Uploaded DICOM · ${primary.cols}×${primary.rows} · ${allSlices.length} ${
      allSlices.length === 1 ? 'image' : 'slices'
    }`,
    detectedModality: primary.modality,
    detectedPatientName: primary.patientName,
    detectedPatientId: primary.patientId,
    slices: allSlices,
  };
}
